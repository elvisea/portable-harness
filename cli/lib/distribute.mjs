// Distribuição por sync no projeto (ADR 0013): o harness é materializado dentro do repo, versionado lá, para
// Claude Code e OpenCode lerem os mesmos arquivos do mesmo commit. Sem plugins do marketplace.
//
// O que o sync escreve fica em .harness/manifest.json com o hash de cada arquivo. Ele só atualiza ou apaga
// o que está no manifesto e não foi editado à mão; arquivo do projeto fora do manifesto nunca é tocado.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { GUARD_PATH_IN_TEXT } from "../../plugins/flow/scripts/lib/autonomy.mjs";
import { parseRemoteUrl } from "../../plugins/flow/scripts/lib/config.mjs";

export const MANIFEST = join(".harness", "manifest.json");
export const VENDOR = ".harness/plugins";
export const TARGETS = ["claude", "opencode"];
// Script dos git hooks no modo sync: a cópia versionada, relativa à raiz do checkout (não o clone do harness).
export const HOOK_SCRIPT = `${VENDOR}/flow/scripts/githook.mjs`;
// Nomes de comandos nativos do Claude Code: skill com um deles ganha o prefixo do plugin (flow-review).
export const RESERVED = new Set(["review", "security-review", "init", "help", "clear", "compact", "config", "cost", "doctor", "login", "logout", "memory", "model", "permissions", "pr-comments", "status", "agents", "hooks", "mcp", "resume", "export", "context", "plugin", "ide", "upgrade", "bug", "vim", "add-dir", "release-notes", "terminal-setup", "security", "loop", "debug"]);
const PLUGIN_REF = /(^|[^\w@/.-])(\/?)(flow|sdd|qa|stack|monorepo|infra):([a-z0-9-]+)/g;

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const isText = (p) => /\.(md|mjs|js|json|ya?ml|txt|sh)$/.test(p) || !/\.\w+$/.test(p);

function walk(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p, base) : [relative(base, p)];
  });
}

/** Frontmatter `---` do início: { head: linhas, body }. */
function splitFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  return m ? { head: m[1].split("\n"), body: text.slice(m[0].length) } : { head: [], body: text };
}

/**
 * Nomes finais: commands e skills de cada plugin viram skills; agents, agents. Nome repetido entre plugins
 * selecionados vira `<plugin>-<nome>` nos dois (ex.: review do flow e do infra).
 */
export function planNames(harness, plugins) {
  const items = [];
  for (const p of plugins) {
    const dir = join(harness, "plugins", p);
    for (const f of existsSync(join(dir, "commands")) ? readdirSync(join(dir, "commands")) : []) if (f.endsWith(".md")) items.push({ plugin: p, kind: "command", name: f.slice(0, -3) });
    for (const s of existsSync(join(dir, "skills")) ? readdirSync(join(dir, "skills")) : []) if (existsSync(join(dir, "skills", s, "SKILL.md"))) items.push({ plugin: p, kind: "skill", name: s });
    for (const f of existsSync(join(dir, "agents")) ? readdirSync(join(dir, "agents")) : []) if (f.endsWith(".md")) items.push({ plugin: p, kind: "agent", name: f.slice(0, -3) });
  }
  const count = (kindGroup, name) => items.filter((i) => (i.kind === "agent") === kindGroup && i.name === name).length;
  const names = new Map();
  for (const i of items) {
    const clash = count(i.kind === "agent", i.name) > 1 || (i.kind !== "agent" && RESERVED.has(i.name));
    i.final = clash ? `${i.plugin}-${i.name}` : i.name;
    names.set(`${i.plugin}:${i.name}`, i.final);
  }
  return { items, names };
}

// Na cópia, leva `.txt` o modelo que uma ferramenta do projeto acharia sozinha: o runner varre pastas com ponto e rodaria
// a spec, e um segundo biome.json de raiz faz o `biome check .` abortar.
const vendorName = (f) => (/\.(spec|test)\.\w+$|(^|\/)biome\.jsonc?$/.test(f) ? `${f}.txt` : f);

/** Traduz referências de plugin no texto: `/flow:ship` → `/ship`, `${CLAUDE_PLUGIN_ROOT}` → pasta vendorizada. */
export function translate(text, plugin, names) {
  return text
    .replace(/\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/([a-z0-9-]+)\//g, (_, s) => `.claude/skills/${names.get(`${plugin}:${s}`) ?? s}/`)
    .replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, `${VENDOR}/${plugin}`)
    .replace(/(?:\.\.\/)+templates\/([\w./-]*)/g, (_, f) => `${VENDOR}/${plugin}/templates/${vendorName(f)}`)
    // references/ do plugin, comum a várias skills: o da própria skill é alcançado com um `../` só.
    .replace(/(?:\.\.\/){2,}references\/([\w./-]*)/g, (_, f) => `${VENDOR}/${plugin}/references/${f}`)
    .replace(/`templates\/([\w.-][\w./-]*)/g, (_, f) => `\`${VENDOR}/${plugin}/templates/${vendorName(f)}`)
    .replace(/`(?:plugins\/)?(flow|sdd|qa|stack|monorepo|infra)\/templates\/([\w./-]*)/g, (m, p, f) => ([...names.keys()].some((k) => k.startsWith(`${p}:`)) ? `\`${VENDOR}/${p}/templates/${vendorName(f)}` : m))
    .replace(PLUGIN_REF, (m, pre, slash, p, n) => (names.has(`${p}:${n}`) ? `${pre}${slash}${names.get(`${p}:${n}`)}` : m));
}

/** Agent do Claude → agent do OpenCode: sem name/tools/model/color, com mode subagent e permissões pelas tools. */
export function opencodeAgent(text) {
  const { head, body } = splitFrontmatter(text);
  // tools inline (`tools: Read, Bash`) ou em lista YAML; sem a chave, o agent do Claude tem todas.
  const at = head.findIndex((l) => l.startsWith("tools:"));
  const inline = at >= 0 ? head[at].slice(6).trim() : "";
  const listed = at >= 0 && !inline ? head.slice(at + 1).filter((l, k, xs) => xs.slice(0, k + 1).every((x) => /^\s+-/.test(x))).map((l) => l.replace(/^\s+-\s*/, "")) : [];
  const tools = at < 0 ? null : (inline ? inline.split(",") : listed).map((t) => t.trim());
  const out = [];
  let skip = false;
  for (const l of head) {
    if (/^[a-z]/.test(l)) skip = /^(name|tools|model|color):/.test(l); // linhas indentadas seguem a chave de cima
    if (!skip) out.push(l);
  }
  out.push("mode: subagent");
  const deny = tools ? [!tools.some((t) => ["Edit", "Write", "MultiEdit"].includes(t)) && "edit", !tools.includes("Bash") && "bash"].filter(Boolean) : [];
  if (deny.length) out.push("permission:", ...deny.map((d) => `  ${d}: deny`));
  return `---\n${out.join("\n")}\n---\n${body}`;
}

// Guards do PreToolUse por plugin, na ordem em que rodam: script e argumentos na cópia do repo.
const GUARDS = { flow: ["flow/scripts/hooks.mjs", "guard"], infra: ["infra/scripts/hooks.mjs"] };

/** Plugin do OpenCode: os mesmos guards do Claude (flow e, se selecionado, infra) e o PATH com os CLIs do repo. */
export function opencodePlugin(plugins = ["flow"]) {
  const guards = Object.keys(GUARDS).filter((p) => plugins.includes(p)).map((p) => GUARDS[p]);
  return `// Gerado pelo harness sync (.harness/manifest.json); não edite. Fonte: cli/lib/distribute.mjs do harness.
// API v2 de plugins do OpenCode: default export com id e setup.
// O guard é o mesmo do Claude Code: cada ferramenta vira o payload do PreToolUse e passa pelos hooks.mjs de GUARDS.
// deny e ask bloqueiam: o OpenCode não pergunta a partir de um plugin, então o que pede confirmação o usuário
// roda ele mesmo num terminal fora do OpenCode: lá, \`!comando\` chega ao modelo como mensagem.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// .opencode/plugins/harness-guard.js → raiz do repo. Com o serviço em segundo plano, o cwd do processo é outro.
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const GUARDS = ${JSON.stringify(guards)}.map(([script, ...args]) => [join(ROOT, "${VENDOR}", script), ...args]);
const BIN = join(ROOT, "${VENDOR}/flow/bin");
const FILE_TOOLS = { read: "Read", edit: "Edit", write: "Write", multiedit: "Edit" };
const TIMEOUT_MS = 15_000;
// Ferramenta sem equivalente no Claude (patch, apply_patch…): bloqueia se citar o guard ou as permissões.
const GUARD_PATH = ${GUARD_PATH_IN_TEXT.toString()};
// Só carregam texto, sem escrever arquivo: citar um caminho não é mexer nele. As ferramentas do subagent passam pelo guard.
const TEXT_TOOLS = new Set(["subagent", "skill", "question", "webfetch", "websearch"]);

/** [ferramenta do Claude, entrada]. Primeiro pelo nome: um \`command\` a mais não tira um write da regra de arquivo. */
function claudeCall(tool, input) {
  if (FILE_TOOLS[tool]) return [FILE_TOOLS[tool], { file_path: input.filePath ?? input.path }];
  if (tool === "glob") return ["Glob", { pattern: input.pattern, path: input.path }];
  if (tool === "grep") return ["Grep", { pattern: input.pattern, path: input.path }];
  return typeof input.command === "string" ? ["Bash", { command: input.command }] : null;
}

/** Assíncrono: o serviço do OpenCode atende várias sessões num processo só, e um spawnSync travaria todas. */
function runGuard(command, payload, cwd) {
  return new Promise((done, fail) => {
    const child = spawn("node", command, { cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT }, stdio: ["pipe", "pipe", "pipe"], timeout: TIMEOUT_MS });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", fail);
    child.on("close", (code) => (code === 0 ? done(out) : fail(new Error(err.trim() || \`saiu com \${code}\`))));
    child.stdin.end(payload);
  });
}

async function guard(event, base) {
  const input = event.input ?? {};
  const call = claudeCall(event.tool, input);
  if (!call) {
    if (!TEXT_TOOLS.has(event.tool) && GUARD_PATH.test(JSON.stringify(input).replaceAll("\\\\n", "\\n"))) throw new Error(\`agent-harness: \${event.tool} mexe no guard ou nas permissões das ferramentas (o harness sync é quem gera)\`);
    return;
  }
  const asked = input.workdir ? resolve(base, input.workdir) : base;
  const cwd = existsSync(asked) ? asked : base; // pasta inexistente: o erro é da ferramenta, não do guard
  const payload = JSON.stringify({ tool_name: call[0], tool_input: call[1], cwd });
  const outs = await Promise.all(GUARDS.map((g) => runGuard(g, payload, cwd))).catch((e) => {
    throw new Error(\`agent-harness: guard falhou (\${e.message})\`);
  });
  for (const out of outs) check(out);
}

/** Qualquer guard que negue ou peça confirmação bloqueia, mesmo que o outro aprove. */
function check(out) {
  if (!out.trim()) return;
  const verdict = JSON.parse(out).hookSpecificOutput ?? {};
  if (verdict.permissionDecision === "deny") throw new Error(verdict.permissionDecisionReason);
  if (verdict.permissionDecision === "ask") throw new Error(\`\${verdict.permissionDecisionReason} — precisa de confirmação do usuário: peça para ele rodar o comando num terminal fora do OpenCode\`);
}

export default {
  id: "agent-harness.guard",
  async setup(ctx) {
    // A sessão pode começar numa subpasta: caminhos relativos valem a partir dela, não da raiz do repo.
    const base = ctx.location?.directory ?? ROOT;
    await ctx.tool.hook("execute.before", (event) => guard(event, base));
    await ctx.shell.hook("create.before", (event) => {
      event.env.PATH = \`\${BIN}:\${event.env.PATH ?? process.env.PATH}\`;
    });
  },
};
`;
}

/** Hooks do Claude Code apontando para os scripts vendorizados (chave `hooks` do .claude/settings.json). */
export function claudeHooks(harness, plugins = ["flow"]) {
  const out = {};
  for (const p of plugins) {
    const file = join(harness, "plugins", p, "hooks", "hooks.json");
    if (!existsSync(file)) continue;
    const { hooks } = JSON.parse(readFileSync(file, "utf8").replaceAll("${CLAUDE_PLUGIN_ROOT}", `$CLAUDE_PROJECT_DIR/${VENDOR}/${p}`));
    for (const [event, entries] of Object.entries(hooks)) out[event] = [...(out[event] ?? []), ...entries];
  }
  return out;
}

/**
 * `harness` na pasta bin da cópia: dentro de uma sessão de agente ele vem antes do CLI global, que pode ser o de
 * outra versão do harness. Só o `resume` funciona a partir do repo; o resto (sync, doctor) precisa do clone.
 */
export function harnessShim(source) {
  return `#!/bin/sh
# Gerado pelo harness sync (.harness/manifest.json); não edite.
if [ "$1" = resume ]; then shift; exec "$(dirname "$(readlink -f "$0")")/forge" resume "$@"; fi
echo "harness: este repo está em modo sync: rode pelo clone do harness${source ? ` (${source})` : ""}: node <clone>/cli/harness.mjs $*" >&2
exit 1
`;
}

/**
 * owner/nome do harness, pelo `repository` do package.json dele: é versionado, então o resultado do sync não
 * varia com o remote de cada clone. null fora do github.com: o manifesto e os links não levam host.
 */
export function sourceRepo(harness) {
  try {
    const { repository } = JSON.parse(readFileSync(join(harness, "package.json"), "utf8"));
    const p = parseRemoteUrl(typeof repository === "string" ? repository : repository?.url);
    return p?.host === "github.com" ? { full: `${p.owner}/${p.name}`, name: p.name } : null;
  } catch {
    return null;
  }
}

/** Arquivos desejados: Map caminho → { content, mode? }. */
export function desiredFiles(harness, { plugins, targets = TARGETS, source = null }) {
  const { items, names } = planNames(harness, plugins);
  const out = new Map();
  const put = (p, content, mode) => out.set(p, { content, mode });
  for (const p of plugins) {
    const dir = join(harness, "plugins", p);
    // Versão do plugin: o registro de achados e o aviso de atualização da sessão a leem daqui.
    const meta = join(dir, ".claude-plugin", "plugin.json");
    if (existsSync(meta)) put(`${VENDOR}/${p}/.claude-plugin/plugin.json`, readFileSync(meta, "utf8"));
    for (const sub of ["scripts", "bin", "templates", "references"]) {
      for (const f of walk(join(dir, sub))) {
        const abs = join(dir, sub, f);
        put(`${VENDOR}/${p}/${sub}/${vendorName(f)}`, readFileSync(abs, isText(f) ? "utf8" : undefined), statSync(abs).mode & 0o111 ? 0o755 : undefined);
      }
    }
  }
  for (const i of items) {
    const dir = join(harness, "plugins", i.plugin);
    if (i.kind === "skill") {
      for (const f of walk(join(dir, "skills", i.name))) {
        const raw = readFileSync(join(dir, "skills", i.name, f), isText(f) ? "utf8" : undefined);
        let content = typeof raw === "string" ? translate(raw, i.plugin, names) : raw;
        if (f === "SKILL.md" && i.final !== i.name) content = content.replace(/^name: .*$/m, `name: ${i.final}`);
        put(`.claude/skills/${i.final}/${f}`, content);
      }
    } else if (i.kind === "command") {
      const { head, body } = splitFrontmatter(translate(readFileSync(join(dir, "commands", `${i.name}.md`), "utf8"), i.plugin, names));
      // Command era só o usuário quem disparava: a skill gerada mantém isso (ship, pr e commit agem fora do repo).
      const lines = head.filter((l) => !l.startsWith("name:"));
      if (!lines.some((l) => l.startsWith("disable-model-invocation:"))) lines.push("disable-model-invocation: true");
      put(`.claude/skills/${i.final}/SKILL.md`, `---\nname: ${i.final}\n${lines.join("\n")}\n---\n${body}`);
      // Frontmatter inválido faz o OpenCode descartar o command em silêncio: a descrição vai sempre entre aspas.
      const description = lines.find((l) => l.startsWith("description:"))?.slice(12).trim() ?? i.final;
      if (targets.includes("opencode")) put(`.opencode/commands/${i.final}.md`, `---\ndescription: ${JSON.stringify(description)}\n---\n${body}`);
    } else {
      const text = translate(readFileSync(join(dir, "agents", `${i.name}.md`), "utf8"), i.plugin, names).replace(/^name: .*$/m, `name: ${i.final}`);
      if (targets.includes("claude")) put(`.claude/agents/${i.final}.md`, text);
      if (targets.includes("opencode")) put(`.opencode/agents/${i.final}.md`, opencodeAgent(text));
    }
  }
  if (targets.includes("opencode")) put(".opencode/plugins/harness-guard.js", opencodePlugin(plugins));
  if (plugins.includes("flow")) put(`${VENDOR}/flow/bin/harness`, harnessShim(source?.full), 0o755);
  return out;
}

export function readManifest(root) {
  try {
    return JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
  } catch {
    return { files: {} };
  }
}

/**
 * Plano do sync contra o disco e o manifesto. Ações: create | update | delete | keep (igual) |
 * edited (gerado e editado à mão: não sobrescreve) | foreign (existe e não é do harness: nunca toca).
 */
export function planDistribution(root, desired) {
  const manifest = readManifest(root);
  const plan = [];
  for (const [path, { content }] of desired) {
    const abs = join(root, path);
    const want = sha(content);
    if (!existsSync(abs)) {
      plan.push({ path, action: "create" });
      continue;
    }
    const cur = sha(readFileSync(abs));
    const known = manifest.files[path];
    if (cur === want) plan.push({ path, action: "keep" });
    else if (!known) plan.push({ path, action: "foreign" });
    else if (known !== cur) plan.push({ path, action: "edited" });
    else plan.push({ path, action: "update" });
  }
  for (const [path, known] of Object.entries(manifest.files)) {
    if (desired.has(path)) continue;
    const abs = join(root, path);
    if (!existsSync(abs)) continue;
    plan.push({ path, action: sha(readFileSync(abs)) === known ? "delete" : "edited" });
  }
  return plan;
}

/** Aplica o plano e regrava o manifesto (só com os arquivos que o harness controla de fato). */
export function applyDistribution(root, desired, plan, { version = null, source = null } = {}) {
  const manifest = readManifest(root);
  const files = {};
  for (const { path, action } of plan) {
    const abs = join(root, path);
    if (action === "create" || action === "update") {
      const { content, mode } = desired.get(path);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content);
      if (mode) chmodSync(abs, mode);
    }
    if (action === "delete") {
      rmSync(abs);
      // Sobe apagando as pastas que ficaram vazias, até a raiz do repo.
      for (let dir = dirname(abs); dir.startsWith(root + "/") && readdirSync(dir).length === 0; dir = dirname(dir)) rmSync(dir, { recursive: true });
    }
    if (["create", "update", "keep"].includes(action)) files[path] = sha(desired.get(path).content);
    if (action === "edited") files[path] = manifest.files[path]; // continua do harness; o doctor acusa
  }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
  mkdirSync(dirname(join(root, MANIFEST)), { recursive: true });
  writeFileSync(join(root, MANIFEST), JSON.stringify({ generatedBy: "harness sync", ...(source && { source }), version, files: sorted }, null, 2) + "\n");
}

const HOOK_MARK = new RegExp(`${VENDOR.replaceAll(".", "\\.")}/[\\w-]+/scripts/hooks\\.mjs`);

/** .claude/settings.json: hooks do repo, sem marketplace nem plugins do harness. O resto é do projeto. */
export function claudeSettingsForSync(cur, hooks, marketplace = "agent-harness") {
  // Hooks do projeto no mesmo evento ficam; os do harness (pelo caminho do hooks.mjs) são trocados.
  // A limpeza passa por todos os eventos: plugin que saiu do perfil não deixa hook apontando para script apagado.
  const merged = {};
  for (const [event, entries] of Object.entries(cur.hooks ?? {})) {
    // Hook a hook: o do projeto pode dividir a mesma entrada (matcher) com o do harness.
    const own = entries.flatMap((e) => {
      const hooks = (e.hooks ?? []).filter((h) => !HOOK_MARK.test(h.command ?? ""));
      return hooks.length === (e.hooks ?? []).length ? [e] : hooks.length ? [{ ...e, hooks }] : [];
    });
    if (own.length || !entries.length) merged[event] = own;
  }
  for (const [event, entries] of Object.entries(hooks)) merged[event] = [...(merged[event] ?? []), ...entries];
  const out = { ...cur, hooks: merged };
  if (out.extraKnownMarketplaces) {
    const { [marketplace]: _drop, ...rest } = out.extraKnownMarketplaces;
    if (Object.keys(rest).length) out.extraKnownMarketplaces = rest;
    else delete out.extraKnownMarketplaces;
  }
  if (out.enabledPlugins) {
    const rest = Object.fromEntries(Object.entries(out.enabledPlugins).filter(([k]) => !k.endsWith(`@${marketplace}`)));
    if (Object.keys(rest).length) out.enabledPlugins = rest;
    else delete out.enabledPlugins;
  }
  return out;
}

// Mesmos denies do perfil do Claude e o que o guard sempre pergunta: valem mesmo com `opencode --auto`.
export const OPENCODE_BASH = {
  "git push --force*": "deny",
  "git push -f*": "deny",
  "git push * --force*": "deny",
  "git push * -f*": "deny",
  "git commit * --no-verify*": "deny",
  "git commit --no-verify*": "deny",
  "git push * --no-verify*": "deny",
  "git push --no-verify*": "deny",
  "forge pr merge*": "ask",
  "forge pr create * --skip-checks*": "ask",
};

/** opencode.json: acrescenta as regras de bash do harness (a última que casa vence: as do harness vão depois). */
export function opencodeConfigForSync(cur) {
  const bash = typeof cur.permission?.bash === "object" ? cur.permission.bash : cur.permission?.bash ? { "*": cur.permission.bash } : {};
  const merged = { ...Object.fromEntries(Object.entries(bash).filter(([k]) => !(k in OPENCODE_BASH))), ...OPENCODE_BASH };
  return { $schema: "https://opencode.ai/config.json", ...cur, permission: { ...(cur.permission ?? {}), bash: merged } };
}

/** Para o doctor: arquivo gerado editado à mão ou desatualizado em relação ao harness atual. */
export function distributionChecks(root, desired) {
  const plan = planDistribution(root, desired);
  const edited = plan.filter((p) => p.action === "edited").map((p) => p.path);
  const stale = plan.filter((p) => ["create", "update", "delete"].includes(p.action)).map((p) => p.path);
  const foreign = plan.filter((p) => p.action === "foreign").map((p) => p.path);
  const list = (xs) => `${xs.slice(0, 5).join(", ")}${xs.length > 5 ? ` e mais ${xs.length - 5}` : ""}`;
  return [
    { name: "cópia do harness sem edição à mão", ok: !edited.length, detail: edited.length ? `editados: ${list(edited)} (mova a mudança para o harness ou para um arquivo do projeto)` : "" },
    { name: "cópia do harness em dia", ok: !stale.length, detail: stale.length ? `${stale.length} arquivo(s) diferem do harness: harness sync --yes` : "" },
    ...(foreign.length ? [{ name: "aviso: arquivos do projeto no caminho do harness", ok: false, detail: `não sobrescritos: ${list(foreign)}` }] : []),
  ];
}

/** Regra do Cursor no modo sync: sem plugins, com os CLIs do repo. */
export function syncCursorRule(text) {
  return text.replace(/^Os commands e skills do harness ficam no Claude Code.*$/m, `As skills e os agents do harness ficam versionados em \`.claude/\`. Siga as regras do \`AGENTS.md\` e use os comandos \`forge\`, \`pm\`, \`gates\` e \`wt\` de \`${VENDOR}/flow/bin\`.`);
}

/** Texto do bloco do AGENTS.md no modo sync: sem marketplace, com os nomes das skills sem prefixo de plugin. */
export function syncBlock(block, plugins, names, source = null) {
  const origin = (b) => (source ? b.replace(/usa o \[[^\]]+\]\(https:\/\/github\.com\/[^)]+\)/, `usa o [${source.name}](https://github.com/${source.full})`).replace(/edite em github\.com\/[\w.-]+\/[\w.-]+/, `edite em github.com/${source.full}`) : b);
  return origin(translate(block, "flow", names))
    .replace(/Os plugins do Claude Code \(`[^`]*`\) vêm do marketplace `[^`]*`, declarado em `\.claude\/settings\.json`\./, `Skills, agents, hooks e CLIs (\`${plugins.join(", ")}\`) ficam versionados neste repo pelo \`harness sync\`: Claude Code em \`.claude/\`, OpenCode em \`.opencode/\`, CLIs em \`${VENDOR}/\`. O \`.harness/manifest.json\` lista o que é gerado: não edite esses arquivos à mão.`)
    .replace(/^> Sem os plugins.*$/m, `> Os comandos \`forge\`, \`pm\`, \`gates\` e \`wt\` ficam em \`${VENDOR}/flow/bin\`: o hook de sessão do Claude Code e o plugin do OpenCode os põem no PATH. No terminal, acrescente essa pasta ao PATH.`);
}

/**
 * Ponto de entrada do `harness init`/`sync` com `distribution.mode: "sync"` no .harness/config.json.
 * Devolve null fora do modo sync.
 */
export function distributionFor(harness, cfg, profilePlugins = []) {
  const d = cfg.distribution;
  if (d?.mode !== "sync") return null;
  // Plugin de overlay (nome@outro-marketplace) não está no harness: segue pelo marketplace, com aviso.
  const overlay = d.plugins ? [] : profilePlugins.filter((p) => p.includes("@") && !p.endsWith("@agent-harness"));
  const plugins = (d.plugins ?? profilePlugins.filter((p) => !overlay.includes(p)).map((p) => p.split("@")[0])).filter((p) => existsSync(join(harness, "plugins", p)));
  const targets = d.targets ?? TARGETS;
  const { names } = planNames(harness, plugins);
  const source = sourceRepo(harness);
  const desired = desiredFiles(harness, { plugins, targets, source });
  const version = (() => {
    try {
      return JSON.parse(readFileSync(join(harness, "plugins", "flow", ".claude-plugin", "plugin.json"), "utf8")).version;
    } catch {
      return null;
    }
  })();
  return {
    plugins,
    targets,
    desired,
    hookScript: plugins.includes("flow") ? HOOK_SCRIPT : undefined, // sem o flow na cópia, o do clone do harness
    warnings: overlay.map((p) => `aviso: ${p} é de overlay e não entra no sync: continua pelo marketplace (.claude/settings.json)`),
    block: (b) => syncBlock(b, plugins, names, source),
    cursor: (t) => syncCursorRule(t),
    text: (t) => translate(t, "flow", names),
    settings: (s) => claudeSettingsForSync(s, claudeHooks(harness, plugins)),
    opencode: (cur) => opencodeConfigForSync(cur),
    plan: (root) => planDistribution(root, desired),
    apply: (root, plan) => applyDistribution(root, desired, plan, { version: version ? `flow ${version}` : null, source: source?.full }),
    checks: (root) => distributionChecks(root, desired),
  };
}

const VERB = { create: "criar", update: "atualizar", delete: "apagar", edited: "editado", foreign: "do projeto" };

/** Resumo do plano para o terminal: contagem por ação e a lista do que não será tocado. */
export function describePlan(plan) {
  const by = (a) => plan.filter((p) => p.action === a);
  const lines = [];
  const changed = ["create", "update", "delete"].map((a) => [a, by(a).length]).filter(([, n]) => n);
  if (changed.length) lines.push(`harness   ${changed.map(([a, n]) => `${n} a ${VERB[a]}`).join(", ")} (.harness/manifest.json)`);
  for (const p of by("edited")) lines.push(`aviso: ${p.path} foi editado à mão: não sobrescrito (harness doctor)`);
  for (const p of by("foreign")) lines.push(`aviso: ${p.path} é do projeto: não sobrescrito`);
  return lines;
}

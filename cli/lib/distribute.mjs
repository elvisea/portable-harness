// Distribuição por sync no projeto (ADR 0013): o harness é materializado dentro do repo, versionado lá, para
// os agentes lerem os mesmos arquivos do mesmo commit. Sem plugins do marketplace. Este é o núcleo: o que é de um
// agente fica em ./adapters/ (ADR 0014).
//
// O que o sync escreve fica em .harness/manifest.json com o hash de cada arquivo. Ele só atualiza ou apaga
// o que está no manifesto e não foi editado à mão; arquivo do projeto fora do manifesto nunca é tocado.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, chmodSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { parseRemoteUrl } from "../../plugins/flow/scripts/lib/config.mjs";
import { ADAPTERS, relevantAdapters, skillHomes } from "./adapters/index.mjs";
import { VENDOR, splitFrontmatter } from "./adapters/shared.mjs";

export const MANIFEST = join(".harness", "manifest.json");
// Script dos git hooks no modo sync: a cópia versionada, relativa à raiz do checkout (não o clone do harness).
export const HOOK_SCRIPT = `${VENDOR}/flow/scripts/githook.mjs`;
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

/**
 * Nomes finais: commands e skills de cada plugin viram skills; agents, agents. Nome repetido entre plugins
 * selecionados vira `<plugin>-<nome>` nos dois (ex.: review do flow e do infra).
 */
export function planNames(harness, plugins, adapters = relevantAdapters()) {
  const reserved = new Set(adapters.flatMap((a) => a.reserved ?? []));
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
    const clash = count(i.kind === "agent", i.name) > 1 || (i.kind !== "agent" && reserved.has(i.name));
    i.final = clash ? `${i.plugin}-${i.name}` : i.name;
    names.set(`${i.plugin}:${i.name}`, i.final);
  }
  return { items, names };
}

// Na cópia, leva `.txt` o modelo que uma ferramenta do projeto acharia sozinha: o runner varre pastas com ponto e rodaria
// a spec, e um segundo biome.json de raiz faz o `biome check .` abortar.
const vendorName = (f) => (/\.(spec|test)\.\w+$|(^|\/)biome\.jsonc?$/.test(f) ? `${f}.txt` : f);

// Sem alvo nenhum, as skills ficam no lugar de sempre.
const homesOf = (adapters) => (adapters.length ? skillHomes(adapters) : skillHomes(ADAPTERS).slice(0, 1));

/**
 * Traduz referências de plugin no texto: `/flow:ship` → `/ship` (ou o sinal de `home`, onde o agente que vai ler o
 * texto acha as skills), `${CLAUDE_PLUGIN_ROOT}` → pasta vendorizada.
 */
export function translate(text, plugin, names, home = homesOf([])[0]) {
  return text
    .replace(/\$\{CLAUDE_PLUGIN_ROOT\}\/skills\/([a-z0-9-]+)\//g, (_, s) => `${home.dir}/${names.get(`${plugin}:${s}`) ?? s}/`)
    .replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, `${VENDOR}/${plugin}`)
    .replace(/(?:\.\.\/)+templates\/([\w./-]*)/g, (_, f) => `${VENDOR}/${plugin}/templates/${vendorName(f)}`)
    // references/ do plugin, comum a várias skills: o da própria skill é alcançado com um `../` só.
    .replace(/(?:\.\.\/){2,}references\/([\w./-]*)/g, (_, f) => `${VENDOR}/${plugin}/references/${f}`)
    .replace(/`templates\/([\w.-][\w./-]*)/g, (_, f) => `\`${VENDOR}/${plugin}/templates/${vendorName(f)}`)
    .replace(/`(?:plugins\/)?(flow|sdd|qa|stack|monorepo|infra)\/templates\/([\w./-]*)/g, (m, p, f) => ([...names.keys()].some((k) => k.startsWith(`${p}:`)) ? `\`${VENDOR}/${p}/templates/${vendorName(f)}` : m))
    .replace(PLUGIN_REF, (m, pre, slash, p, n) => (names.has(`${p}:${n}`) ? `${pre}${slash && home.mention}${names.get(`${p}:${n}`)}` : m));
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
export function desiredFiles(harness, { plugins, adapters, source = null, config = {}, names: { items, names } }) {
  const out = new Map();
  const put = (p, content, mode) => out.set(p, { content, mode });
  const homes = homesOf(adapters);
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
        for (const home of homes) {
          let content = typeof raw === "string" ? translate(raw, i.plugin, names, home) : raw;
          if (f === "SKILL.md" && i.final !== i.name) content = content.replace(/^name: .*$/m, `name: ${i.final}`);
          put(`${home.dir}/${i.final}/${f}`, content);
        }
      }
    } else if (i.kind === "command") {
      const raw = readFileSync(join(dir, "commands", `${i.name}.md`), "utf8");
      const parse = (home) => {
        const { head, body } = splitFrontmatter(translate(raw, i.plugin, names, home));
        // Command era só o usuário quem disparava: a skill gerada mantém isso (ship, pr e commit agem fora do repo).
        const lines = head.filter((l) => !l.startsWith("name:"));
        if (!lines.some((l) => l.startsWith("disable-model-invocation:"))) lines.push("disable-model-invocation: true");
        return { lines, body, description: lines.find((l) => l.startsWith("description:"))?.slice(12).trim() ?? i.final };
      };
      for (const home of homes) {
        const { lines, body } = parse(home);
        put(`${home.dir}/${i.final}/SKILL.md`, `---\nname: ${i.final}\n${lines.join("\n")}\n---\n${body}`);
      }
      for (const a of adapters) {
        const { description, body } = parse(a.skills);
        if (a.command) put(...a.command({ name: i.final, description, body }));
      }
    } else {
      const raw = readFileSync(join(dir, "agents", `${i.name}.md`), "utf8");
      for (const a of adapters) if (a.agent) put(...a.agent({ name: i.final, text: translate(raw, i.plugin, names, a.skills).replace(/^name: .*$/m, `name: ${i.final}`) }));
    }
  }
  for (const a of adapters) for (const [path, content] of a.files?.({ plugins, copied: out, config }) ?? []) put(path, content);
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
export function syncCursorRule(text, [home] = homesOf([])) {
  return text.replace(/^Os commands e skills do harness ficam no Claude Code.*$/m, `As skills e os agents do harness ficam versionados em \`${dirname(home.dir)}/\`. Siga as regras do \`AGENTS.md\` e use os comandos \`forge\`, \`pm\`, \`gates\` e \`wt\` de \`${VENDOR}/flow/bin\`.`);
}

/** Texto do bloco do AGENTS.md no modo sync: sem marketplace, com os nomes das skills sem prefixo de plugin. */
export function syncBlock(block, plugins, names, source = null, adapters = ADAPTERS.filter((a) => a.byDefault)) {
  const homes = homesOf(adapters);
  // Pasta de skills que já fica dentro da pasta de um dos agentes não precisa ser citada.
  const apart = homes.map((h) => h.dir).filter((dir) => !adapters.some((a) => dir.startsWith(a.where.replaceAll("`", ""))));
  const where = [...(apart.length ? [`skills em ${apart.map((dir) => `\`${dir}/\``).join(" e ")}`] : []), ...adapters.map((a) => `${a.name} em ${a.where}`)].join(", ");
  const via = adapters.map((a) => a.pathVia).filter(Boolean);
  const onPath = via.length ? `: ${via.join(", ").replace(/, ([^,]*)$/, " e $1")} ${via.length > 1 ? "os põem" : "os põe"} no PATH` : "";
  const origin = (b) => (source ? b.replace(/usa o \[[^\]]+\]\(https:\/\/github\.com\/[^)]+\)/, `usa o [${source.name}](https://github.com/${source.full})`).replace(/edite em github\.com\/[\w.-]+\/[\w.-]+/, `edite em github.com/${source.full}`) : b);
  return origin(translate(block, "flow", names, homes[0]))
    .replace(/Os plugins do Claude Code \(`[^`]*`\) vêm do marketplace `[^`]*`, declarado em `\.claude\/settings\.json`\./, `Skills, agents, hooks e CLIs (\`${plugins.join(", ")}\`) ficam versionados neste repo pelo \`harness sync\`: ${where}, CLIs em \`${VENDOR}/\`. O \`.harness/manifest.json\` lista o que é gerado: não edite esses arquivos à mão.`)
    .replace(/^> Sem os plugins.*$/m, `> Os comandos \`forge\`, \`pm\`, \`gates\` e \`wt\` ficam em \`${VENDOR}/flow/bin\`${onPath}. No terminal, acrescente essa pasta ao PATH.`);
}

/**
 * Ponto de entrada do `harness init`/`sync` com `distribution.mode: "sync"` no .harness/config.json.
 * Devolve null fora do modo sync. `config` é o .harness/config.json como fica no disco, sem os valores padrão.
 */
export function distributionFor(harness, cfg, profilePlugins = [], { registry = ADAPTERS, config = cfg } = {}) {
  const d = cfg.distribution;
  if (d?.mode !== "sync") return null;
  // Plugin de overlay (nome@outro-marketplace) não está no harness: segue pelo marketplace, com aviso.
  const overlay = d.plugins ? [] : profilePlugins.filter((p) => p.includes("@") && !p.endsWith("@agent-harness"));
  const plugins = (d.plugins ?? profilePlugins.filter((p) => !overlay.includes(p)).map((p) => p.split("@")[0])).filter((p) => existsSync(join(harness, "plugins", p)));
  if (d.targets !== undefined && !Array.isArray(d.targets)) throw new Error(`distribution.targets precisa ser uma lista, como ["claude", "opencode"] (veio ${JSON.stringify(d.targets)})`);
  const { targets } = d;
  const adapters = registry.filter((a) => (targets ? targets.includes(a.id) : a.byDefault));
  const unknown = (targets ?? []).filter((t) => !registry.some((a) => a.id === t));
  const naming = planNames(harness, plugins, relevantAdapters(adapters, registry));
  const { names } = naming;
  const source = sourceRepo(harness);
  const desired = desiredFiles(harness, { plugins, adapters, source, config, names: naming });
  const version = (() => {
    try {
      return JSON.parse(readFileSync(join(harness, "plugins", "flow", ".claude-plugin", "plugin.json"), "utf8")).version;
    } catch {
      return null;
    }
  })();
  return {
    plugins,
    adapters,
    desired,
    hookScript: plugins.includes("flow") ? HOOK_SCRIPT : undefined, // sem o flow na cópia, o do clone do harness
    warnings: [...unknown.map((t) => `aviso: distribution.targets: "${t}" não tem adapter (há: ${registry.map((a) => a.id).join(", ")})`), ...overlay.map((p) => `aviso: ${p} é de overlay e não entra no sync: continua pelo marketplace (.claude/settings.json)`)],
    block: (b) => syncBlock(b, plugins, names, source, adapters),
    cursor: (t) => syncCursorRule(t, homesOf(adapters)),
    text: (t) => translate(t, "flow", names, homesOf(adapters)[0]),
    // Existe nos dois modos do harness e perde o marketplace no sync: passa por aqui mesmo sem o agente nos alvos.
    settings: (s) => registry.find((a) => a.config?.bothModes).config.merge(s, { harness, plugins }),
    /** Configs dos outros agentes: [caminho, merge(atual)]. */
    configs: adapters.filter((a) => a.config && !a.config.bothModes).map((a) => [a.config.path, (cur) => a.config.merge(cur, { harness, plugins })]),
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

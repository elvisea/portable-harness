// Adapter do OpenCode. Contrato em ./index.mjs.
import { GUARD_PATH_IN_TEXT } from "../../../plugins/flow/scripts/lib/autonomy.mjs";
import { VENDOR, splitFrontmatter } from "./shared.mjs";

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
  return `// Gerado pelo harness sync (.harness/manifest.json); não edite. Fonte: cli/lib/adapters/opencode.mjs do harness.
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

/** @type {import("./index.mjs").Adapter} */
export const opencode = {
  id: "opencode",
  name: "OpenCode",
  byDefault: true,
  testedWith: "2.0.31",
  where: "`.opencode/`",
  skills: { dir: ".claude/skills", mention: "/" },
  pathVia: "o plugin do OpenCode",
  generated: [".opencode"],
  protectedPaths: [".opencode/plugins/harness-guard.js", "opencode.json"],
  capabilities: {
    skills: { status: "supported", evidence: "piloto (#6): `release-check` e `merge` pela ferramenta `skill`" },
    commands: { status: "supported", evidence: "piloto (#6): `/pr` e `/flow-review`; teste com o OpenCode instalado" },
    agents: { status: "supported", evidence: "piloto (#6): `code-reviewer` como subagent" },
    guard: { status: "supported", evidence: "piloto (#6), inclusive dentro de subagent; teste de paridade com o Claude Code", note: "Não vê o que um script faz (`node x.mjs`)" },
    confirm: { status: "unsupported", note: "um plugin não abre confirmação: o que pediria OK é bloqueado, e o usuário roda num terminal fora do OpenCode" },
    session: { status: "unsupported", note: "sem hook de sessão no adapter: o bloco do `AGENTS.md` manda rodar `forge resume`" },
    stopGates: { status: "unsupported", note: "o adapter não roda gates ao encerrar: vale o `forge pr create`, que exige gates verdes no HEAD" },
    cliPath: { status: "supported", evidence: "piloto (#6): `forge` e `gates` da cópia; teste do `shell.create.before`" },
    nativeDeny: { status: "unassessed", note: "as regras do `opencode.json` são gravadas; no teste, quem barrou foi o plugin (#25)" },
  },
  // Frontmatter inválido faz o OpenCode descartar o command em silêncio: a descrição vai sempre entre aspas.
  command: ({ name, description, body }) => [`.opencode/commands/${name}.md`, `---\ndescription: ${JSON.stringify(description)}\n---\n${body}`],
  agent: ({ name, text }) => [`.opencode/agents/${name}.md`, opencodeAgent(text)],
  files: ({ plugins }) => [[".opencode/plugins/harness-guard.js", opencodePlugin(plugins)]],
  config: { path: "opencode.json", merge: (cur) => opencodeConfigForSync(cur) },
};

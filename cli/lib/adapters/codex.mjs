// Adapter do Codex. Contrato em ./index.mjs.
import { VENDOR, headValue, mergeHooks, splitFrontmatter } from "./shared.mjs";

const HOOKS_SCRIPT = ".codex/hooks/harness.mjs";

/** String TOML: literal de várias linhas, para o arquivo ficar legível; se o texto tiver `'''`, string comum. */
const toml = (text) => (text.includes("'''") ? JSON.stringify(text).replaceAll("\x7f", "\\u007f") : `'''\n${text}'''`);

/** Agent do Claude → agent do Codex. As tools não têm equivalente: o subagent herda as permissões da sessão. */
export function codexAgent(name, text) {
  const { head, body } = splitFrontmatter(text);
  const description = headValue(head, "description") ?? name;
  return `# Gerado pelo harness sync (.harness/manifest.json); não edite.\nname = ${JSON.stringify(name)}\ndescription = ${JSON.stringify(description)}\ndeveloper_instructions = ${toml(body.trimStart())}\n`;
}

// Guards do PreToolUse por plugin: script e argumentos na cópia do repo.
const GUARDS = { flow: ["flow/scripts/hooks.mjs", "guard"], infra: ["infra/scripts/hooks.mjs"] };

/** Ponte dos hooks: traduz o evento do Codex para os hooks.mjs da cópia, os mesmos do Claude Code. */
export function codexHooksScript(plugins = ["flow"]) {
  const guards = Object.keys(GUARDS).filter((p) => plugins.includes(p)).map((p) => GUARDS[p]);
  return `// Gerado pelo harness sync (.harness/manifest.json); não edite. Fonte: cli/lib/adapters/codex.mjs do harness.
// O guard é o mesmo do Claude Code. O que muda no Codex:
// - \`permissionDecision: "ask"\` não existe: ele marca o hook como falho e RODA o comando. Aqui, ask vira deny.
// - hook que falha também deixa o comando passar: no guard, qualquer erro sai com 2, que bloqueia.
// - a edição chega como um patch só (apply_patch): cada arquivo citado passa pelo guard.
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// .codex/hooks/harness.mjs → raiz do repo.
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const PLUGINS = join(ROOT, "${VENDOR}");
const GUARDS = ${JSON.stringify(guards)};
const BIN = join(PLUGINS, "flow/bin");
const PARALLEL = 8;

function runHook([script, ...args], payload, cwd) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [join(PLUGINS, script), ...args], { cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", fail);
    child.stdin.on("error", () => {}); // o hook pode sair sem ler a entrada; vale o código de saída
    child.on("close", (code) => (code === 0 ? done(out) : fail(new Error(err.trim() || \`saiu com \${code}\`))));
    child.stdin.end(payload);
  });
}

/** Chamadas do Claude equivalentes: um patch vira um Edit por arquivo, com o texto que entra nele. */
function claudeCalls(tool, command, cwd) {
  if (tool !== "apply_patch") return [["Bash", { command }]];
  const files = new Map();
  let current = null;
  for (const line of command.split(/\\r?\\n/)) {
    const m = line.match(/^\\s*\\*\\*\\* (?:(?:Add|Update|Delete) File|Move to):\\s*(.+?)\\s*$/);
    if (m) files.set((current = resolve(cwd, m[1])), files.get(current) ?? []);
    else if (current && line.startsWith("+")) files.get(current).push(line.slice(1));
  }
  if (!files.size) throw new Error("patch sem arquivo reconhecível");
  return [...files].map(([file_path, added]) => ["Edit", { file_path, new_string: added.join("\\n") }]);
}

async function guard(input) {
  const cwd = input.cwd ?? process.cwd();
  if (typeof input.tool_input?.command !== "string") throw new Error(\`\${input.tool_name} sem comando reconhecível\`);
  const jobs = claudeCalls(input.tool_name, input.tool_input.command, cwd).flatMap(([tool_name, tool_input]) =>
    GUARDS.map((g) => [g, JSON.stringify({ ...input, tool_name, tool_input, cwd })]));
  for (let i = 0; i < jobs.length; i += PARALLEL) {
    for (const out of await Promise.all(jobs.slice(i, i + PARALLEL).map(([g, payload]) => runHook(g, payload, cwd)))) {
      const v = out.trim() ? (JSON.parse(out).hookSpecificOutput ?? {}) : {};
      if (v.permissionDecision === "deny") return v.permissionDecisionReason;
      if (v.permissionDecision === "ask") return \`\${v.permissionDecisionReason} — precisa de confirmação do usuário: peça para ele rodar o comando num terminal fora do Codex\`;
    }
  }
  return null; // sem objeção: valem o sandbox e as aprovações do próprio Codex
}

const event = process.argv[2];
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
try {
  const input = JSON.parse(raw);
  if (event === "guard") {
    const reason = await guard(input);
    if (reason) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
  } else {
    process.stdout.write(await runHook(["flow/scripts/hooks.mjs", event], raw, input.cwd ?? ROOT));
    if (event === "session") process.stdout.write(\`Os CLIs do harness não estão no PATH do Codex: comece o comando com export PATH="\${BIN}:$PATH"; antes de forge, pm, gates ou wt. Onde o AGENTS.md citar /nome, a skill é $nome.\\n\`);
  }
} catch (e) {
  process.stderr.write(\`agent-harness: hook \${event} falhou (\${e.message})\\n\`);
  process.exitCode = event === "guard" ? 2 : 1;
}
`;
}

/**
 * Hooks do .codex/hooks.json. O Codex pede para o usuário confiar em cada definição (/hooks) e guarda o hash dela:
 * a linha de comando não muda entre versões do harness, só o script. Sem o script (branch que ainda não tem a cópia),
 * o hook deixa passar, como os git hooks.
 */
export function codexHooks(plugins = ["flow"]) {
  const entry = (event, timeout, extra = {}) => [{ ...extra, hooks: [{ type: "command", command: `f="$(git rev-parse --show-toplevel)/${HOOKS_SCRIPT}"; [ ! -f "$f" ] || node "$f" ${event}${event === "guard" ? " || exit 2" : ""}`, timeout }] }];
  return {
    ...(Object.keys(GUARDS).some((p) => plugins.includes(p)) && { PreToolUse: entry("guard", 30, { matcher: "^(Bash|apply_patch)$" }) }),
    ...(plugins.includes("flow") && { SessionStart: entry("session", 15), Stop: entry("stop", 300) }),
  };
}

/** Regras nativas: os mesmos denies do perfil do Claude. Casam só pelo começo do comando; o guard cobre o resto. */
const RULES = `# Gerado pelo harness sync (.harness/manifest.json); não edite.
prefix_rule(
    pattern = ["git", "push", ["--force", "-f", "--no-verify"]],
    decision = "forbidden",
    justification = "agent-harness: push forçado ou sem os git hooks é ação do usuário",
    match = ["git push --force origin main", "git push -f", "git push --no-verify"],
    not_match = ["git push origin main"],
)
prefix_rule(
    pattern = ["git", "commit", "--no-verify"],
    decision = "forbidden",
    justification = "agent-harness: corrija o que o hook acusou em vez de pulá-lo",
    match = ["git commit --no-verify -m x"],
)
`;

const E2E = "teste com o Codex instalado (`tests/codex.e2e.test.mjs`)";

/** @type {import("./index.mjs").Adapter} */
export const codex = {
  id: "codex",
  name: "Codex",
  byDefault: false,
  testedWith: "0.166.0 e 0.180.0",
  where: "`.codex/`",
  skills: { dir: ".agents/skills", mention: "$" },
  pathVia: null,
  generated: [".codex"],
  protectedPaths: [".codex/hooks.json", HOOKS_SCRIPT, ".codex/rules/harness.rules", ".codex/config.toml"],
  capabilities: {
    skills: { status: "supported", evidence: E2E, note: "Da 0.176 em diante, o modelo vê só o nome das skills: chame com `$nome` ou ligue as descrições com `omit_skill_descriptions = false` em `[features]` no `~/.codex/config.toml`" },
    commands: { status: "supported", evidence: E2E, note: "Viram skills que só o usuário dispara, com `$nome`" },
    agents: { status: "supported", evidence: E2E, note: "Herdam as permissões da sessão: o limite de ferramentas do agent (só leitura) é instrução, não bloqueio" },
    session: { status: "supported", evidence: E2E },
    cliPath: { status: "unsupported", note: "um hook do Codex não muda o PATH: o contexto da sessão manda o modelo exportá-lo no comando" },
    guard: { status: "supported", evidence: `${E2E}, também em subagent e em code mode`, note: "Só depois que o usuário confiar nos hooks (`/hooks`); até lá o Codex os pula. Não vê o `workdir` do comando nem o que é digitado num processo já aberto" },
    confirm: { status: "unsupported", note: "o Codex ignora `ask` e roda o comando: o adapter bloqueia, e o usuário roda num terminal fora do Codex" },
    stopGates: { status: "supported", evidence: E2E },
    nativeDeny: { status: "supported", evidence: `${E2E}, com os hooks desligados`, note: "Só push forçado e `--no-verify`, e só quando a flag vem logo depois do subcomando" },
  },
  // O `disable-model-invocation` da skill não vale no Codex: quem impede o modelo de dispará-la é este arquivo.
  command: ({ name }) => [`.agents/skills/${name}/agents/openai.yaml`, "policy:\n  allow_implicit_invocation: false\n"],
  agent: ({ name, text }) => [`.codex/agents/${name}.toml`, codexAgent(name, text)],
  files: ({ plugins }) => [[HOOKS_SCRIPT, codexHooksScript(plugins)], [".codex/rules/harness.rules", RULES]],
  config: { path: ".codex/hooks.json", merge: (cur, { plugins }) => ({ ...cur, hooks: mergeHooks(cur.hooks, codexHooks(plugins), /\.codex\/hooks\/harness\.mjs/) }) },
};

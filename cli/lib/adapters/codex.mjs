// Adapter do Codex. Contrato em ./index.mjs.
import { createHash } from "node:crypto";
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

// O que na config do projeto muda a decisão do guard.
const GUARD_CONFIG = ["repo", "remote", "branches", "hooks", "infra", "merge", "autonomy"];

/** JSON com as chaves em ordem: reordenar a config não é mudá-la. Vai também, como texto, para o script gerado. */
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join()}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join()}}`;
  return JSON.stringify(v ?? null);
}
/** Fim de linha não conta: com core.autocrlf, o git grava a cópia com CRLF. */
const sealOf = (content) => createHash("sha256").update(String(content).replaceAll("\r\n", "\n")).digest("hex");

/**
 * Impressão digital do código do guard e da config que ele obedece. Um script do projeto (`node x.mjs`) pode alterar os
 * dois sem o guard ver. A pasta `.codex/` é só leitura no sandbox padrão do Codex; `.harness/`, não: por isso ela fica aqui.
 */
function fingerprint(plugins, copied, config) {
  const files = {};
  for (const [path, { content }] of copied) {
    if (Object.keys(GUARDS).some((p) => plugins.includes(p) && path.startsWith(`${VENDOR}/${p}/scripts/`))) files[path] = sealOf(content);
  }
  return { files, config: canonical(GUARD_CONFIG.map((k) => config[k])) };
}

/** Ponte dos hooks: traduz o evento do Codex para os hooks.mjs da cópia, os mesmos do Claude Code. */
export function codexHooksScript(plugins = ["flow"], copied = new Map(), config = {}) {
  const seal = fingerprint(plugins, copied, config);
  const guards = Object.keys(GUARDS).filter((p) => plugins.includes(p)).map((p) => GUARDS[p]);
  return `// Gerado pelo harness sync (.harness/manifest.json); não edite. Fonte: cli/lib/adapters/codex.mjs do harness.
// O guard é o mesmo do Claude Code. O que muda no Codex:
// - \`permissionDecision: "ask"\` não existe: ele marca o hook como falho e RODA o comando. Aqui, ask vira deny.
// - hook que falha ou estoura o tempo também deixa o comando passar: no guard, erro e prazo vencido saem com 2.
// - o bloqueio também sai com 2 e o motivo no stderr, nunca em JSON: o hook roda no shell do usuário, e um texto
//   que o .zshenv imprima estraga o JSON do stdout. O Codex então ignoraria o bloqueio.
// - a edição chega como um patch só (apply_patch): cada arquivo citado passa pelo guard. O apply_patch chamado pelo
//   shell é negado: o guard leria só o comando, não os arquivos.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// .codex/hooks/harness.mjs → raiz do repo.
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const PLUGINS = join(ROOT, "${VENDOR}");
const GUARDS = ${JSON.stringify(guards)};
const BIN = join(PLUGINS, "flow/bin");
const PARALLEL = 8;
const DEADLINE_MS = 20_000; // menor que o timeout do hooks.json
// Código do guard e config que ele obedece, como o harness sync os deixou. Diferença bloqueia tudo.
const SEALED_CONFIG = ${JSON.stringify(seal.config)};
const SEALED_FILES = ${JSON.stringify(seal.files, null, 2)};

${canonical.toString()}
const sealOf = ${sealOf.toString()};

/** O que mudou desde o sync, com o que o usuário deve fazer, ou null. Vale para todo evento: nenhum roda código alterado. */
function tampered() {
  for (const [path, hash] of Object.entries(SEALED_FILES)) {
    let now = null;
    try {
      now = sealOf(readFileSync(join(ROOT, path), "utf8"));
    } catch {}
    if (now !== hash) return \`\${path} mudou desde o último harness sync. Peça ao usuário para conferir a mudança e, num terminal, restaurar: git checkout -- \${path}. Se ela já foi commitada, apagar o arquivo e rodar harness sync --yes pelo clone do harness\`;
  }
  let config;
  try {
    config = JSON.parse(readFileSync(join(ROOT, ".harness/config.json"), "utf8"));
  } catch (e) {
    return \`.harness/config.json está ausente ou não é JSON válido (\${e.message}). Peça ao usuário para corrigir o arquivo num terminal\`;
  }
  if (canonical(${JSON.stringify(GUARD_CONFIG)}.map((k) => config[k])) !== SEALED_CONFIG) return "a config do guard (${GUARD_CONFIG.join(", ")} em .harness/config.json) mudou desde o último harness sync. Peça ao usuário para conferir a mudança e, num terminal, rodar harness sync --yes pelo clone do harness";
  return null;
}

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

/** Caminho real, mesmo que o arquivo ainda não exista: um symlink não esconde o que vai ser gravado. */
function real(p) {
  try {
    return realpathSync(p);
  } catch {
    return dirname(p) === p ? p : join(real(dirname(p)), basename(p));
  }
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
  return [...files].flatMap(([path, added]) => [...new Set([path, real(path)])].map((file_path) => ["Edit", { file_path, new_string: added.join("\\n") }]));
}

async function guard(input) {
  const cwd = input.cwd ?? process.cwd();
  if (typeof input.tool_input?.command !== "string") throw new Error(\`\${input.tool_name} sem comando reconhecível\`);
  if (input.tool_name !== "apply_patch" && /apply[-_]?patch/i.test(input.tool_input.command)) return "agent-harness: apply_patch pelo shell esconde do guard os arquivos alterados. Use a ferramenta apply_patch";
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

/** Código 2 com o motivo no stderr: bloqueia a ferramenta (guard) ou devolve o trabalho ao modelo (stop). */
function refuse(reason) {
  process.stderr.write(\`\${reason}\\n\`, () => process.exit(2));
}

const event = process.argv[2];
if (event === "guard") setTimeout(() => refuse("agent-harness: o guard não respondeu a tempo"), DEADLINE_MS).unref();
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
try {
  const input = JSON.parse(raw);
  const changed = tampered();
  if (changed) {
    // O código alterado não roda em evento nenhum: os hooks rodam fora do sandbox, e ele reescreveria este arquivo.
    const note = \`agent-harness: \${changed}. Até lá, shell e edição ficam bloqueados\`;
    if (event === "guard") refuse(note);
    else process.stdout.write(event === "stop" ? JSON.stringify({ systemMessage: note }) : \`\${note}\\n\`);
  } else if (event === "guard") {
    const reason = await guard(input);
    if (reason) refuse(reason);
  } else {
    const out = await runHook(["flow/scripts/hooks.mjs", event], raw, input.cwd ?? ROOT);
    const block = event === "stop" && out.trim() ? JSON.parse(out) : {};
    if (block.decision === "block") refuse(block.reason);
    else process.stdout.write(out);
    if (event === "session") process.stdout.write(\`Os CLIs do harness não estão no PATH do Codex: comece o comando com export PATH="\${BIN}:$PATH"; antes de forge, pm, gates ou wt. Onde o AGENTS.md citar /nome, a skill é $nome.\\n\`);
  }
} catch (e) {
  const reason = \`agent-harness: hook \${event} falhou (\${e.message})\`;
  if (event === "guard") refuse(reason);
  else {
    process.stderr.write(\`\${reason}\\n\`);
    process.exitCode = 1;
  }
}
`;
}

/**
 * Hooks do .codex/hooks.json. O Codex pede para o usuário confiar em cada definição (/hooks) e guarda o hash dela:
 * a linha de comando não muda entre versões do harness, só o script. Ele é procurado da pasta da sessão para cima, e
 * não pelo git: um `git init` numa subpasta mudaria a raiz e desligaria o guard. Sem o script (branch que ainda não tem
 * a cópia), o hook deixa passar, como os git hooks.
 */
export function codexHooks(plugins = ["flow"]) {
  const entry = (event, timeout, extra = {}) => [{ ...extra, hooks: [{ type: "command", command: `sh -c 'd=$PWD; while [ ! -f "$d/${HOOKS_SCRIPT}" ] && [ "$d" != / ]; do d=$(dirname "$d"); done; f="$d/${HOOKS_SCRIPT}"; [ ! -f "$f" ] || node "$f" ${event}${event === "guard" ? " || exit 2" : ""}'`, timeout }] }];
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
    guard: { status: "supported", evidence: `${E2E}, também em subagent e em code mode`, note: "Só depois que o usuário confiar nos hooks (`/hooks`); até lá o Codex os pula. Não vê o que um script faz, ferramentas de MCP, o `workdir` do comando nem o que é digitado num processo já aberto" },
    confirm: { status: "unsupported", note: "o Codex ignora `ask` e roda o comando: o adapter bloqueia, e o usuário roda num terminal fora do Codex" },
    stopGates: { status: "supported", evidence: E2E },
    nativeDeny: { status: "supported", evidence: `${E2E}, com os hooks desligados`, note: "Só push forçado e `--no-verify`, e só quando a flag vem logo depois do subcomando" },
  },
  // O `disable-model-invocation` da skill não vale no Codex: quem impede o modelo de dispará-la é este arquivo.
  command: ({ name }) => [`.agents/skills/${name}/agents/openai.yaml`, "policy:\n  allow_implicit_invocation: false\n"],
  agent: ({ name, text }) => [`.codex/agents/${name}.toml`, codexAgent(name, text)],
  files: ({ plugins, copied, config }) => [[HOOKS_SCRIPT, codexHooksScript(plugins, copied, config)], [".codex/rules/harness.rules", RULES]],
  config: { path: ".codex/hooks.json", merge: (cur, { plugins }) => ({ ...cur, hooks: mergeHooks(cur.hooks, codexHooks(plugins), /\.codex\/hooks\/harness\.mjs/) }) },
};

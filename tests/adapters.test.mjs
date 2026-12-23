// Contrato dos adapters do modo sync (ADR 0014).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ADAPTERS, CAPABILITIES, adapterProblems, gapsLine, renderMatrix } from "../cli/lib/adapters/index.mjs";
import { distributionFor } from "../cli/lib/distribute.mjs";
import { CONTROL_FILE, GUARD_FILE, GUARD_PATH_IN_TEXT } from "../plugins/flow/scripts/lib/autonomy.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const HARNESS = join(ROOT, "cli/harness.mjs");
const run = (cwd, ...args) => spawnSync(process.execPath, [HARNESS, ...args], { cwd, encoding: "utf8" });
function syncRepo(distribution) {
  const d = mkdtempSync(join(tmpdir(), "adapters-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
  execFileSync("git", ["remote", "add", "origin", "https://github.com/acme/app.git"], { cwd: d });
  writeFileSync(join(d, "package.json"), "{}");
  mkdirSync(join(d, ".harness"));
  writeFileSync(join(d, ".harness/config.json"), JSON.stringify({ distribution: { mode: "sync", ...distribution } }));
  return d;
}
const all = (status, extra) => Object.fromEntries(Object.keys(CAPABILITIES).map((k) => [k, { status, ...extra }]));

test("adapters: todos cumprem o contrato, com id único e o mesmo conjunto do config.schema.json", () => {
  for (const a of ADAPTERS) assert.deepEqual(adapterProblems(a), [], a.id);
  const ids = ADAPTERS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  const schema = JSON.parse(readFileSync(join(ROOT, "templates/harness/config.schema.json"), "utf8"));
  assert.deepEqual(schema.properties.distribution.properties.targets.items.enum, ids);
});

test("adapters: o contrato recusa suposição — suportada sem evidência, lacuna sem nota e capacidade esquecida", () => {
  const base = { id: "x", name: "X", where: "`.x/`", byDefault: false, generated: [], protectedPaths: [] };
  assert.deepEqual(adapterProblems({ ...base, capabilities: all("unassessed", { note: "n" }) }), []);
  assert.match(adapterProblems({ ...base, capabilities: all("supported") }).join("\n"), /guard: supported sem evidence/);
  assert.match(adapterProblems({ ...base, capabilities: all("unsupported") }).join("\n"), /guard: unsupported sem note/);
  const { guard: _, ...missing } = all("unassessed", { note: "n" });
  assert.deepEqual(adapterProblems({ ...base, capabilities: missing }), ["capacidade guard não declarada (na dúvida, unassessed)"]);
  assert.match(adapterProblems({ ...base, capabilities: { ...missing, guard: { status: true } } }).join(), /status inválido/);
  assert.match(adapterProblems({ ...base, capabilities: { ...all("unassessed", { note: "n" }), voo: {} } }).join(), /desconhecida: voo/);
});

test("adapters: o guard protege os arquivos que desligariam a proteção de cada agente", () => {
  for (const a of ADAPTERS) {
    assert.ok(a.protectedPaths.length, a.id);
    for (const p of a.protectedPaths) {
      assert.match(`/repo/${p}`, GUARD_FILE, `edição: ${a.id}: ${p}`);
      assert.match(`/repo/${p}`, CONTROL_FILE, `aprovação automática: ${a.id}: ${p}`);
      assert.match(`rm ${p}`, GUARD_PATH_IN_TEXT, `shell: ${a.id}: ${p}`);
    }
  }
});

test("adapters: agente novo entra só pelo registro, sem mudar o núcleo do sync", () => {
  const novo = {
    id: "novo", name: "Agente Novo", byDefault: false, testedWith: null, where: "`.novo/`", pathVia: null, generated: [".novo"], protectedPaths: [], reserved: ["ship"],
    capabilities: all("unassessed", { note: "n" }),
    command: ({ name, description }) => [`.novo/commands/${name}.txt`, description],
    agent: ({ name, text }) => [`.novo/agents/${name}.md`, text],
    files: ({ plugins }) => [[".novo/plugins.txt", plugins.join(",")]],
    config: { path: "novo.json", merge: (cur, { plugins }) => ({ ...cur, plugins }) },
  };
  const registry = [...ADAPTERS, novo];
  const dist = (targets) => distributionFor(ROOT, { distribution: { mode: "sync", plugins: ["flow"], targets } }, [], { registry });
  const d = dist(["novo"]);
  const paths = [...d.desired.keys()];
  for (const p of [".novo/commands/flow-ship.txt", ".novo/agents/code-reviewer.md", ".novo/plugins.txt", ".claude/skills/flow-ship/SKILL.md"]) assert.ok(paths.includes(p), p);
  assert.ok(!paths.some((p) => /^\.(opencode|claude\/agents)\//.test(p)), "nada dos agentes não escolhidos");
  assert.deepEqual(d.configs.map(([p, merge]) => [p, merge({ a: 1 })]), [["novo.json", { a: 1, plugins: ["flow"] }]]);
  assert.ok(![...dist(undefined).desired.keys()].some((p) => p.startsWith(".novo")), "byDefault false: não entra sem pedir");
  assert.ok(dist(undefined).desired.has(".claude/skills/ship/SKILL.md"), "nome reservado de agente não pedido não renomeia command");
  assert.throws(() => dist("opencode"), /precisa ser uma lista/);
  assert.match(dist(["claude", "codexx"]).warnings.join("\n"), /"codexx" não tem adapter/);
});

test("adapters: doc com a matriz em dia, comando harness adapters e lacunas no doctor", () => {
  const doc = readFileSync(join(ROOT, "docs/adapters.md"), "utf8");
  const block = doc.match(/<!-- matriz:início[^>]*-->\n\n([\s\S]*?)\n\n<!-- matriz:fim -->/)?.[1];
  assert.equal(block, renderMatrix(), "atualize docs/adapters.md com a saída de `harness adapters`");
  assert.equal(run(ROOT, "adapters").stdout.trim(), renderMatrix());
  const d = syncRepo({ plugins: ["flow"], targets: ["opencode"] });
  const out = run(d, "doctor", "--offline").stdout;
  const opencode = ADAPTERS.find((a) => a.id === "opencode");
  assert.ok(out.includes(gapsLine(opencode)), out);
  assert.match(gapsLine(opencode), /^OpenCode \(testado na [\d.]+\): não suporta: .*Confirmação.* \| não avaliado: /);
  assert.doesNotMatch(out, /agente\s+Claude Code/);
});

test("adapters: AGENTS.md só cita os agentes escolhidos", () => {
  const text = (targets) => {
    const d = syncRepo({ plugins: ["flow"], ...(targets && { targets }) });
    assert.equal(run(d, "init", "--yes").status, 0);
    return readFileSync(join(d, "AGENTS.md"), "utf8");
  };
  assert.match(text(), /Claude Code em `\.claude\/`, OpenCode em `\.opencode\/`, CLIs em/);
  const only = text(["opencode"]);
  assert.match(only, /skills em `\.claude\/skills\/`, OpenCode em `\.opencode\/`, CLIs em/);
  assert.match(only, /: o plugin do OpenCode os põe no PATH/);
});

test("adapters: o hook de sessão gravado no .claude/settings.json dá o contexto e põe os CLIs no PATH", () => {
  const d = syncRepo({ plugins: ["flow"] });
  assert.equal(run(d, "init", "--yes").status, 0);
  const { hooks } = JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8"));
  const envFile = join(d, "env.sh");
  const r = spawnSync("sh", ["-c", hooks.SessionStart[0].hooks[0].command], { cwd: d, encoding: "utf8", input: JSON.stringify({ session_id: "adapters-teste", cwd: d }), env: { ...process.env, CLAUDE_PROJECT_DIR: d, CLAUDE_ENV_FILE: envFile } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /agent-harness: forge=github repo=acme\/app/);
  assert.ok(existsSync(envFile));
  const which = spawnSync("sh", ["-c", `. "${envFile}"; command -v forge`], { cwd: d, encoding: "utf8" });
  assert.ok(which.stdout.startsWith(join(d, ".harness/plugins/flow/")), `forge da cópia deste projeto: ${which.stdout}`);
});

test("adapters: o guard do flow gravado no .claude/settings.json barra o push forçado", () => {
  const d = syncRepo({ plugins: ["flow"] });
  assert.equal(run(d, "init", "--yes").status, 0);
  const { hooks } = JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8"));
  const guard = (command) => spawnSync("sh", ["-c", hooks.PreToolUse[0].hooks[0].command], { cwd: d, encoding: "utf8", input: JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: d }), env: { ...process.env, CLAUDE_PROJECT_DIR: d } });
  assert.equal(JSON.parse(guard("git push --force origin main").stdout).hookSpecificOutput.permissionDecision, "deny");
  assert.doesNotMatch(guard("git status").stdout, /"(deny|ask)"/);
});

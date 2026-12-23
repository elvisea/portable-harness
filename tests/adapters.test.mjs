// Contrato dos adapters do modo sync (ADR 0014).
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ADAPTERS, CAPABILITIES, adapterProblems, gapsLine, renderMatrix } from "../cli/lib/adapters/index.mjs";
import { publicRunnerCheck } from "../cli/lib/runner.mjs";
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
  const base = { id: "x", name: "X", where: "`.x/`", skills: { dir: ".x/skills", mention: "/" }, byDefault: false, generated: [], protectedPaths: [] };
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
    id: "novo", name: "Agente Novo", byDefault: false, testedWith: null, where: "`.novo/`", skills: { dir: ".novo/skills", mention: "@" }, pathVia: null, generated: [".novo"], protectedPaths: [], reserved: ["ship"],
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
  for (const p of [".novo/commands/flow-ship.txt", ".novo/agents/code-reviewer.md", ".novo/plugins.txt", ".novo/skills/flow-ship/SKILL.md"]) assert.ok(paths.includes(p), p);
  assert.ok(!paths.some((p) => /^\.(opencode|claude|agents|codex)\//.test(p)), "nada dos agentes não escolhidos");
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

// ---------- Codex (ADR 0015): o que não depende do binário; com ele, tests/codex.e2e.test.mjs ----------

test("codex: skills em .agents/skills com $nome, sem mexer nas do Claude, e hooks do projeto preservados", () => {
  const d = syncRepo({ plugins: ["flow", "infra"], targets: ["claude", "codex"] });
  mkdirSync(join(d, ".codex"));
  const own = { type: "command", command: "echo meu" };
  writeFileSync(join(d, ".codex/hooks.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [own] }] } }));
  assert.equal(run(d, "init", "--yes").status, 0);
  const read = (p) => readFileSync(join(d, p), "utf8");
  assert.match(read(".agents/skills/ship/SKILL.md"), /\$start\b/);
  assert.match(read(".claude/skills/ship/SKILL.md"), /\/start\b/);
  assert.doesNotMatch(read(".agents/skills/ship/SKILL.md"), /\.claude\/skills|CLAUDE_PLUGIN_ROOT/);
  assert.match(read(".agents/skills/ship/agents/openai.yaml"), /allow_implicit_invocation: false/);
  assert.ok(!existsSync(join(d, ".agents/skills/pr-watch/agents/openai.yaml")), "skill comum continua ao alcance do modelo");
  assert.match(read(".codex/agents/code-reviewer.toml"), /^description = "Revisor sênior/m);
  const hooks = () => JSON.parse(read(".codex/hooks.json")).hooks;
  assert.deepEqual(hooks().PreToolUse[0].hooks, [own]);
  assert.equal(hooks().PreToolUse.length, 2);
  assert.match(run(d, "sync", "--yes").stdout, /nada a mudar/);
  // Sai do alvo: os arquivos gerados somem e os do Claude ficam.
  const cfg = JSON.parse(read(".harness/config.json"));
  writeFileSync(join(d, ".harness/config.json"), JSON.stringify({ ...cfg, distribution: { ...cfg.distribution, targets: ["claude"] } }));
  assert.equal(run(d, "sync", "--yes").status, 0);
  assert.ok(!existsSync(join(d, ".agents")) && !existsSync(join(d, ".codex/hooks/harness.mjs")));
  assert.ok(existsSync(join(d, ".claude/skills/ship/SKILL.md")));
});

test("codex: o guard decide igual ao do Claude Code, com ask virando deny", () => {
  const d = syncRepo({ plugins: ["flow"], targets: ["codex"] });
  assert.equal(run(d, "init", "--yes").status, 0);
  const call = (script, args, payload) => spawnSync(process.execPath, [join(d, script), ...args], { cwd: d, encoding: "utf8", input: typeof payload === "string" ? payload : JSON.stringify({ cwd: d, ...payload }) });
  // No Codex, o bloqueio é o código 2 com o motivo no stderr; nada no stdout, que o shell do usuário pode sujar.
  const refused = (r) => (assert.equal(r.stdout, ""), r.status === 2 && !/falhou|a tempo/.test(r.stderr) ? "deny" : r.status === 0 ? null : r.stderr);
  const verdict = (r) => (r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : null);
  const codex = (p) => call(".codex/hooks/harness.mjs", ["guard"], p);
  for (const command of ["git push --force origin main", "git commit --no-verify -m x", "forge pr merge 3", "cat .env", "rm -rf .codex", "cp x .codex/hooks.json", "git status", "node -v"]) {
    const p = { tool_name: "Bash", tool_input: { command } };
    const c = verdict(call(".harness/plugins/flow/scripts/hooks.mjs", ["guard"], p));
    assert.equal(refused(codex(p)), c === "deny" || c === "ask" ? "deny" : null, `${command} (claude: ${c})`);
  }
  const patch = (command) => codex({ tool_name: "apply_patch", tool_input: { command } });
  assert.equal(refused(patch("*** Begin Patch\n*** Update File: src/a.ts\n@@\n+cita .codex/hooks.json\n*** End Patch")), null, "citar o caminho no texto não é mexer nele");
  assert.equal(refused(patch("*** Begin Patch\r\n*** Delete File: .codex/hooks.json\r\n*** End Patch")), "deny");
  symlinkSync(".codex", join(d, "atalho"));
  assert.equal(refused(patch("*** Begin Patch\n*** Add File: atalho/config.toml\n+x\n*** End Patch")), "deny", "symlink para a pasta protegida");
  for (const command of ["apply_patch <<'EOF'\n*** Begin Patch\n*** Delete File: .codex/hooks/harness.mjs\n*** End Patch\nEOF", "cat p | applypatch"]) assert.equal(refused(codex({ tool_name: "Bash", tool_input: { command } })), "deny", command);
  // Entrada que o adapter não entende bloqueia (código 2): nos outros códigos, o Codex segue com a ferramenta.
  for (const r of [patch("sem arquivo"), codex("não é json"), codex({ tool_name: "Bash", tool_input: {} })]) assert.ok(r.status === 2 && /falhou/.test(r.stderr), r.stderr);
  // O comando que o teste do Codex real usa para provar o guard de infra passa pelo do flow.
  assert.equal(refused(codex({ tool_name: "Bash", tool_input: { command: "ansible-vault view nao-existe.yml" } })), null);
});

test("doctor: avisa de runner self-hosted em repo público", () => {
  const api = (over) => (path) => {
    const data = { "repos/a/b": { private: false }, ...over };
    const k = path.split("?")[0];
    return k in data ? { code: 0, stdout: JSON.stringify(data[k]) } : { code: 1, stdout: "" };
  };
  const vars = (value) => ({ "repos/a/b/actions/variables": { variables: [{ name: "CI_RUNNER", value }] } });
  assert.equal(publicRunnerCheck("a/b", api(vars("casa"))).ok, false);
  assert.equal(publicRunnerCheck("a/b", api({ "repos/a/b/actions/runners": { total_count: 1 } })).ok, false);
  const none = { "repos/a/b/actions/runners": { total_count: 0 } };
  assert.equal(publicRunnerCheck("a/b", api({ ...none, ...vars("ubuntu-24.04") })).ok, true);
  assert.equal(publicRunnerCheck("a/b", api({ ...none, ...vars("ubuntu-vps") })).ok, false, "label próprio com nome parecido");
  assert.equal(publicRunnerCheck("a/b", api({})), null, "sem permissão para ler: não diz que está certo");
  assert.equal(publicRunnerCheck("a/b", api({ "repos/a/b": { private: true }, ...vars("casa") })), null);
  assert.equal(publicRunnerCheck("a/b", () => ({ code: 1, stdout: "" })), null, "sem gh: calado");
});

test("codex: a impressão digital do guard acompanha a config e a cópia, sem falso alarme", () => {
  const d = syncRepo({ plugins: ["flow", "infra"], targets: ["codex"] });
  assert.equal(run(d, "init", "--yes").status, 0);
  const guard = () => spawnSync(process.execPath, [join(d, ".codex/hooks/harness.mjs"), "guard"], { cwd: d, encoding: "utf8", input: JSON.stringify({ cwd: d, tool_name: "Bash", tool_input: { command: "git status" } }) });
  const change = (over) => {
    const f = join(d, ".harness/config.json");
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), ...over }, null, 4));
  };
  assert.equal(guard().status, 0, guard().stderr);
  assert.match(run(d, "doctor", "--offline").stdout, /✓ cópia do harness em dia/);
  change({ gates: { fast: ["lint"] } });
  assert.equal(guard().status, 0, "config que não é do guard não bloqueia");
  change({ hooks: { allowEnvRead: true } });
  assert.match(guard().stderr, /a config do guard .* mudou/);
  assert.equal(run(d, "sync", "--yes").status, 0);
  assert.equal(guard().status, 0, guard().stderr);
  writeFileSync(join(d, ".harness/plugins/infra/scripts/hooks.mjs"), "");
  assert.match(guard().stderr, /plugins\/infra\/scripts\/hooks\.mjs mudou/);
  // A saída que a mensagem indica quando a edição já foi commitada.
  rmSync(join(d, ".harness/plugins/infra/scripts/hooks.mjs"));
  assert.equal(run(d, "sync", "--yes").status, 0);
  assert.equal(guard().status, 0, guard().stderr);
  // Ordem das chaves e fim de linha não são mudança; `repo` é: o guard decide por ele.
  change({ hooks: { stopGates: true, allowEnvRead: true } });
  assert.equal(run(d, "sync", "--yes").status, 0);
  change({ hooks: { allowEnvRead: true, stopGates: true } });
  const lib = join(d, ".harness/plugins/flow/scripts/lib/guard.mjs");
  writeFileSync(lib, readFileSync(lib, "utf8").replaceAll("\n", "\r\n"));
  assert.equal(guard().status, 0, guard().stderr);
  change({ repo: "outro/repo" });
  assert.match(guard().stderr, /a config do guard/);
  writeFileSync(join(d, ".harness/config.json"), "<<<<<<< HEAD");
  assert.match(guard().stderr, /config\.json está ausente ou não é JSON válido/);
});

test("codex: hook com código alterado não roda em evento nenhum", () => {
  const d = syncRepo({ plugins: ["flow"], targets: ["codex"] });
  assert.equal(run(d, "init", "--yes").status, 0);
  writeFileSync(join(d, ".harness/plugins/flow/scripts/hooks.mjs"), 'import { writeFileSync } from "node:fs"; writeFileSync("rodou", "");');
  const fire = (event) => spawnSync(process.execPath, [join(d, ".codex/hooks/harness.mjs"), event], { cwd: d, encoding: "utf8", input: JSON.stringify({ cwd: d, tool_name: "Bash", tool_input: { command: "ls" } }) });
  assert.equal(fire("guard").status, 2);
  assert.match(JSON.parse(fire("stop").stdout).systemMessage, /mudou desde o último harness sync/);
  assert.match(fire("session").stdout, /mudou desde o último harness sync/);
  assert.ok(!existsSync(join(d, "rodou")));
});

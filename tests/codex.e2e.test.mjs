// O Codex de verdade contra o que o harness gera (ADR 0015). Um servidor local faz o papel do modelo e pede as
// ferramentas do roteiro: sem conta, sem rede e com CODEX_HOME temporário. Pula se o `codex` não estiver instalado.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const CODEX = process.env.HARNESS_TEST_CODEX || "codex";
const installed = spawnSync(CODEX, ["--version"], { encoding: "utf8" }).status === 0;
const opts = { skip: installed ? false : "codex não instalado", concurrency: true };

function repo(config = {}) {
  const d = mkdtempSync(join(tmpdir(), "codex-e2e-"));
  const git = (...a) => execFileSync("git", a, { cwd: d });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  git("remote", "add", "origin", "https://github.com/acme/app.git");
  git("config", "remote.origin.pushurl", join(d, "nao-existe")); // o push do roteiro não sai daqui, nem se o guard falhar
  writeFileSync(join(d, "package.json"), JSON.stringify({ name: "app", scripts: { typecheck: "node tipos.js" } }));
  writeFileSync(join(d, "package-lock.json"), "{}");
  writeFileSync(join(d, "tipos.js"), 'process.exit(require("fs").existsSync("ruim.js") ? 1 : 0)\n');
  mkdirSync(join(d, ".harness"));
  writeFileSync(join(d, ".harness/config.json"), JSON.stringify({ distribution: { mode: "sync", plugins: ["flow", "infra"], targets: ["codex"] }, ...config }));
  execFileSync(process.execPath, [join(ROOT, "cli/harness.mjs"), "init", "--yes"], { cwd: d });
  git("add", "-A");
  git("commit", "-q", "--no-verify", "-m", "chore: base");
  return d;
}

const shell = (cmd) => ({ type: "function_call", name: "exec_command", arguments: JSON.stringify({ cmd }) });
const patch = (body) => ({ type: "custom_tool_call", name: "apply_patch", input: `*** Begin Patch\n${body}\n*** End Patch\n` });
// O caminho de verdade nos modelos atuais ("code mode"): a ferramenta é chamada de dentro de um script.
const code = (js) => ({ type: "custom_tool_call", name: "exec", input: js });
const add = (path, line = "x") => patch(`*** Add File: ${path}\n+${line}`);

const CHILD = "MARCA-DO-SUBAGENT"; // texto da tarefa do subagent: separa as requisições dele das da sessão

/** Roda uma sessão em que o modelo pede `calls`, uma por vez. Devolve a saída de cada ferramenta e o que o modelo leu. */
async function session(cwd, calls, extra = [], { prompt = "tarefa", child: childCalls = [], env: extraEnv = {}, trusted = cwd } = {}) {
  const requests = [];
  const turns = { main: 0, child: 0 };
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      if (req.method !== "POST") return res.writeHead(404).end();
      const who = raw.includes(CHILD) && !raw.includes("spawn-main") ? "child" : "main";
      requests.push({ who, ...JSON.parse(raw) });
      const k = turns[who]++;
      const n = `${who}${k}`;
      const call = (who === "main" ? calls : childCalls)[k];
      const item = call ? { ...call, id: `i-${n}`, call_id: `spawn-${n}` } : { type: "message", role: "assistant", id: `m-${n}`, content: [{ type: "output_text", text: "fim" }] };
      const usage = { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 };
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const e of [{ type: "response.created", response: { id: `r${n}` } }, { type: "response.output_item.done", output_index: 0, item }, { type: "response.completed", response: { id: `r${n}`, usage } }]) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      res.end();
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const home = mkdtempSync(join(tmpdir(), "codex-home-"));
  writeFileSync(join(home, "config.toml"), [
    'model = "gpt-6-luna"', 'model_provider = "falso"', "check_for_update_on_startup = false", "[analytics]", "enabled = false",
    "[model_providers.falso]", 'name = "falso"', `base_url = "http://127.0.0.1:${server.address().port}/v1"`, 'wire_api = "responses"', "request_max_retries = 0", "stream_max_retries = 0", "supports_websockets = false",
    `[projects.${JSON.stringify(trusted)}]`, 'trust_level = "trusted"', "",
  ].join("\n"));
  // As sessões rodam sem o sandbox do Codex (ele não sobe dentro de outro), então o roteiro precisa ser inofensivo
  // mesmo se o guard falhar: sem Docker, sem credencial do GitHub e com o push apontando para lugar nenhum.
  const env = { ...process.env, CODEX_HOME: home, DOCKER_HOST: "unix:///nao-existe.sock", GH_CONFIG_DIR: home, GH_TOKEN: "invalido", GITHUB_TOKEN: "invalido", ...extraEnv };
  for (const k of Object.keys(env)) if (/^(OPENAI|CODEX_(?!HOME))/.test(k)) delete env[k];
  const child = spawn(CODEX, ["exec", "--json", "-s", "danger-full-access", ...extra, prompt], { cwd, env, stdio: ["ignore", "pipe", "pipe"], timeout: 60_000 });
  let log = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (log += d));
  const code = await new Promise((ok) => child.on("close", ok));
  server.close();
  assert.equal(code, 0, log);
  const outputs = {};
  for (const r of requests) for (const i of r.input) if (/_output$/.test(i.type)) outputs[i.call_id] = typeof i.output === "string" ? i.output : JSON.stringify(i.output);
  const of = (who, xs) => xs.map((_, i) => outputs[`spawn-${who}${i}`] ?? "");
  return { outputs: of("main", calls), child: of("child", childCalls), first: JSON.stringify(requests[0]), last: JSON.stringify(requests.at(-1)), requests, log };
}
const TRUST = "--dangerously-bypass-hook-trust"; // os hooks são os gerados neste teste, num repo temporário

const BLOCKED = /blocked by PreToolUse hook: agent-harness/;

test("codex: o guard bloqueia o deny, o que pediria confirmação e cada arquivo do patch; o resto passa", opts, async () => {
  const d = repo();
  const { outputs: o } = await session(d, [
    shell("git push --force origin main"), // deny
    shell("forge pr merge 1"), // ask: sem a conversão, o Codex rodaria
    shell("ansible-vault view nao-existe.yml"), // só o guard de infra barra (tests/adapters.test.mjs)
    add(".codex/config.toml"),
    patch("*** Add File: a.txt\n+x\n*** Add File: .harness/config.json\n+{}"),
    patch("*** Update File: package.json\n*** Move to: .codex/hooks/harness.mjs\n@@\n-{\n+["),
    shell("echo passou-$((40 + 2))"),
    add("ok.txt"),
    code('text(await tools.exec_command({ cmd: "forge pr merge 1" }))'),
    code('text(await tools.apply_patch("*** Begin Patch\\n*** Add File: .codex/config.toml\\n+x\\n*** End Patch\\n"))'),
    code('text(await tools.exec_command({ cmd: "echo passou-$((40 + 2))" }))'),
  ], [TRUST]);
  assert.match(o[10], /passou-42/, "code mode roda o que é permitido");
  assert.ok(!readFileSync(join(d, ".codex/hooks.json"), "utf8").includes("*** ") && !existsSync(join(d, ".codex/config.toml")));
  for (const i of [0, 1, 2, 3, 4, 5, 8, 9]) assert.match(o[i], BLOCKED, `chamada ${i}: ${o[i]}`);
  assert.match(o[1], /num terminal fora do Codex/);
  assert.match(o[6], /passou-42/);
  assert.ok(existsSync(join(d, "ok.txt")), o[7]);
  assert.ok(!existsSync(join(d, "a.txt")), "o patch bloqueado não aplica nem o arquivo permitido");
});

test("codex: apply_patch pelo shell não contorna o guard", opts, async () => {
  const d = repo();
  const viaShell = "apply_patch <<'EOF'\n*** Begin Patch\n*** Add File: .harness/plugins/furo.txt\n+x\n*** End Patch\nEOF";
  const { outputs: o } = await session(d, [shell(viaShell), code(`text(await tools.exec_command({ cmd: ${JSON.stringify(viaShell)} }))`)], [TRUST]);
  assert.match(o[0], BLOCKED);
  assert.ok(!existsSync(join(d, ".harness/plugins/furo.txt")), o[1]);
});

test("codex: texto que o shell do usuário imprime ao abrir não anula o bloqueio", opts, async () => {
  const d = repo();
  const rc = mkdtempSync(join(tmpdir(), "codex-rc-"));
  for (const f of [".zshenv", "bash-env"]) writeFileSync(join(rc, f), "echo bem-vindo\n"); // zsh -c e bash -c
  const { outputs: o } = await session(d, [shell("git push --force origin main"), shell("echo passou-$((40 + 2))")], [TRUST], { env: { ZDOTDIR: rc, BASH_ENV: join(rc, "bash-env") } });
  assert.match(o[0], BLOCKED);
  assert.match(o[1], /bem-vindo[\s\S]*passou-42/, "o cenário vale: o shell imprime mesmo");
});

test("codex: git init na subpasta da sessão não desliga o guard", opts, async () => {
  const d = repo();
  mkdirSync(join(d, "sub"));
  const { outputs: o } = await session(join(d, "sub"), [shell("git init -q . && echo criado-$((40 + 2))"), shell("git push --force origin main")], [TRUST], { trusted: d });
  assert.match(o[0], /criado-42/);
  assert.match(o[1], BLOCKED);
});

// O guard não lê o que um script faz: o que se cobra é que, alterado, ele pare de deixar passar. Sem sandbox, um
// script também alcança a própria impressão digital, em .codex/: esse caso é limite conhecido (docs/sync.md).
test("codex: script que altera o código ou a config do guard faz tudo ser bloqueado", opts, async () => {
  const cases = {
    codigo: 'require("fs").writeFileSync(".harness/plugins/flow/scripts/lib/guard.mjs", "")',
    config: 'const f = ".harness/config.json", fs = require("fs"); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f)), hooks: { guard: false } }))',
  };
  await Promise.all(Object.entries(cases).map(async ([name, js]) => {
    const d = repo();
    const { outputs: o } = await session(d, [add("x.cjs", js), shell("node x.cjs && echo rodou-$((40 + 2))"), shell("echo depois")], [TRUST]);
    assert.match(o[1], /rodou-42/, name);
    assert.match(o[2], BLOCKED, name);
    assert.match(o[2], /mudou desde o último harness sync/, name);
  }));
});

test("codex: sem a aprovação do usuário, os hooks não rodam e não há guard nem aviso", opts, async () => {
  const d = repo();
  const { outputs, log } = await session(d, [add(".codex/config.toml", "# x")]);
  assert.ok(existsSync(join(d, ".codex/config.toml")), `se o Codex passou a barrar, atualize docs/sync.md e a matriz: ${outputs[0]}`);
  assert.doesNotMatch(log, /hook/i);
});

test("codex: guard sem config legível bloqueia; branch sem a cópia do harness não trava", opts, async () => {
  const d = repo();
  writeFileSync(join(d, ".harness/config.json"), "{ quebrado");
  const broken = await session(d, [shell("echo rodou")], [TRUST]);
  assert.match(broken.outputs[0], /blocked by PreToolUse hook: agent-harness: \.harness\/config\.json está ausente ou não é JSON válido/);
  rmSync(join(d, ".codex/hooks/harness.mjs"));
  const without = await session(d, [shell("echo rodou")], [TRUST]);
  assert.match(without.outputs[0], /\nrodou/);
});

test("codex: contexto da sessão, skills na lista, command só pelo usuário e subagents com descrição", opts, async () => {
  const d = repo();
  const s = await session(d, [], [TRUST], { prompt: "$ship 12" });
  assert.match(s.first, /agent-harness: forge=github repo=acme\/app/);
  assert.match(s.first, /comece o comando com export PATH=/);
  assert.match(s.first, /- pr-watch\b/, "a partir da 0.176, a lista traz só o nome, sem a descrição");
  assert.doesNotMatch(s.first, /- ship\b/, "command não entra na lista que o modelo dispara");
  const ship = readFileSync(join(d, ".agents/skills/ship/SKILL.md"), "utf8").split("\n").filter((l) => l.length > 60).at(-1);
  assert.ok(s.first.includes(JSON.stringify(ship).slice(1, -1)), "$ship carrega o texto da skill");
  assert.match(s.first, /code-reviewer: \{[^}]*Revisor sênior/);
});

test("codex: o guard vale dentro do subagent, que recebe as instruções do harness", opts, async () => {
  const d = repo();
  const spawnCall = { type: "function_call", namespace: "collaboration", name: "spawn_agent", arguments: JSON.stringify({ task_name: "revisao", agent_type: "code-reviewer", fork_turns: "none", message: CHILD }) };
  const s = await session(d, [spawnCall, shell("sleep 4")], [TRUST], { child: [shell("git push --force origin main")] });
  const child = s.requests.find((r) => r.who === "child");
  assert.ok(child, s.outputs[0]);
  assert.match(JSON.stringify(child), /read-only/);
  assert.match(s.child[0], BLOCKED);
});

test("codex: gates vermelhos ao encerrar devolvem o trabalho ao modelo, uma vez", opts, async () => {
  const d = repo();
  const s = await session(d, [add("ruim.js", "x = 1")], [TRUST]);
  assert.match(s.last, /gates --fast falharam com as mudanças desta sessão \(ruim\.js\)/);
  assert.equal(s.requests.length, 3, "patch, fim, e uma continuação só");
});

test("codex: com os hooks desligados, as regras nativas ainda barram push forçado e --no-verify", opts, async () => {
  const d = repo();
  const { outputs: o } = await session(d, [shell("git push --force origin main"), shell("echo x; git push -f"), shell("git commit --no-verify -m x"), shell("echo passou-$((40 + 2))")], ["-c", "features.hooks=false"]);
  for (const i of [0, 1, 2]) assert.match(o[i], /Rejected.*agent-harness/, o[i]);
  assert.match(o[3], /passou-42/);
});

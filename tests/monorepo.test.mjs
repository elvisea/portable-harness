// Testes do plugin monorepo (workspace-check). Rodar: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { detectManager, discoverWorkspaces, expandPattern, importsOf, parsePnpmWorkspace } from "../plugins/monorepo/scripts/lib/discover.mjs";
import { checkWorkspaces, findCycles, packageOf } from "../plugins/monorepo/scripts/lib/rules.mjs";
import { parseArgs, run } from "../plugins/monorepo/scripts/workspace-check.mjs";

const CLI = join(import.meta.dirname, "..", "plugins", "monorepo", "scripts", "workspace-check.mjs");

/** Monta um repo temporário a partir de { "caminho/arquivo": conteúdo | objeto (vira JSON) }. */
const repo = (files) => {
  const d = mkdtempSync(join(tmpdir(), "monorepo-"));
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(dirname(join(d, f)), { recursive: true });
    writeFileSync(join(d, f), typeof c === "string" ? c : JSON.stringify(c));
  }
  return d;
};
const WS = 'packages:\n  - "apps/*"\n  - "packages/*"\n';
const healthy = () => ({
  "pnpm-workspace.yaml": `${WS}catalog:\n  zod: ^4.0.0\n`,
  "package.json": { name: "root", private: true },
  "packages/shared/package.json": { name: "@acme/shared", exports: { ".": "./dist/index.js" }, dependencies: { zod: "catalog:" } },
  "packages/shared/src/index.ts": 'import { z } from "zod";\nexport const a = z.string();\n',
  "apps/api/package.json": { name: "api", private: true, dependencies: { "@acme/shared": "workspace:*", zod: "catalog:" } },
  "apps/api/src/main.ts": 'import { a } from "@acme/shared";\nimport x from "./local";\n',
  "apps/web/package.json": { name: "web", private: true, dependencies: { "@acme/shared": "workspace:^" } },
  "apps/web/app/page.tsx": 'import type { A } from "@acme/shared/types";\n',
});
const rules = (d, opts) => checkWorkspaces(d, discoverWorkspaces(d), opts).map((f) => `${f.level}:${f.rule}`);

test("pnpm-workspace.yaml: packages em lista e em linha, catálogo padrão e nomeados, comentários", () => {
  const y = parsePnpmWorkspace(
    `# monorepo\npackages:\n  - "apps/*"\n  - packages/* # libs\n  - '!packages/legacy'\ncatalog:\n  zod: ^4.0.0\n  "@types/node": ^22\ncatalogs:\n  react19:\n    react: ^19.0.0\n    react-dom: ^19.0.0\n  legacy:\n    react: ^18.0.0\nonlyBuiltDependencies:\n  - esbuild\n`,
  );
  assert.deepEqual(y.packages, ["apps/*", "packages/*", "!packages/legacy"]);
  assert.deepEqual(y.catalogs.default, { zod: "^4.0.0", "@types/node": "^22" });
  assert.deepEqual(y.catalogs.react19, { react: "^19.0.0", "react-dom": "^19.0.0" });
  assert.deepEqual(y.catalogs.legacy, { react: "^18.0.0" });
  assert.deepEqual(parsePnpmWorkspace('packages: ["apps/*", \'libs/*\']\n').packages, ["apps/*", "libs/*"]);
});

test("descoberta: glob, ** e exclusão; app pelo prefixo; workspaces do package.json (npm/yarn/bun)", () => {
  const d = repo({
    "pnpm-workspace.yaml": 'packages:\n  - "apps/*"\n  - "packages/**"\n  - "!packages/old"\n',
    "apps/web/package.json": { name: "web" },
    "apps/notes/README.md": "sem package.json: não é workspace",
    "packages/ui/package.json": { name: "ui" },
    "packages/tools/cli/package.json": { name: "cli" },
    "packages/old/package.json": { name: "old" },
    "packages/ui/node_modules/dep/package.json": { name: "dep" },
  });
  const ws = discoverWorkspaces(d).workspaces;
  assert.deepEqual(ws.map((w) => w.dir), ["apps/web", "packages/tools/cli", "packages/ui"]);
  assert.deepEqual(ws.filter((w) => w.isApp).map((w) => w.name), ["web"]);
  assert.deepEqual(expandPattern(d, "./apps/*/"), ["apps/web"]);

  const npm = repo({ "package.json": { name: "r", workspaces: { packages: ["libs/*"], catalog: { zod: "^4" } } }, "libs/a/package.json": { name: "a" } });
  const found = discoverWorkspaces(npm);
  assert.equal(found.source, "package.json");
  assert.deepEqual(found.catalogs.default, { zod: "^4" });
  assert.deepEqual(found.workspaces.map((w) => w.name), ["a"]);
});

test("monorepo saudável: nenhum achado (workspace:^, subpath e import type contam como declarados)", () => {
  assert.deepEqual(rules(repo(healthy())), []);
});

test("dependência interna sem workspace:, app como dependência e app sem private", () => {
  const files = healthy();
  files["apps/api/package.json"] = { name: "api", dependencies: { "@acme/shared": "^1.0.0", web: "workspace:*", zod: "catalog:" } };
  const found = rules(repo(files), { scanImports: false });
  assert.ok(found.includes("error:internal-protocol"));
  assert.ok(found.includes("error:app-as-dependency"));
  assert.ok(found.includes("warn:app-not-private"));
});

test("catálogo inexistente, deriva de versão e pacote sem entrada", () => {
  const files = healthy();
  files["packages/ui/package.json"] = { name: "ui", dependencies: { react: "^19.0.0", zod: "catalog:legacy" } };
  files["apps/web/package.json"] = { name: "web", private: true, dependencies: { "@acme/shared": "workspace:*", react: "^18.3.0" } };
  const found = rules(repo(files), { scanImports: false });
  assert.ok(found.includes("error:catalog-missing"));
  assert.ok(found.includes("warn:version-drift"));
  assert.ok(found.includes("warn:no-entry"));
});

test("ciclos: detecta uma vez, a partir do menor nome; peerDependencies não formam aresta", () => {
  assert.deepEqual(findCycles(new Map([["a", new Set(["b"])], ["b", new Set(["c"])], ["c", new Set(["a"])], ["d", new Set(["a"])]])), [["a", "b", "c"]]);
  assert.deepEqual(findCycles(new Map([["s", new Set(["s"])], ["t", new Set()]])), [["s"]]);
  const d = repo({
    "pnpm-workspace.yaml": WS,
    "packages/a/package.json": { name: "a", main: "i.js", dependencies: { b: "workspace:*" } },
    "packages/b/package.json": { name: "b", main: "i.js", dependencies: { a: "workspace:*" } },
    "packages/c/package.json": { name: "c", main: "i.js", peerDependencies: { a: "^1" } },
  });
  assert.deepEqual(rules(d, { scanImports: false }), ["error:cycle"]);
});

test("imports: workspace usado sem declarar e import relativo que sai do workspace", () => {
  const files = healthy();
  files["apps/web/app/page.tsx"] = 'import { a } from "@acme/shared";\nimport { x } from "../../api/src/main";\n';
  files["apps/web/package.json"] = { name: "web", private: true };
  const found = rules(repo(files));
  assert.deepEqual(found.sort(), ["error:cross-workspace-relative", "error:undeclared-import"]);
});

test("importsOf e packageOf", () => {
  const src = 'import a from "x";\nimport "side";\nexport { b } from "@s/p/sub";\nconst c = await import("dyn");\nconst d = require("cjs");\nimport type { T } from "t";\n';
  assert.deepEqual(importsOf(src), ["x", "side", "@s/p/sub", "dyn", "cjs", "t"]);
  assert.equal(packageOf("@s/p/sub"), "@s/p");
  assert.equal(packageOf("lodash/fp"), "lodash");
  assert.equal(packageOf("./x"), null);
  assert.equal(packageOf("node:fs"), null);
});

test("CLI: código de saída, --strict, --json, --apps e repo sem workspaces", () => {
  const ok = repo(healthy());
  assert.equal(spawnSync(process.execPath, [CLI, "--root", ok]).status, 0);

  const files = healthy();
  files["apps/web/package.json"] = { name: "web", dependencies: { "@acme/shared": "workspace:*" } }; // sem private: aviso
  const warn = repo(files);
  assert.equal(spawnSync(process.execPath, [CLI, "--root", warn]).status, 0);
  assert.equal(spawnSync(process.execPath, [CLI, "--root", warn, "--strict"]).status, 1);

  const out = [];
  run(parseArgs(["--root", ok, "--json", "--apps", "apps"]), (l) => out.push(l));
  const json = JSON.parse(out.join("\n"));
  assert.deepEqual(json.workspaces.find((w) => w.name === "api"), { dir: "apps/api", name: "api", app: true, internal: ["@acme/shared"] });

  const none = repo({ "package.json": { name: "solo" } });
  assert.equal(spawnSync(process.execPath, [CLI, "--root", none]).status, 1);
  assert.equal(spawnSync(process.execPath, [CLI, "--bogus"]).status, 2);
});

test("deploy.sh: grava a tag, volta para a anterior quando não fica saudável", () => {
  const script = join(import.meta.dirname, "..", "plugins", "monorepo", "templates", "deploy", "deploy.sh");
  const d = repo({ ".env": "WEB_DOMAIN=exemplo.test\nAPI_TAG=v1\n" });
  const bin = mkdtempSync(join(tmpdir(), "fake-docker-"));
  // docker falso: registra as chamadas; o `up` falha quando a tag atual do .env é a de FAIL_TAG.
  writeFileSync(
    join(bin, "docker"),
    `#!/bin/sh\necho "$*" >> calls.log\ncase "$*" in *" up "*) grep -q "^API_TAG=$FAIL_TAG$" .env && exit 1;; esac\nexit 0\n`,
    { mode: 0o755 },
  );
  const sh = (tag, fail = "none") =>
    spawnSync("sh", [script, "api", tag], { cwd: d, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAIL_TAG: fail }, encoding: "utf8" });
  const env = () => readFileSync(join(d, ".env"), "utf8");

  const ok = sh("v2");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(env(), /^API_TAG=v2$/m);
  assert.match(env(), /^WEB_DOMAIN=exemplo\.test$/m);

  const bad = sh("v3", "v3");
  assert.equal(bad.status, 1);
  assert.match(env(), /^API_TAG=v2$/m, "voltou para a anterior");
  assert.match(bad.stderr, /voltando api para v2/);
  assert.equal(env().match(/API_TAG=/g).length, 1, "uma linha só por serviço");
  assert.match(readFileSync(join(d, "calls.log"), "utf8"), /compose up -d --wait --wait-timeout 120 api/);
});

// --- Casos da revisão de código ---

test("YAML: lista sem recuo, mapas em linha e catálogo nomeado em linha", () => {
  const y = parsePnpmWorkspace("packages:\n- apps/*\n- 'packages/*'\ncatalog: {zod: ^4.0.0, \"@types/node\": ^22}\ncatalogs:\n  default:\n    a: ^1\n  r18: {react: ^18.3.0}\n");
  assert.deepEqual(y.packages, ["apps/*", "packages/*"]);
  assert.deepEqual(y.catalogs.default, { zod: "^4.0.0", "@types/node": "^22", a: "^1" });
  assert.deepEqual(y.catalogs.r18, { react: "^18.3.0" });
});

test("CLI: pnpm-workspace.yaml sem nenhum workspace falha em vez de dar ok", () => {
  const d = repo({ "pnpm-workspace.yaml": "packages:\n  - libs/*\n", "package.json": { name: "r" } });
  const r = spawnSync(process.execPath, [CLI, "--root", d], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /não lista nenhum workspace/);
});

test("protocolo: npm e yarn 1 não exigem workspace:; pnpm, bun e yarn 2 exigem", () => {
  const npm = repo({
    "package.json": { name: "r", workspaces: ["packages/*"] },
    "package-lock.json": "{}",
    "packages/a/package.json": { name: "a", main: "i.js" },
    "packages/b/package.json": { name: "b", main: "i.js", dependencies: { a: "*" } },
  });
  assert.deepEqual(rules(npm, { scanImports: false }), []);
  assert.equal(detectManager(npm).workspaceProtocol, false);
  const yarn1 = repo({ "package.json": { name: "r" }, "yarn.lock": "" });
  assert.equal(detectManager(yarn1).workspaceProtocol, false);
  const berry = repo({ "package.json": { name: "r", packageManager: "yarn@4.5.0" } });
  assert.equal(detectManager(berry).workspaceProtocol, true);
  const bun = repo({ "package.json": { name: "r" }, "bun.lock": "" });
  assert.equal(detectManager(bun).workspaceProtocol, true);
});

test("ciclos: linear mesmo com muitos caminhos (grafo em camadas)", () => {
  const graph = new Map();
  for (let i = 0; i < 400; i++) graph.set(`p${String(i).padStart(3, "0")}`, new Set([1, 2].map((k) => `p${String(i + k).padStart(3, "0")}`).filter((n) => i + 2 < 400)));
  const t = Date.now();
  assert.deepEqual(findCycles(graph), []);
  assert.ok(Date.now() - t < 1000, "sem explosão combinatória");
});

test("nome duplicado fica fora do grafo e não esconde o ciclo dos outros", () => {
  const d = repo({
    "pnpm-workspace.yaml": WS,
    "packages/a/package.json": { name: "a", main: "i.js", dependencies: { b: "workspace:*" } },
    "packages/b/package.json": { name: "b", main: "i.js", dependencies: { a: "workspace:*" } },
    "packages/c/package.json": { name: "b", main: "i.js" },
  });
  assert.deepEqual(rules(d, { scanImports: false }).sort(), ["error:cycle", "error:duplicate-name"]);
});

test("imports: comentários e JSDoc não contam; symlink quebrado é ignorado", () => {
  assert.deepEqual(importsOf('// import { a } from "@x/a"\n/**\n * @example import { b } from "@x/b"\n */\nconst s = "import c from \'d\'";\nimport e from "e";\n'), ["e"]);
  const files = healthy();
  files["apps/web/app/doc.ts"] = '/** @example import { a } from "@acme/shared" */\n// import x from "api"\nexport {};\n';
  files["apps/web/package.json"] = { name: "web", private: true };
  files["apps/web/app/page.tsx"] = "export {};\n";
  const d = repo(files);
  symlinkSync("/nao/existe.ts", join(d, "apps/web/app/gone.ts"));
  assert.deepEqual(rules(d), []);
});

test("imports: package.json que não é workspace não esconde código; workspace aninhado é de outro dono", () => {
  const d = repo({
    "pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n  - "packages/b/plugins/*"\n',
    "packages/a/package.json": { name: "a", main: "i.js" },
    "packages/b/package.json": { name: "b", main: "i.js" },
    "packages/b/src/esm/package.json": { type: "module" },
    "packages/b/src/esm/i.ts": 'import x from "a";\n',
    "packages/b/plugins/p/package.json": { name: "p", main: "i.js" },
    "packages/b/src/i.ts": 'import y from "../plugins/p/index";\nimport * as root from "..";\n',
  });
  assert.deepEqual(rules(d).sort(), ["error:cross-workspace-relative", "error:undeclared-import"]);
});

test("--apps aceita ./apps e barra no fim", () => {
  const files = healthy();
  files["packages/shared/package.json"] = { name: "@acme/shared", exports: { ".": "./dist/index.js" }, dependencies: { zod: "catalog:", web: "workspace:*" } };
  const d = repo(files);
  for (const apps of ["./apps", "apps/", "apps"]) {
    const found = checkWorkspaces(d, discoverWorkspaces(d, { appPrefixes: [apps] }), { scanImports: false });
    assert.ok(found.some((f) => f.rule === "app-as-dependency"), apps);
  }
});

const deployScript = join(import.meta.dirname, "..", "plugins", "monorepo", "templates", "deploy", "deploy.sh");
/** docker falso: registra as chamadas; `up` falha com a tag em FAIL_TAG; com FAIL_PULL=1, o `pull` de qualquer outra tag falha. */
const fakeDocker = () => {
  const bin = mkdtempSync(join(tmpdir(), "fake-docker-"));
  writeFileSync(
    join(bin, "docker"),
    [
      "#!/bin/sh",
      'echo "$*" >> calls.log',
      'case "$*" in',
      '  *" pull "*) [ "${FAIL_PULL:-0}" = 1 ] && ! grep -q "^API_TAG=$FAIL_TAG$" .env && exit 1; exit 0;;',
      '  *" up "*) grep -q "^API_TAG=$FAIL_TAG$" .env && exit 1; sleep "${UP_SLEEP:-0}"; exit 0;;',
      "esac",
      "exit 0",
    ].join("\n"),
    { mode: 0o755 },
  );
  return bin;
};
const runDeploy = (cwd, bin, svc, tag, env = {}) =>
  spawnSync("sh", [deployScript, svc, tag], { cwd, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAIL_TAG: "none", ...env }, encoding: "utf8" });

test("deploy.sh: rollback não depende do pull da tag anterior; primeiro deploy com falha não deixa a tag", () => {
  const bin = fakeDocker();
  const d = repo({ ".env": "API_TAG=v1\n" });
  // tag nova sobe mas não fica saudável; no rollback, o pull falharia (registry fora): não pode ser chamado
  const r = runDeploy(d, bin, "api", "v2", { FAIL_TAG: "v2", FAIL_PULL: "1" });
  assert.equal(r.status, 1);
  assert.match(readFileSync(join(d, ".env"), "utf8"), /^API_TAG=v1$/m);
  const calls = readFileSync(join(d, "calls.log"), "utf8").trim().split("\n");
  assert.equal(calls.filter((c) => c.includes(" up ")).length, 2, "subiu a anterior");

  const first = repo({ ".env": "WEB_DOMAIN=x\n" });
  assert.equal(runDeploy(first, bin, "api", "v1", { FAIL_TAG: "v1" }).status, 1);
  assert.equal(readFileSync(join(first, ".env"), "utf8"), "WEB_DOMAIN=x\n");
});

test("deploy.sh: deploys simultâneos não perdem a tag um do outro", async () => {
  const bin = fakeDocker();
  const d = repo({ ".env": "API_TAG=a1\nWEB_TAG=w1\n" });
  const { spawn } = await import("node:child_process");
  const go = (svc, tag) =>
    new Promise((resolve) => {
      const p = spawn("sh", [deployScript, svc, tag], { cwd: d, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAIL_TAG: "none", UP_SLEEP: "1" } });
      p.on("exit", resolve);
    });
  const codes = await Promise.all([go("api", "a2"), go("web", "w2")]);
  assert.deepEqual(codes, [0, 0]);
  const env = readFileSync(join(d, ".env"), "utf8");
  assert.match(env, /^API_TAG=a2$/m);
  assert.match(env, /^WEB_TAG=w2$/m);
});

test("biome: dup:check e dup:baseline com as mesmas opções e só o código (--format)", () => {
  const md = readFileSync(join(import.meta.dirname, "../plugins/monorepo/skills/biome/references/config.md"), "utf8");
  const script = (name) => md.match(new RegExp(`"${name}": "(jscpd [^\\n]*)",?\\n`))?.[1];
  const check = script("dup:check");
  const base = script("dup:baseline");
  assert.ok(check && base, "as duas linhas existem");
  assert.match(check, /^jscpd \. /, "o caminho vem antes das flags");
  assert.match(check, / --format typescript,tsx /);
  // e2e do Nest (`.e2e-spec.ts`) não casam com `**/*.spec.*` (#198).
  assert.match(check, /\*\*\/\*\.e2e-spec\.\*/);
  assert.equal(check.replace(" --fail-on-new-clones", ""), base.replace(" --update-baseline", ""));
});

test("deploy.sh: depois de deploy saudável, o host guarda só a tag atual e a anterior do serviço (#112)", () => {
  const bin = mkdtempSync(join(tmpdir(), "fake-docker-"));
  // docker falso em Node. images.txt: uma imagem por linha, "<id> <repo>:<tag>". O nome passa por `norm`, como no
  // Docker (docker.io/ some). `compose config --images` monta a imagem de IMAGE_TPL com a tag do .env.
  writeFileSync(
    join(bin, "docker"),
    `#!${process.execPath}
const fs = require("node:fs");
const a = process.argv.slice(2);
fs.appendFileSync("calls.log", a.join(" ") + "\\n");
const norm = (r) => r.replace(/^(docker\\.io|index\\.docker\\.io)\\//, "");
const list = () => (fs.existsSync("images.txt") ? fs.readFileSync("images.txt", "utf8").split("\\n").filter(Boolean).map((l) => l.split(" ")) : []);
const tagOf = () => (fs.readFileSync(".env", "utf8").match(/^API_TAG=(.*)$/m) || [])[1] || "";
const cmd = a.join(" ");
if (cmd === "compose config --images api") { console.log(process.env.IMAGE_TPL.replace("{tag}", tagOf())); process.exit(0); }
if (a[0] === "image" && a[1] === "inspect") { const hit = list().find(([, r]) => r === norm(a.at(-1))); if (!hit) process.exit(1); console.log(hit[0]); process.exit(0); }
if (a[0] === "images") { const repo = norm(a[1]); for (const [, r] of list()) if (r.slice(0, r.lastIndexOf(":")) === repo) console.log(r); process.exit(0); }
if (a[0] === "rmi") { fs.writeFileSync("images.txt", list().filter(([, r]) => r !== norm(a[1])).map((x) => x.join(" ")).join("\\n") + "\\n"); process.exit(0); }
if (a.includes("up") && tagOf() === process.env.FAIL_TAG) process.exit(1);
process.exit(0);
`,
    { mode: 0o755 },
  );
  const setup = (lines) => {
    const d = repo({ ".env": "API_TAG=v1\n" });
    writeFileSync(join(d, "images.txt"), `${lines.join("\n")}\n`);
    return d;
  };
  const refs = (d) => readFileSync(join(d, "images.txt"), "utf8").split("\n").filter(Boolean).map((l) => l.split(" ")[1]).sort();
  const rmis = (d) => (existsSync(join(d, "calls.log")) ? readFileSync(join(d, "calls.log"), "utf8").split("\n").filter((c) => c.startsWith("rmi ")) : []);
  const pulled = (d, ref, id) => writeFileSync(join(d, "images.txt"), `${readFileSync(join(d, "images.txt"), "utf8")}${id} ${ref}\n`);
  const deploy = (d, tag, tpl, env = {}) => runDeploy(d, bin, "api", tag, { IMAGE_TPL: tpl, ...env });

  // Três deploys seguidos: no máximo duas tags do serviço; outro repositório e a sem tag ficam.
  const GH = "ghcr.io/acme/api:{tag}";
  let d = setup(["sha:1 ghcr.io/acme/api:v1", "sha:0 ghcr.io/acme/api:<none>", "sha:w1 ghcr.io/acme/web:v1", "sha:w0 ghcr.io/acme/web:v0"]);
  for (const [i, t] of ["v2", "v3", "v4"].entries()) {
    pulled(d, `ghcr.io/acme/api:${t}`, `sha:${i + 2}`);
    const r = deploy(d, t, GH);
    assert.equal(r.status, 0, r.stderr);
  }
  assert.deepEqual(refs(d), ["ghcr.io/acme/api:<none>", "ghcr.io/acme/api:v3", "ghcr.io/acme/api:v4", "ghcr.io/acme/web:v0", "ghcr.io/acme/web:v1"]);
  assert.deepEqual(rmis(d), ["rmi ghcr.io/acme/api:v1", "rmi ghcr.io/acme/api:v2"]);
  // Deploy que falhou não apaga nada, e o rollback para a anterior acha a imagem sem pull.
  pulled(d, "ghcr.io/acme/api:v5", "sha:5");
  const bad = deploy(d, "v5", GH, { FAIL_TAG: "v5" });
  assert.equal(bad.status, 1);
  assert.equal(rmis(d).length, 2);
  assert.ok(refs(d).includes("ghcr.io/acme/api:v4"), "a anterior segue no host para o rollback");

  // Registry com porta e Docker Hub com prefixo docker.io/: a anterior fica (decisão pelo ID, não pelo nome).
  for (const [tpl, base] of [["registry.local:5000/acme/api:{tag}", "registry.local:5000/acme/api"], ["docker.io/acme/api:{tag}", "acme/api"]]) {
    d = setup([`sha:1 ${base}:v1`, `sha:0 ${base}:v0`]);
    pulled(d, `${base}:v2`, "sha:2");
    assert.equal(deploy(d, "v2", tpl).status, 0, tpl);
    assert.deepEqual(refs(d), [`${base}:v1`, `${base}:v2`], tpl);
  }
  // Primeiro deploy (sem anterior): só a atual fica.
  d = repo({ ".env": "" });
  writeFileSync(join(d, "images.txt"), "sha:9 ghcr.io/acme/api:old\nsha:1 ghcr.io/acme/api:v1\n");
  assert.equal(deploy(d, "v1", GH).status, 0);
  assert.deepEqual(refs(d), ["ghcr.io/acme/api:v1"]);
  // Imagem sem tag explícita, por digest, ou não achada no host: não apaga nada.
  for (const tpl of ["acme/api", "registry.local:5000/acme/api", "ghcr.io/acme/api@sha256:abc"]) {
    d = setup(["sha:1 ghcr.io/acme/api:v1", "sha:1b acme/api:latest", "sha:1c registry.local:5000/acme/api:latest"]);
    assert.equal(deploy(d, "v2", tpl).status, 0, tpl);
    assert.deepEqual(rmis(d), [], tpl);
  }
  d = setup(["sha:1 ghcr.io/acme/api:v1"]);
  assert.equal(deploy(d, "v2", GH).status, 0); // a v2 não está no host: inspect falha, nada sai
  assert.deepEqual(rmis(d), []);
});

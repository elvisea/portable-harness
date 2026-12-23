// Testes do CLI harness num repositório git descartável.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ACTIONS, keepNewerPins } from "../cli/lib/actions.mjs";
import { autoDeleteReport, branchReport, decideIntegration, protectionReport } from "../cli/lib/branches.mjs";
import { formatJson, jsonStyle, stripJsonc } from "../cli/lib/json.mjs";
import { renderCi, translate } from "../cli/lib/ci.mjs";
import { renderRelease, renderReleaserc, resolveRelease } from "../cli/lib/release.mjs";
import { dispatchableWorkflows, githubPackageScopes, harnessRepo, renderAgent, resolveAgent } from "../cli/lib/agent.mjs";
import { formatErrors, validate } from "../cli/lib/schema.mjs";
import { distributionFor, syncBlock } from "../cli/lib/distribute.mjs";
import { opencodeAgent } from "../cli/lib/adapters/opencode.mjs";
import { notInstalledHere } from "../cli/lib/plugins.mjs";
import { ruleBody, rulesChecks, staleRules } from "../cli/lib/rules.mjs";

const HARNESS = resolve(import.meta.dirname, "../cli/harness.mjs");

function repo() {
  const d = mkdtempSync(join(tmpdir(), "harness-cli-"));
  const git = (...a) => execFileSync("git", a, { cwd: d });
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", "https://github.com/acme/app.git");
  writeFileSync(join(d, "package.json"), JSON.stringify({ name: "app", scripts: { typecheck: "tsc", test: "vitest run" } }));
  writeFileSync(join(d, "pnpm-lock.yaml"), "");
  writeFileSync(join(d, "AGENTS.md"), "# App\n\nRegras do projeto.\n");
  writeFileSync(join(d, ".claude-settings-placeholder"), "");
  return d;
}
const harness = (cwd, ...args) => spawnSync(process.execPath, [HARNESS, ...args], { cwd, encoding: "utf8" });

test("init: plano sem --yes não escreve nada", () => {
  const d = repo();
  const r = harness(d, "init");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /plano apenas/);
  assert.equal(existsSync(join(d, ".harness/config.json")), false);
});

test("init --yes: cria arquivos, preserva o AGENTS.md e é idempotente", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  const agents = readFileSync(join(d, "AGENTS.md"), "utf8");
  assert.match(agents, /^# App\n\nRegras do projeto\./);
  assert.match(agents, /BEGIN:agent-harness/);
  assert.match(agents, /GitHub \(gh\)/);
  assert.match(agents, /\*\*pnpm\*\*/);
  assert.equal(readFileSync(join(d, "CLAUDE.md"), "utf8").split("\n")[0], "@AGENTS.md");
  const s = JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8"));
  assert.equal(s.extraKnownMarketplaces["agent-harness"].source.repo, "elvisea/agent-harness");
  assert.equal(s.enabledPlugins["flow@agent-harness"], true);
  assert.equal(s.worktree.baseRef, "head");
  assert.ok(s.permissions.deny.includes("Bash(git push --force:*)"));
  assert.match(readFileSync(join(d, ".gitignore"), "utf8"), /\.claude\/worktrees\//);
  // segunda execução: nada muda; bloco não duplica
  const again = harness(d, "init", "--yes");
  assert.match(again.stdout, /nada a mudar/);
  assert.equal(readFileSync(join(d, "AGENTS.md"), "utf8").match(/BEGIN:agent-harness/g).length, 1);
});

test("init/sync: instalam os git hooks (só com --yes) e ignoram .harness/state/", () => {
  const d = repo();
  assert.match(harness(d, "init").stdout, /hook criar\s+pre-push/);
  assert.equal(existsSync(join(d, ".git/hooks/pre-push")), false, "sem --yes não instala");
  assert.equal(harness(d, "init", "--yes").status, 0);
  for (const h of ["pre-push", "commit-msg"]) assert.match(readFileSync(join(d, ".git/hooks", h), "utf8"), /agent-harness: hook gerado/);
  assert.match(readFileSync(join(d, ".gitignore"), "utf8"), /^\.harness\/state\/$/m);
  rmSync(join(d, ".git/hooks/commit-msg"));
  const sync = harness(d, "sync", "--yes");
  assert.match(sync.stdout, /hook criar\s+commit-msg/);
  assert.doesNotMatch(sync.stdout, /pre-push/);
});

test("sync: projeto antigo ganha o .harness/.findings.jsonl no .gitignore, sem duplicar (#145)", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  assert.match(readFileSync(join(d, ".gitignore"), "utf8"), /^\.harness\/\.findings\.jsonl$/m);
  // Projeto de antes da regra: só as linhas antigas.
  writeFileSync(join(d, ".gitignore"), "node_modules/\n.claude/worktrees/\n.claude/settings.local.json\n");
  assert.equal(harness(d, "sync", "--yes").status, 0);
  assert.equal(harness(d, "sync", "--yes").status, 0);
  const gi = readFileSync(join(d, ".gitignore"), "utf8");
  assert.equal(gi.match(/\.harness\/\.findings\.jsonl/g).length, 1);
  assert.equal(gi.match(/\.claude\/worktrees\//g).length, 1);
});

test("init: CLAUDE.md symlink para o AGENTS.md fica intacto e o bloco não se perde", () => {
  const d = repo();
  symlinkSync("AGENTS.md", join(d, "CLAUDE.md"));
  assert.equal(harness(d, "init", "--yes").status, 0);
  const agents = readFileSync(join(d, "AGENTS.md"), "utf8");
  assert.doesNotMatch(agents, /^@AGENTS\.md/m);
  assert.match(agents, /BEGIN:agent-harness/);
  assert.match(harness(d, "init", "--yes").stdout, /nada a mudar/);
  assert.match(harness(d, "doctor").stdout, /✓ CLAUDE\.md importa @AGENTS\.md/);
});

test("init: CLAUDE.md symlink para um AGENTS.md ainda inexistente", () => {
  const d = repo();
  execFileSync("rm", [join(d, "AGENTS.md")]);
  symlinkSync("AGENTS.md", join(d, "CLAUDE.md"));
  assert.equal(harness(d, "init", "--yes").status, 0);
  const agents = readFileSync(join(d, "AGENTS.md"), "utf8");
  assert.doesNotMatch(agents, /^@AGENTS\.md/m);
  assert.match(agents, /BEGIN:agent-harness/);
});

test("init: AGENTS.md symlink para o CLAUDE.md (link invertido)", () => {
  const d = repo();
  execFileSync("mv", [join(d, "AGENTS.md"), join(d, "CLAUDE.md")]);
  symlinkSync("CLAUDE.md", join(d, "AGENTS.md"));
  assert.equal(harness(d, "init", "--yes").status, 0);
  const claude = readFileSync(join(d, "CLAUDE.md"), "utf8");
  assert.doesNotMatch(claude, /^@AGENTS\.md/m);
  assert.match(claude, /BEGIN:agent-harness/);
});

test("init: preserva settings existentes e perfil infra troca os plugins", () => {
  const d = repo();
  execFileSync("mkdir", ["-p", join(d, ".claude")]);
  writeFileSync(join(d, ".claude/settings.json"), JSON.stringify({ permissions: { allow: ["Bash(make:*)"] }, enabledPlugins: { "x@y": true } }));
  assert.equal(harness(d, "init", "--profile", "infra", "--yes").status, 0);
  const s = JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8"));
  assert.ok(s.permissions.allow.includes("Bash(make:*)"));
  assert.equal(s.enabledPlugins["x@y"], true);
  assert.equal(s.enabledPlugins["infra@agent-harness"], true);
  assert.equal(s.enabledPlugins["qa@agent-harness"], undefined);
  const cfg = JSON.parse(readFileSync(join(d, ".harness/config.json"), "utf8"));
  assert.equal(cfg.hooks?.stopGates, undefined, "perfil infra mantém o Stop com os gates de infra");
  assert.equal(cfg.profile, "infra");
});

test("ci: workflow por gerenciador", () => {
  const gates = [{ name: "typecheck", cmd: ["pnpm", "run", "typecheck"] }];
  const gh = renderCi({ pm: { name: "pnpm" }, gates, branches: { integration: "develop", production: "main" } });
  assert.match(gh, /pnpm\/action-setup@[0-9a-f]{40} # v\d/);
  assert.match(gh, /pnpm install --frozen-lockfile/);
  assert.match(gh, /branches: \[develop, main\]/);
  assert.match(gh, /group: ci-\$\{\{ github\.ref \}\}/);
  const bun = renderCi({ pm: { name: "bun" }, gates, branches: { integration: null, production: "main" } });
  assert.match(bun, /oven-sh\/setup-bun@[0-9a-f]{40} # v\d/);
  assert.match(bun, /group: ci-\$\{\{ github\.ref \}\}/);
  assert.match(bun, /branches: \[main\]/);
  // audit do yarn: a linha de shell do yarn 1 vai crua para o run: (sem "sh -c"); o berry cobre transitivas.
  const br = { integration: null, production: "main" };
  for (const ci of [undefined, {}]) {
    const y1 = renderCi({ pm: { name: "yarn", version: "1.22.22" }, gates, branches: br, ci });
    assert.match(y1, /run: yarn audit --level high --groups dependencies \|\| \[ \$\(\( \$\? & 24 \)\) -eq 0 \]\n/);
    assert.doesNotMatch(y1, /sh -c/);
  }
  assert.match(renderCi({ pm: { name: "yarn", version: "4.1.0" }, gates, branches: br }), /run: yarn npm audit --all --recursive --severity high --environment production\n/);
});

test("ci: runner self-hosted opcional via vars.CI_RUNNER", () => {
  const gates = [{ name: "test", cmd: ["npm", "test"] }];
  const npm = renderCi({ pm: { name: "npm" }, gates, branches: { integration: null, production: "main" } });
  assert.match(npm, /runs-on: \$\{\{ vars\.CI_RUNNER \|\| 'ubuntu-latest' \}\}/);
  assert.match(npm, /cache: \$\{\{ vars\.CI_RUNNER == '' && 'npm' \|\| '' \}\}/);
  assert.match(npm, /package-manager-cache: \$\{\{ vars\.CI_RUNNER == '' \}\}/);
  assert.doesNotMatch(npm, /runs-on: ubuntu-latest/);
  const bun = renderCi({ pm: { name: "bun" }, gates, branches: { integration: null, production: "main" } });
  assert.match(bun, /runs-on: \$\{\{ vars\.CI_RUNNER \|\| 'ubuntu-latest' \}\}/);
});

const CI_SERVICES = {
  services: {
    postgres: {
      image: "postgres:18",
      env: { POSTGRES_USER: "app", POSTGRES_DB: "app_test", TZ: "America/Sao_Paulo", PGTZ: "America/Sao_Paulo" },
      ports: ["5432:5432"],
      health: "pg_isready -U app -d app_test",
    },
    mailpit: { image: "axllent/mailpit:v1.21", ports: ["1025:1025", "8025:8025"] },
  },
  env: { DATABASE_URL: "postgresql://app:app@localhost:5432/app_test" },
  qualityEnv: { API_URL: "http://localhost:3333", NEXT_TELEMETRY_DISABLED: 1, SENTRY_TOKEN: "${{ secrets.SENTRY_TOKEN }}" },
  preSteps: ["pm exec prisma validate"],
  test: ["pm run test", "cp .env.test.example .env.test && pm run test:e2e"],
};
const CI_GATES = [
  { name: "lint", cmd: ["pnpm", "run", "lint"] },
  { name: "test", cmd: ["pnpm", "run", "test"] },
  { name: "build", cmd: ["pnpm", "run", "build"] },
];
/** Bloco de um job (do `  <id>:` até o próximo job). */
const jobBlock = (yml, id) => yml.split(/\n(?= {2}\w[\w-]*:\n)/).find((b) => b.startsWith(`  ${id}:\n`)) ?? "";

test("ci: sem a chave ci, job Gates de hoje; push só na integração e workflow_dispatch", () => {
  const yml = renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: { integration: "develop", production: "main" } });
  assert.match(yml, /^ {2}gates:\n {4}name: Gates$/m);
  assert.doesNotMatch(yml, /^ {2}(security|quality|test):$/m);
  assert.match(yml, /pull_request:\n {4}branches: \[develop, main\]/);
  assert.match(yml, /push:\n {4}branches: \[develop\]/);
  assert.match(yml, /^ {2}workflow_dispatch:$/m);
  assert.match(yml, /permissions:\n {2}contents: read/);
  assert.match(yml, /persist-credentials: false/);
  assert.match(yml, /name: Test\n {8}run: pnpm run test/);
  const single = renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: { integration: null, production: "main" } });
  assert.match(single, /push:\n {4}branches: \[main\]/);
});

test("ci: com ci.services, um job gates na ordem security → quality → test, no runner de CI_RUNNER", () => {
  const yml = renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: { integration: "develop", production: "main" }, nodeVersionFile: ".nvmrc", ci: CI_SERVICES });
  // Um job só: estágios encadeados por needs voltavam para a fila e repetiam o install (ADR 0007)
  assert.doesNotMatch(yml, /^ {2}(security|quality|test):$/m);
  assert.doesNotMatch(yml, /needs:/);
  const gates = jobBlock(yml, "gates");
  assert.match(gates, /name: Gates\n/);
  assert.match(gates, /runs-on: \$\{\{ vars\.CI_RUNNER \|\| 'ubuntu-latest' \}\}/);
  assert.match(gates, /cache: \$\{\{ vars\.CI_RUNNER == '' && 'pnpm' \|\| '' \}\}/);
  assert.doesNotMatch(yml, /runs-on: ubuntu-latest/);
  assert.match(gates, /node-version-file: \.nvmrc/);
  assert.equal(gates.match(/run: pnpm install/g).length, 1);
  // ordem: install → audit → preSteps → gates → testes
  const at = (re) => gates.search(re);
  const order = [/run: pnpm install/, /run: pnpm audit --audit-level high --prod\n/, /- run: pnpm exec prisma validate\n/, /name: Lint\n/, /name: Build\n/, /- run: pnpm run test\n/, /pnpm run test:e2e/];
  order.map(at).forEach((i, n, all) => assert.ok(i > (n ? all[n - 1] : -1), `fora de ordem: ${order[n]}`));
  assert.doesNotMatch(gates, /name: Test\n/);
  // services no job
  assert.match(gates, /postgres:\n {8}image: postgres:18\n {8}env:\n {10}POSTGRES_USER: 'app'/);
  assert.match(gates, /PGTZ: 'America\/Sao_Paulo'/);
  assert.match(gates, /ports:\n {10}- '5432:5432'/);
  assert.match(gates, /--health-cmd "pg_isready -U app -d app_test"/);
  assert.match(gates, /mailpit:\n {8}image: axllent\/mailpit:v1\.21/);
  assert.match(gates, /- run: pnpm run test\n {8}env:\n {10}DATABASE_URL: 'postgresql:\/\/app:app@localhost:5432\/app_test'/);
  assert.match(gates, /- run: \|\n {10}cp \.env\.test\.example \.env\.test\n {10}pnpm run test:e2e\n {8}env:\n {10}DATABASE_URL: /);
  assert.doesNotMatch(yml, /uses: [\w.-]+\/[\w.-]+@v\d/);
});

test("ci: ci vazio gera o job gates com o test junto dos gates; trivy e gate security no lugar do audit", () => {
  const gates = [{ name: "security", cmd: ["bun", "--bun", "run", "security:check"] }, ...CI_GATES];
  const yml = renderCi({ pm: { name: "bun" }, gates, branches: { integration: "develop", production: "main" }, ci: {} });
  const job = jobBlock(yml, "gates");
  assert.match(job, /name: Test\n {8}run: pnpm run test/);
  assert.doesNotMatch(job, /services:/);
  assert.doesNotMatch(job, /trivy/);
  const trivy = jobBlock(renderCi({ pm: { name: "bun" }, gates, branches: { integration: "develop", production: "main" }, ci: { trivy: true } }), "gates");
  assert.match(trivy, /name: Security\n {8}run: bun --bun run security:check/);
  assert.doesNotMatch(trivy, /name: Audit/);
  assert.equal(trivy.match(/security:check/g).length, 1);
  assert.equal(trivy.match(/uses: aquasecurity\/trivy-action@[0-9a-f]{40} # v\d/g).length, 2);
  assert.match(trivy, /scanners: vuln,secret/);
  assert.ok(trivy.search(/trivy-action/) < trivy.search(/name: Lint/), "trivy antes dos gates");
});

test("ci: qualityEnv vai só nos passos dos gates e env só nos testes", () => {
  const yml = renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: { integration: null, production: "main" }, ci: CI_SERVICES });
  const job = jobBlock(yml, "gates");
  // sem env no nível do job: a DATABASE_URL dos services não vaza para o build
  assert.doesNotMatch(job, /^ {4}env:/m);
  const step = (re) => job.split(/\n(?= {6}- )/).find((s) => re.test(s)) ?? "";
  assert.match(step(/name: Build/), /env:\n {10}API_URL: 'http:\/\/localhost:3333'\n {10}NEXT_TELEMETRY_DISABLED: '1'\n {10}SENTRY_TOKEN: '\$\{\{ secrets\.SENTRY_TOKEN \}\}'/);
  assert.doesNotMatch(step(/name: Build/), /DATABASE_URL/);
  assert.match(step(/run: pnpm run test\n/), /DATABASE_URL/);
  assert.doesNotMatch(step(/run: pnpm run test\n/), /API_URL/);
  assert.doesNotMatch(step(/name: Audit/), /env:/);
  // sem qualityEnv, os gates não ganham env:
  assert.doesNotMatch(jobBlock(renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: { integration: null, production: "main" }, ci: {} }), "gates"), /env:/);
});

test("ci: config inválida falha com mensagem clara; pm run vira o comando do gerenciador", () => {
  const br = { integration: null, production: "main" };
  assert.throws(() => renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: br, ci: { test: ["pm run test"] } }), /ci\.test só vale com ci\.services/);
  assert.throws(() => renderCi({ pm: { name: "pnpm" }, gates: [], branches: br, ci: { services: CI_SERVICES.services } }), /sem comando de teste/);
  assert.throws(() => renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: br, ci: { services: { db: {} } } }), /ci\.services\.db: falta image/);
  assert.equal(translate({ name: "bun" }, "pm run db:migrate && pm exec drizzle-kit check"), "bun --bun run db:migrate && bunx --bun drizzle-kit check");
  assert.equal(translate({ name: "npm" }, "npm test"), "npm test");
});

test("ci: YAML gerado passa no actionlint (se instalado)", (t) => {
  if (spawnSync("actionlint", ["-version"]).error) return t.skip("actionlint fora do PATH");
  const d = mkdtempSync(join(tmpdir(), "harness-actionlint-"));
  const br = { integration: "develop", production: "main" };
  const files = {
    "gates.yml": renderCi({ pm: { name: "npm" }, gates: CI_GATES, branches: br }),
    "stages.yml": renderCi({ pm: { name: "bun" }, gates: CI_GATES, branches: br, ci: { trivy: true } }),
    "services.yml": renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: br, workdir: "apps/api", ci: CI_SERVICES }),
  };
  for (const [f, c] of Object.entries(files)) writeFileSync(join(d, f), c);
  const r = spawnSync("actionlint", Object.keys(files), { cwd: d, encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("ci: comando com ci.services escreve o ci.yml, é idempotente e respeita workflow à mão", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  const cfgFile = join(d, ".harness/config.json");
  writeFileSync(cfgFile, JSON.stringify({ ...JSON.parse(readFileSync(cfgFile, "utf8")), ci: CI_SERVICES }));
  let r = harness(d, "ci", "--yes");
  assert.equal(r.status, 0, r.stderr);
  const yml = readFileSync(join(d, ".github/workflows/ci.yml"), "utf8");
  assert.match(jobBlock(yml, "gates"), /services:/);
  assert.match(harness(d, "ci", "--yes").stdout, /nada a mudar/);
  writeFileSync(join(d, ".github/workflows/ci.yml"), "name: meu ci\n");
  r = harness(d, "ci", "--yes");
  assert.match(r.stdout, /ci\.harness\.yml/);
  assert.equal(readFileSync(join(d, ".github/workflows/ci.yml"), "utf8"), "name: meu ci\n");
});

test("ci/deps: remote fora do GitHub falha com mensagem clara", () => {
  const d = repo();
  execFileSync("git", ["remote", "set-url", "origin", "https://git.example.dev/acme/app.git"], { cwd: d });
  for (const verb of ["ci", "deps"]) {
    const r = harness(d, verb);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /forge não suportado: git\.example\.dev; o harness só suporta GitHub/);
  }
});

import { renderDependabot, renderRenovate } from "../cli/lib/deps.mjs";
test("deps: dependabot com a política central e overrides", () => {
  const y = renderDependabot({ deps: { ignoreMajors: [{ name: "next", reason: "migração 16", issue: "#9" }] }, pm: "pnpm", target: "develop", hasActions: true });
  assert.match(y, /package-ecosystem: "npm"/);
  assert.match(y, /target-branch: "develop"/);
  // Branch única (integration null): sem target-branch em nenhum ecossistema, nem baseBranches no Renovate (#331).
  const single = renderDependabot({ deps: {}, pm: "pnpm", target: null, hasActions: true, dockerDirs: ["/"] });
  assert.doesNotMatch(single, /target-branch/);
  assert.equal((single.match(/package-ecosystem:/g) ?? []).length, 3);
  assert.equal("baseBranches" in JSON.parse(renderRenovate({ deps: {}, target: null })), false);
  assert.equal((y.match(/target-branch: "develop"/g) ?? []).length, (y.match(/package-ecosystem:/g) ?? []).length);
  assert.match(y, /default-days: 7/);
  assert.match(y, /exclude-patterns:\n {10}- "prettier"/);
  assert.match(y, /# next: migração 16 #9/);
  assert.doesNotMatch(y, /@types\/node/); // override substitui a lista
  assert.match(y, /package-ecosystem: "github-actions"/);
  assert.match(renderDependabot({ deps: {}, pm: "bun", target: "main", hasActions: false }), /package-ecosystem: "bun"/);
});
test("deps: renovate opcional", () => {
  const r = JSON.parse(renderRenovate({ deps: { day: "tuesday" }, target: "develop" }));
  assert.deepEqual(r.baseBranches, ["develop"]);
  assert.equal(r.minimumReleaseAge, "7 days");
  assert.equal(r.automerge, false);
  assert.equal(r["github-actions"], undefined);
  assert.ok(r.packageRules.some((p) => p.matchUpdateTypes.includes("major") && p.dependencyDashboardApproval));
  assert.ok(r.packageRules.some((p) => p.matchPackageNames?.includes("@types/node") && p.enabled === false));
  assert.match(r.schedule[0], / 2$/);
});
test("deps: updateTypes estende o ignore a minor e patch (pacote 0.x em Experimentar, #298)", () => {
  const deps = { ignoreMajors: [{ name: "@nestjs/ai", reason: "0.0.x em Experimentar", issue: "#9", updateTypes: ["patch", "minor", "x"] }, { name: "next", reason: "migração 16", issue: "#8" }] };
  const y = renderDependabot({ deps, pm: "npm", target: "main", hasActions: false });
  assert.match(y, /- dependency-name: "@nestjs\/ai"\n {8}update-types:\n {10}- "version-update:semver-major"\n {10}- "version-update:semver-minor"\n {10}- "version-update:semver-patch"\n/);
  assert.match(y, /- dependency-name: "next"\n {8}update-types:\n {10}- "version-update:semver-major"\n(?! {10}-)/);
  const r = JSON.parse(renderRenovate({ deps, target: "main" }));
  assert.deepEqual(r.packageRules.find((p) => p.matchPackageNames?.includes("@nestjs/ai")).matchUpdateTypes, ["major", "minor", "patch"]);
  assert.deepEqual(r.packageRules.find((p) => p.matchPackageNames?.includes("next")).matchUpdateTypes, ["major"]);
});

import { dockerDirectories, findDockerfiles } from "../cli/lib/deps.mjs";
const dockerProject = (files) => {
  const d = mkdtempSync(join(tmpdir(), "harness-docker-"));
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(join(d, f, ".."), { recursive: true });
    writeFileSync(join(d, f), typeof c === "string" ? c : JSON.stringify(c));
  }
  return d;
};
test("deps: ecossistema docker nas pastas com Dockerfile; sem Dockerfile, nada (#277)", () => {
  const mono = dockerProject({
    "package.json": { workspaces: ["apps/*", "services/*"] },
    "apps/api/package.json": {},
    "apps/api/Dockerfile": "FROM node:24.22.1-alpine3.24\n",
    "apps/web/package.json": {},
    "services/worker/package.json": {},
    "services/worker/worker.Dockerfile": "FROM node:24.22.1-alpine3.24\n",
    "packages/ui/package.json": {},
    "Dockerfile.dev": "FROM node:24.22.1-alpine3.24\n",
  });
  assert.deepEqual(findDockerfiles(mono).map((d) => d.dir), ["", "apps/api", "services/worker"]);
  const dirs = dockerDirectories(mono, {});
  assert.deepEqual(dirs, ["/", "/apps/api", "/services/worker"]);
  const y = renderDependabot({ deps: {}, pm: "pnpm", target: "main", hasActions: false, dockerDirs: dirs });
  const docker = y.slice(y.indexOf('package-ecosystem: "docker"'));
  assert.match(docker, /directories:\n {6}- "\/"\n {6}- "\/apps\/api"\n {6}- "\/services\/worker"/);
  assert.match(docker, /prefix: "chore\(deps\)"/);
  assert.match(docker, /default-days: 7/);
  assert.match(docker, /docker-patch-minor:\n {8}applies-to: version-updates\n {8}update-types:\n {10}- "patch"\n {10}- "minor"/);
  assert.match(docker, /# major do runtime é migração de plataforma/);
  assert.match(docker, /- dependency-name: "node"\n {8}update-types:\n {10}- "version-update:semver-major"/);
  // Uma pasta só: `directory`, como nos outros ecossistemas.
  assert.match(renderDependabot({ deps: {}, pm: "npm", target: "main", hasActions: false, dockerDirs: ["/"] }), /package-ecosystem: "docker"\n {4}directory: "\/"\n/);
  // Sem Dockerfile, sem ecossistema docker.
  const plain = dockerProject({ "package.json": {} });
  assert.deepEqual(dockerDirectories(plain, {}), []);
  assert.doesNotMatch(renderDependabot({ deps: {}, pm: "npm", target: "main", hasActions: true, dockerDirs: dockerDirectories(plain, {}) }), /docker/);
});
test("deps: docker false desliga; lista explícita vence a descoberta (#277)", () => {
  const d = dockerProject({ "package.json": {}, Dockerfile: "FROM node:24.22.1-alpine3.24\n" });
  assert.deepEqual(dockerDirectories(d, { docker: false }), []);
  assert.deepEqual(dockerDirectories(d, { docker: ["/", "./deploy/", "infra"] }), ["/", "/deploy", "/infra"]);
  assert.deepEqual(validate(JSON.parse(readFileSync(resolve(import.meta.dirname, "../templates/harness/config.schema.json"), "utf8")), { deps: { docker: false, limits: { docker: 2 } } }), []);
});
test("deps: harness deps gera o docker no dependabot.yml do projeto com Dockerfile (#277)", () => {
  const d = repo();
  writeFileSync(join(d, "Dockerfile"), "FROM node:24.22.1-alpine3.24\n");
  assert.equal(harness(d, "deps", "--yes").status, 0);
  assert.match(readFileSync(join(d, ".github/dependabot.yml"), "utf8"), /package-ecosystem: "docker"\n {4}directory: "\/"/);
});
test("deps: updateTypes inválido vira aviso no harness deps e é ignorado (#298)", async () => {
  const { invalidUpdateTypes } = await import("../cli/lib/deps.mjs");
  assert.deepEqual(invalidUpdateTypes({ ignoreMajors: [{ name: "a", reason: "r" }, { name: "b", reason: "r", updateTypes: ["minor", "patch"] }] }), []);
  const single = { ignoreMajors: [{ name: "b", reason: "r", updateTypes: "minor" }] };
  assert.deepEqual(invalidUpdateTypes(single), []); // string única válida: sem aviso
  assert.match(renderDependabot({ deps: single, pm: "npm", target: "main", hasActions: false }), /"b"\n {8}update-types:\n {10}- "version-update:semver-major"\n {10}- "version-update:semver-minor"\n(?! {10}-)/);
  assert.deepEqual(JSON.parse(renderRenovate({ deps: single, target: "main" })).packageRules.find((p) => p.matchPackageNames?.includes("b")).matchUpdateTypes, ["major", "minor"]);
  assert.deepEqual(validate(JSON.parse(readFileSync(resolve(import.meta.dirname, "../templates/harness/config.schema.json"), "utf8")), { deps: single }), []);
  const bad = invalidUpdateTypes({ ignoreMajors: [{ name: "a", reason: "r", updateTypes: ["minro", "patch"] }, { name: "c", reason: "r", updateTypes: "pacth" }] });
  assert.equal(bad.length, 2);
  assert.match(bad[0], /deps\.ignoreMajors\[0\] \(a\): updateTypes com valor inválido "minro";/);
  assert.match(bad[1], /deps\.ignoreMajors\[1\] \(c\): updateTypes com valor inválido "pacth"/);
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  const cfgPath = join(d, ".harness/config.json");
  const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
  cfg.deps = { ...cfg.deps, ignoreMajors: [{ name: "@nestjs/ai", reason: "0.0.x em Experimentar", issue: "#1", updateTypes: ["minro", "minor"] }] };
  writeFileSync(cfgPath, JSON.stringify(cfg));
  const r = harness(d, "deps", "--yes");
  assert.match(r.stderr, /aviso: deps\.ignoreMajors\[0\] \(@nestjs\/ai\): updateTypes com valor inválido "minro"/);
  assert.match(readFileSync(join(d, ".github/dependabot.yml"), "utf8"), /"@nestjs\/ai"\n {8}update-types:\n {10}- "version-update:semver-major"\n {10}- "version-update:semver-minor"\n(?! {10}-)/);
});
test("deps: renovate inclui dockerfile no patch-minor e desliga major do runtime (#277)", () => {
  const r = JSON.parse(renderRenovate({ deps: {}, target: "main" }));
  assert.ok(r.packageRules.some((p) => p.groupName === "patch-minor" && p.matchManagers.includes("dockerfile")));
  const runtime = r.packageRules.find((p) => p.matchManagers?.includes("dockerfile") && p.matchUpdateTypes?.includes("major"));
  assert.deepEqual(runtime.matchPackageNames, ["node", "oven/bun"]);
  assert.equal(runtime.enabled, false);
  const off = JSON.parse(renderRenovate({ deps: { docker: false }, target: "main" }));
  assert.ok(off.packageRules.some((p) => p.matchManagers?.[0] === "dockerfile" && p.enabled === false && !p.matchUpdateTypes));
  assert.ok(!off.packageRules.find((p) => p.groupName === "patch-minor").matchManagers.includes("dockerfile"));
});

import { classify, cmpVersion, fixCommands, pruneCandidates } from "../cli/lib/plugins.mjs";
test("plugins: declarado × instalado × publicado", () => {
  assert.ok(cmpVersion("0.2.1", "0.2.0") > 0);
  assert.equal(cmpVersion("1.0.0", "1.0.0"), 0);
  const items = classify({
    declared: { "flow@agent-harness": true, "qa@agent-harness": true, "sdd@agent-harness": true, "x@outro": true, "off@agent-harness": false },
    installed: [
      { id: "flow@agent-harness", version: "0.2.0", scope: "project", enabled: true, projectPath: "/p" },
      { id: "flow@agent-harness", version: "0.2.1", scope: "project", enabled: true, projectPath: "/outro-projeto" },
      { id: "qa@agent-harness", version: "0.1.1", scope: "user", enabled: true },
    ],
    known: ["agent-harness"],
    published: { "agent-harness": { flow: "0.2.1", qa: "0.1.1", sdd: "0.1.0" } },
    roots: ["/p"],
  });
  const by = Object.fromEntries(items.map((i) => [i.id, i.state]));
  assert.deepEqual(by, { "flow@agent-harness": "outdated", "qa@agent-harness": "ok", "sdd@agent-harness": "missing", "x@outro": "no-marketplace" });
  const cmds = fixCommands({ items, marketplaces: { outro: { source: { source: "github", repo: "org/outro" } } } }).map((c) => c.join(" "));
  assert.deepEqual(cmds, [
    "claude plugin marketplace update agent-harness",
    "claude plugin marketplace add org/outro --scope project",
    "claude plugin update flow@agent-harness --scope project",
    "claude plugin install sdd@agent-harness --scope project",
    "claude plugin install x@outro --scope project",
  ]);
});

test("init: perfil com notas e develop inexistente — notas dentro do bloco, sem duplicar, branch única", () => {
  const d = repo();
  const prof = join(d, "perfil.json");
  writeFileSync(prof, JSON.stringify({ plugins: ["sdd"], config: { branches: { integration: "develop", production: "main" } }, agentsNotes: "### Org\n- nota da org" }));
  assert.equal(harness(d, "init", "--profile", prof, "--yes").status, 0);
  const cfg = JSON.parse(readFileSync(join(d, ".harness/config.json"), "utf8"));
  assert.equal(cfg.branches.integration, null); // não há origin/develop no repo de teste
  assert.equal(harness(d, "sync", "--yes").status, 0);
  assert.equal(harness(d, "sync", "--yes").status, 0);
  const agents = readFileSync(join(d, "AGENTS.md"), "utf8");
  assert.equal(agents.match(/nota da org/g).length, 1);
  const block = agents.slice(agents.indexOf("BEGIN:agent-harness"), agents.indexOf("END:agent-harness"));
  assert.match(block, /nota da org/);
  assert.match(block, /a partir de `origin\/main`/);
  assert.doesNotMatch(block, /origin\/develop/);
});

test("init: perfil nest semeia a nota de arquitetura no bloco, sem duplicar no sync", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--profile", "nest", "--yes").status, 0);
  assert.equal(harness(d, "sync", "--yes").status, 0);
  const agents = readFileSync(join(d, "AGENTS.md"), "utf8");
  assert.equal(agents.match(/### Arquitetura \(NestJS\)/g).length, 1);
  const block = agents.slice(agents.indexOf("BEGIN:agent-harness"), agents.indexOf("END:agent-harness"));
  assert.match(block, /Só `repositories\/\*\.repository\.ts` injeta o client do banco/);
  // a nota aponta para a referência canônica do stack; ela precisa existir
  assert.ok(existsSync(resolve(import.meta.dirname, "../plugins/stack/skills/nestjs/references/architecture.md")));
});

test("init: perfil next semeia a nota de arquitetura de feature, sem duplicar no sync", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--profile", "next", "--yes").status, 0);
  assert.equal(harness(d, "sync", "--yes").status, 0);
  const agents = readFileSync(join(d, "AGENTS.md"), "utf8");
  assert.equal(agents.match(/### Arquitetura \(Next\.js\)/g).length, 1);
  const block = agents.slice(agents.indexOf("BEGIN:agent-harness"), agents.indexOf("END:agent-harness"));
  assert.match(block, /Só o view-model chama o repository/);
  for (const f of ["plugins/stack/skills/nextjs/references/architecture.md", "plugins/stack/templates/eslint/next-layers.mjs"]) {
    assert.ok(existsSync(resolve(import.meta.dirname, "..", f)), f);
  }
});

test("doctor: avisa quando falta o theme-contrast no PATH, sem reprovar (#324)", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  const bin = mkdtempSync(join(tmpdir(), "harness-bin-"));
  const doctor = () => spawnSync(process.execPath, [HARNESS, "doctor", "--offline"], { cwd: d, encoding: "utf8", env: { ...process.env, PATH: `${bin}:/usr/bin:/bin` } });
  const without = doctor();
  assert.match(without.stdout, /✗ theme-contrast no PATH \(terminal\/Cursor\) — rode harness install-bin/);
  writeFileSync(join(bin, "theme-contrast"), "#!/bin/sh\n", { mode: 0o755 });
  const withBin = doctor();
  assert.match(withBin.stdout, /✓ theme-contrast no PATH/);
  assert.equal(without.status, withBin.status, "o theme-contrast ausente não muda a saída do doctor");
});

test("doctor: com o stack habilitado, aponta o typescript-language-server", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--profile", "next", "--yes").status, 0);
  const bin = mkdtempSync(join(tmpdir(), "harness-bin-"));
  const doctor = () => spawnSync(process.execPath, [HARNESS, "doctor", "--offline"], { cwd: d, encoding: "utf8", env: { ...process.env, PATH: `${bin}:/usr/bin:/bin` } });
  const without = doctor().stdout;
  assert.match(without, /✗ typescript-language-server no PATH \(LSP do stack\) — instale: pnpm add -g typescript-language-server typescript/);
  writeFileSync(join(bin, "typescript-language-server"), "#!/bin/sh\n", { mode: 0o755 });
  assert.match(doctor().stdout, /✓ typescript-language-server no PATH/);
});

test("actions: pins por SHA no ci e regenerar não volta versão", () => {
  const gates = [{ name: "test", cmd: ["pnpm", "test"] }];
  const ci = renderCi({ pm: { name: "pnpm" }, gates, branches: { integration: null, production: "main" } });
  assert.match(ci, /uses: actions\/checkout@[0-9a-f]{40} # v\d+\.\d+\.\d+/);
  assert.doesNotMatch(ci, /@v\d+\n/);
  const sha = "a".repeat(40);
  const existing = `      - uses: actions/checkout@${sha} # v99.0.0\n      - uses: actions/setup-node@${sha} # v1.0.0\n`;
  const out = keepNewerPins(existing, ci);
  assert.match(out, new RegExp(`actions/checkout@${sha} # v99.0.0`));
  const [nodeSha, nodeVer] = ACTIONS["actions/setup-node"];
  assert.match(out, new RegExp(`actions/setup-node@${nodeSha} # ${nodeVer}`));
  assert.equal(keepNewerPins(null, ci), ci);
});

test("release: resolve imagens e deploy a partir da config", () => {
  const d = resolveRelease({}, { repoName: "elvisea.dev" });
  assert.deepEqual(d.images, [{ name: "elvisea.dev", context: ".", dockerfile: "./Dockerfile", target: "" }]);
  assert.equal(d.deploy, null);
  const h = resolveRelease({ images: [{ name: "lumen-app" }, { name: "lumen-voice", context: "services/voice" }], deploy: { target: "homelab" } }, { repoName: "lumen" });
  assert.equal(h.images[1].dockerfile, "services/voice/Dockerfile");
  assert.deepEqual(h.deploy.services, { "lumen-app": "lumen-app", "lumen-voice": "lumen-voice" });
  assert.equal(resolveRelease({ deploy: { target: "homelab" } }, { repoName: "elvisea.dev" }).deploy.services["elvisea.dev"], "elvisea-dev");
  assert.throws(() => resolveRelease({ deploy: { target: "vps" } }, { repoName: "x" }), /sem suporte: vps/);
});

test("release: semantic-release, imagem no GHCR e deploy no homelab", () => {
  const rel = resolveRelease({ images: [{ name: "elvisea.dev", target: "runner" }], deploy: { target: "homelab" } }, { repoName: "elvisea.dev" });
  const yml = renderRelease({ pm: { name: "bun" }, ...rel, production: "main", build: "bun --bun run build", bunVersionFile: ".bun-version" });
  assert.match(yml, /branches: \[main\]/);
  assert.match(yml, /uses: oven-sh\/setup-bun@[0-9a-f]{40} # v/);
  assert.match(yml, /bun-version-file: \.bun-version/);
  assert.match(yml, /npx -y -p semantic-release@\d+ .* semantic-release 2>&1/);
  assert.match(yml, /GITHUB_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  assert.doesNotMatch(yml, /GH_TOKEN|value=latest/);
  for (const id of ["release", "image"]) assert.match(jobBlock(yml, id), /runs-on: \$\{\{ vars\.CI_RUNNER \|\| 'ubuntu-latest' \}\}/);
  assert.doesNotMatch(yml, /runs-on: ubuntu-latest/);
  assert.match(yml, /run: bun --bun run build/);
  assert.match(yml, /- image: elvisea\.dev\n\s+context: \.\n\s+dockerfile: \.\/Dockerfile\n\s+target: 'runner'/);
  assert.match(yml, /images: ghcr\.io\/\$\{\{ github\.repository_owner \}\}\/\$\{\{ matrix\.image \}\}/);
  assert.match(yml, /flavor: latest=false/);
  assert.match(yml, /uses: elvisea\/homelab\/\.github\/workflows\/deploy-homelab\.yml@main/);
  assert.match(yml, /services: elvisea-dev=\$\{\{ needs\.release\.outputs\.version \}\}/);
  assert.match(yml, /send_env: true/);
  // ci.qualityEnv vira o env: do passo Build (o mesmo build do quality); sem ela, o Build fica sem env:.
  const env = renderRelease({ pm: { name: "bun" }, ...rel, production: "main", build: "bun --bun run build", buildEnv: { API_URL: "http://localhost:3333", NEXT_TELEMETRY_DISABLED: 1, TOKEN: "${{ secrets.TOKEN }}" } });
  assert.match(env, /- name: Build\n {8}run: bun --bun run build\n {8}env:\n {10}API_URL: 'http:\/\/localhost:3333'\n {10}NEXT_TELEMETRY_DISABLED: '1'\n {10}TOKEN: '\$\{\{ secrets\.TOKEN \}\}'\n {6}- name: Semantic Release/);
  assert.doesNotMatch(yml, /- name: Build\n {8}run: [^\n]+\n {8}env:/);
});

test("release: duas imagens, pnpm, sem build e sem deploy; .releaserc.json", () => {
  const rel = resolveRelease({ images: [{ name: "lumen-app" }, { name: "lumen-voice", context: "services/voice" }] }, { repoName: "lumen" });
  const yml = renderRelease({ pm: { name: "pnpm" }, ...rel, production: "main", build: null, nodeVersionFile: ".nvmrc" });
  assert.match(yml, /uses: pnpm\/action-setup@/);
  assert.match(yml, /node-version-file: \.nvmrc/);
  assert.doesNotMatch(yml, /name: Build\n/);
  assert.match(yml, /- image: lumen-app\n/);
  assert.match(yml, /- image: lumen-voice\n\s+context: services\/voice\n\s+dockerfile: services\/voice\/Dockerfile/);
  assert.doesNotMatch(yml, /deploy-homelab|secrets: inherit/);
  const rc = JSON.parse(renderReleaserc({ production: "main" }));
  assert.deepEqual(rc.branches, ["main"]);
  assert.deepEqual(rc.plugins[0], ["@semantic-release/commit-analyzer", { preset: "conventionalcommits" }]);
  assert.deepEqual(rc.plugins[3], ["@semantic-release/npm", { npmPublish: false }]);
  assert.match(rc.plugins[4][1].message, /^chore\(release\): \$\{nextRelease\.version\} \[skip ci\]/);
});

test("release: comando escreve os arquivos, exige Dockerfile e respeita workflow à mão", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  let r = harness(d, "release", "--yes");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Dockerfile não encontrado/);
  writeFileSync(join(d, "Dockerfile"), "FROM scratch\n");
  r = harness(d, "release", "--yes");
  assert.equal(r.status, 0, r.stderr);
  const yml = readFileSync(join(d, ".github/workflows/release.yml"), "utf8");
  assert.match(yml, /- image: app\n/);
  assert.doesNotMatch(yml, /deploy-homelab/);
  assert.ok(existsSync(join(d, ".releaserc.json")));
  // Regenerar em cima do gerado: nada a mudar. Um release.yml à mão vai para release.harness.yml.
  assert.match(harness(d, "release", "--yes").stdout, /nada a mudar/);
  writeFileSync(join(d, ".github/workflows/release.yml"), "name: meu release\n");
  assert.match(harness(d, "release").stdout, /release\.harness\.yml/);
  // Com `release` na config: linha no bloco do AGENTS.md e deploy no workflow (--force sobrescreve o à mão).
  const cfgFile = join(d, ".harness/config.json");
  const cfg = JSON.parse(readFileSync(cfgFile, "utf8"));
  cfg.release = { deploy: { target: "homelab" } };
  writeFileSync(cfgFile, JSON.stringify(cfg));
  assert.equal(harness(d, "sync", "--yes").status, 0);
  assert.match(readFileSync(join(d, "AGENTS.md"), "utf8"), /\*\*Release:\*\* push na `main`/);
  assert.equal(harness(d, "release", "--force", "--yes").status, 0);
  assert.match(readFileSync(join(d, ".github/workflows/release.yml"), "utf8"), /services: app=\$\{\{ needs\.release\.outputs\.version \}\}/);
  // Com script build e ci.qualityEnv: o passo Build do release recebe a mesma env do quality.
  const pkgFile = join(d, "package.json");
  writeFileSync(pkgFile, JSON.stringify({ ...JSON.parse(readFileSync(pkgFile, "utf8")), scripts: { test: "vitest run", build: "next build" } }));
  writeFileSync(cfgFile, JSON.stringify({ ...cfg, ci: { qualityEnv: { API_URL: "http://localhost:3333" } } }));
  assert.equal(harness(d, "release", "--yes").status, 0);
  assert.match(readFileSync(join(d, ".github/workflows/release.yml"), "utf8"), /- name: Build\n {8}run: pnpm run build\n {8}env:\n {10}API_URL: 'http:\/\/localhost:3333'\n/);
});

test("plugins --prune: só versões sem instalação que as use, nunca a mais nova, só nos marketplaces pedidos", () => {
  const root = "/c";
  const cache = {
    "agent-harness": { flow: ["0.9.0", "0.10.1", "0.2.0", "0.19.0", "0.15.1"], sdd: ["0.1.3"] },
    outro: { x: ["1.0.0", "2.0.0"] },
  };
  const installed = ["/c/agent-harness/flow/0.15.1", "/c/agent-harness/flow/0.10.1/"];
  const real = (p) => resolve(p);
  const out = pruneCandidates(cache, installed, ["agent-harness"], root, real);
  // Ordem por versão (0.2.0 antes de 0.9.0), não alfabética.
  assert.deepEqual(out.map((c) => `${c.plugin} ${c.version}`), ["flow 0.2.0", "flow 0.9.0"]);
  assert.equal(out[0].path, "/c/agent-harness/flow/0.2.0");
  assert.deepEqual(pruneCandidates(cache, [], ["outro"], root, real).map((c) => c.version), ["1.0.0"]);
  assert.deepEqual(pruneCandidates(cache, [], [], root, real), []);
  assert.deepEqual(pruneCandidates({ "..": { x: ["1.0.0", "2.0.0"] } }, [], [".."], root, real), []);
});

test("plugins --prune ponta a ponta: dry-run não apaga; --yes só o sem uso; traversal, não semver e installed inválido", () => {
  const home = mkdtempSync(join(tmpdir(), "prune-home-"));
  const cache = join(home, ".claude/plugins/cache");
  const mk = (...p) => mkdirSync(join(cache, ...p), { recursive: true });
  for (const v of ["0.2.0", "0.9.0", "0.10.1", "0.19.0"]) mk("agent-harness", "flow", v);
  for (const v of ["0.1.0", "abc1234"]) mk("agent-harness", "git-plugin", v); // não semver: fica inteiro
  mk("agent-harness", "sdd", "0.1.3");
  mkdirSync(join(home, "precioso/x/1.0.0"), { recursive: true }); // alvo de um "../.." no settings
  // installPath por symlink: a versão 0.9.0 está em uso por um caminho que passa por um link.
  symlinkSync(join(cache, "agent-harness"), join(home, "link-market"));
  const installed = { version: 2, plugins: { "flow@agent-harness": [
    { scope: "project", projectPath: "/p/a", installPath: join(cache, "agent-harness/flow/0.10.1") },
    { scope: "project", projectPath: "/p/b", installPath: join(home, "link-market/flow/0.9.0") },
  ] } };
  writeFileSync(join(home, ".claude/plugins/installed_plugins.json"), JSON.stringify(installed));
  const d = mkdtempSync(join(tmpdir(), "prune-proj-"));
  execFileSync("git", ["init", "-q"], { cwd: d });
  mkdirSync(join(d, ".claude"));
  writeFileSync(join(d, ".claude/settings.json"), JSON.stringify({ extraKnownMarketplaces: { "agent-harness": {}, "../..": {}, "..": {} } }));
  const run = (...args) => spawnSync(process.execPath, [HARNESS, "plugins", "--prune", ...args], { cwd: d, encoding: "utf8", env: { ...process.env, HOME: home } });

  const dry = run();
  assert.equal(dry.status, 0, dry.stderr);
  assert.deepEqual(dry.stdout.match(/^removível .*$/gm), ["removível agent-harness/flow 0.2.0"]);
  assert.ok(existsSync(join(cache, "agent-harness/flow/0.2.0")));

  const yes = run("--yes");
  assert.equal(yes.status, 0, yes.stderr);
  assert.equal(existsSync(join(cache, "agent-harness/flow/0.2.0")), false);
  for (const kept of ["flow/0.9.0", "flow/0.10.1", "flow/0.19.0", "git-plugin/0.1.0", "git-plugin/abc1234", "sdd/0.1.3"]) {
    assert.ok(existsSync(join(cache, "agent-harness", kept)), kept);
  }
  assert.ok(existsSync(join(home, "precioso/x/1.0.0")));
  assert.match(run().stdout, /nada a limpar/);

  // installed_plugins.json ilegível: aborta sem apagar nada.
  mk("agent-harness", "flow", "0.3.0");
  writeFileSync(join(home, ".claude/plugins/installed_plugins.json"), "{ meio escrito");
  const broken = run("--yes");
  assert.notEqual(broken.status, 0);
  assert.match(broken.stderr, /nada foi apagado/);
  assert.ok(existsSync(join(cache, "agent-harness/flow/0.3.0")));
  writeFileSync(join(home, ".claude/plugins/installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "flow@agent-harness": [{ scope: "user" }] } }));
  assert.match(run("--yes").stderr, /sem installPath/);
});

test("branches: init não grava branch única em silêncio; reavalia o null herdado; doctor acusa divergência", () => {
  const remote = (...bs) => (b) => bs.includes(b);
  // Repo só com main, sem config: branch única com aviso; --create-develop cria.
  const only = decideIntegration({ hasRemote: remote("main") });
  assert.equal(only.integration, null);
  assert.match(only.note, /origin\/develop não existe: branch única.*--create-develop/);
  assert.deepEqual(decideIntegration({ hasRemote: remote("main"), create: true }).create, "develop");
  // develop existe: git flow sem aviso.
  assert.deepEqual(decideIntegration({ hasRemote: remote("main", "develop") }), { integration: "develop", note: null });
  // Config com integration: null e origin/develop existente: só avisa (pode ser deliberado); --create-develop é a escolha.
  const inherited = decideIntegration({ existing: { branches: { integration: null, production: "main" } }, hasRemote: remote("main", "develop") });
  assert.equal(inherited.keep, true);
  assert.match(inherited.note, /diz branch única.*--create-develop/);
  assert.deepEqual(decideIntegration({ existing: { branches: { integration: null } }, hasRemote: remote("main", "develop"), create: true }), { integration: "develop", note: null });
  assert.equal(decideIntegration({ existing: { branches: { integration: null } }, hasRemote: remote("main"), create: true }).create, "develop");
  // branches sem a chave integration, ou com valor: intocado (o runtime completa com o padrão).
  assert.deepEqual(decideIntegration({ existing: { branches: { production: "main" } }, hasRemote: remote("main") }), { keep: true, note: null });
  assert.deepEqual(decideIntegration({ existing: { branches: { integration: "develop" } }, hasRemote: remote("main") }), { keep: true, note: null });
  // Perfil com branch única explícita (ex.: infra) é respeitado, mesmo com develop no remoto.
  assert.deepEqual(decideIntegration({ profileBranches: { integration: null }, hasRemote: remote("main", "develop") }), { integration: null, note: null });
  assert.equal(decideIntegration({ existing: { branches: { integration: null } }, hasRemote: remote("main") }).note, null);

  assert.deepEqual(branchReport({ integration: "develop", production: "main" }, remote("main", "develop")).map((r) => [r.pass, r.detail]), [[true, "git flow: develop → main"]]);
  assert.match(branchReport({ integration: "develop", production: "main" }, remote("main"))[0].detail, /não existe no remoto: crie/);
  assert.equal(branchReport({ integration: null, production: "main" }, remote("main", "develop"))[0].pass, false);
  assert.deepEqual(branchReport({ integration: null, production: "main" }, remote("main")).map((r) => r.detail), ["branch única: main"]);
  assert.equal(branchReport({ integration: null, production: "main" }, remote()).length, 2);
});

test("doctor: proteção das branches no GitHub, com o caso Free + repo privado (#108)", () => {
  const states = { main: { state: "protected", rules: ["pull_request", "deletion"] }, develop: { state: "unprotected", rules: [] } };
  const r = protectionReport({ integration: "develop", production: "main" }, (b) => states[b]);
  assert.deepEqual(r.map((x) => [x.name, x.pass]), [["aviso: proteção de develop no GitHub", false], ["aviso: proteção de main no GitHub", true]]);
  assert.match(r[0].detail, /só são barrados pelo hook guard/);
  assert.match(r[1].detail, /pull_request, deletion/);
  const free = protectionReport({ integration: null, production: "main" }, () => ({ state: "unavailable", rules: [] }));
  assert.equal(free.length, 1);
  assert.match(free[0].detail, /repo privado em conta Free/);
  // "aviso: …" não reprova o doctor (report só conta falhas que não começam com "aviso").
  assert.ok(r.every((x) => x.name.startsWith("aviso")));
});

test("doctor: delete_branch_on_merge recomendado só sem risco para integração e produção (#157)", () => {
  const prot = (map) => (b) => map[b] ?? { state: "unprotected", blocksDeletion: false };
  const single = { integration: null, production: "main" };
  const flow = { integration: "develop", production: "main" };
  const one = (...args) => {
    const r = autoDeleteReport(...args);
    assert.equal(r.length, 1);
    assert.ok(r[0].name.startsWith("aviso"));
    return r[0];
  };
  // Branch única: desligada vira recomendação; ligada, ok. A main sem proteção não conta (não é branch de PR).
  let r = one(single, false, prot({}));
  assert.equal(r.pass, false);
  assert.match(r.detail, /Automatically delete head branches/);
  assert.match(r.detail, /sessões na nuvem/);
  assert.equal(one(single, true, prot({})).pass, true);
  // Git flow com as duas protegidas contra exclusão: igual à branch única.
  const guarded = prot({ develop: { blocksDeletion: true }, main: { blocksDeletion: true } });
  assert.equal(one(flow, false, guarded).pass, false);
  assert.equal(one(flow, true, guarded).pass, true);
  // Só a develop protegida: a main é a branch do PR de sincronização e fica exposta.
  r = one(flow, true, prot({ develop: { blocksDeletion: true } }));
  assert.equal(r.pass, false);
  assert.match(r.detail, /ligada, e main sem proteção/);
  // Nada protegido: ligada é risco; desligada fica como está.
  r = one(flow, true, prot({}));
  assert.equal(r.pass, false);
  assert.match(r.detail, /develop e main sem proteção contra exclusão/);
  assert.match(r.detail, /proteja develop e main com Restrict deletions/);
  r = one(flow, false, prot({}));
  assert.equal(r.pass, true);
  assert.match(r.detail, /mantenha assim/);
  // Conta Free com repo privado: não dá para proteger, então só "desligue".
  r = one(flow, true, () => ({ state: "unavailable", blocksDeletion: false }));
  assert.match(r.detail, /desligue a opção \(o plano não protege branches\)/);
  assert.doesNotMatch(r.detail, /Restrict deletions/);
  // Sem permissão para ler a opção: nada.
  assert.deepEqual(autoDeleteReport(single, null, prot({})), []);
});

test("release: job sync abre o PR produção → integração e só mescla com a integração atrás", () => {
  const rel = (cfg, integration = "develop") => renderRelease({ pm: { name: "npm" }, ...resolveRelease(cfg, { repoName: "app" }), production: "main", integration });
  assert.match(rel({}), /^ {2}sync:$/m);
  assert.doesNotMatch(rel({}, null), /^ {2}sync:$/m);
  assert.doesNotMatch(rel({ sync: false }), /^ {2}sync:$/m);
  assert.match(rel({}), /AUTO_MERGE: 'false'/);
  // O script de verdade, contra um remoto local e um gh falso.
  const yml = rel({ syncAutoMerge: true });
  const script = yml.slice(yml.indexOf("        run: |", yml.indexOf("  sync:")) + "        run: |\n".length).split("\n").map((l) => l.replace(/^ {10}/, "")).join("\n");
  const base = mkdtempSync(join(tmpdir(), "sync-"));
  const git = (cwd, ...a) => execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...a], { cwd, encoding: "utf8" });
  git(base, "init", "-q", "-b", "main", "src");
  const src = join(base, "src");
  git(src, "commit", "-q", "--allow-empty", "-m", "init");
  git(src, "branch", "develop");
  git(src, "commit", "-q", "--allow-empty", "-m", "chore(release): 1.0.0 [skip ci]");
  git(base, "clone", "-q", "--bare", src, "o.git");
  git(base, "clone", "-q", join(base, "o.git"), "w");
  const w = join(base, "w");
  const bin = mkdtempSync(join(tmpdir(), "sync-gh-"));
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${bin}/calls"\ncase "$1 $2" in "pr list") echo "";; "pr create") echo https://x/pull/7;; esac\n`, { mode: 0o755 });
  const run = () => spawnSync("bash", ["-c", script], { cwd: w, encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, VERSION: "1.0.0", AUTO_MERGE: "true", GH_TOKEN: "x" } });
  const calls = () => (existsSync(join(bin, "calls")) ? readFileSync(join(bin, "calls"), "utf8") : "");
  // develop só atrás: abre e mescla.
  let r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(calls(), /^pr create --base develop --head main --title chore\(release\): sincroniza develop com a main após a v1\.0\.0/m);
  assert.match(calls(), /^pr merge https:\/\/x\/pull\/7 --merge$/m);
  // develop com commit próprio: abre, comenta e não mescla.
  git(src, "checkout", "-q", "develop");
  git(src, "commit", "-q", "--allow-empty", "-m", "feat: x");
  git(base, "--git-dir", join(base, "o.git"), "fetch", "-q", src, "develop:develop");
  writeFileSync(join(bin, "calls"), "");
  r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(calls(), /^pr comment https:\/\/x\/pull\/7 --body A develop tem 1 commit/m);
  assert.doesNotMatch(calls(), /pr merge/);
  // PR já aberto (release anterior não mesclada): não cria outro nem repete o comentário.
  writeFileSync(join(bin, "gh"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${bin}/calls"\ncase "$1 $2" in "pr list") echo https://x/pull/7;; esac\n`, { mode: 0o755 });
  writeFileSync(join(bin, "calls"), "");
  r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(calls(), /pr create|pr comment/);
  // gh pr merge falha (branch protegida): aviso, job verde.
  git(base, "--git-dir", join(base, "o.git"), "update-ref", "refs/heads/develop", git(src, "rev-parse", "main").trim());
  git(src, "checkout", "-q", "main");
  git(src, "commit", "-q", "--allow-empty", "-m", "chore(release): 1.1.0 [skip ci]");
  git(base, "--git-dir", join(base, "o.git"), "fetch", "-q", src, "main:main");
  writeFileSync(join(bin, "gh"), `#!/bin/sh\ncase "$1 $2" in "pr list") echo https://x/pull/8;; "pr merge") echo "base branch policy prohibits the merge" >&2; exit 1;; esac\n`, { mode: 0o755 });
  r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /::warning::PR aberto, mas não mesclado: https:\/\/x\/pull\/8/);
  // Integração já tem tudo: sai sem chamar o gh.
  git(base, "--git-dir", join(base, "o.git"), "update-ref", "refs/heads/develop", git(base, "--git-dir", join(base, "o.git"), "rev-parse", "main").trim());
  writeFileSync(join(bin, "gh"), `#!/bin/sh\necho chamado >&2; exit 1\n`, { mode: 0o755 });
  r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /develop já tem tudo da main/);
  // gh sem permissão para abrir PR: aviso, job verde.
  git(base, "--git-dir", join(base, "o.git"), "update-ref", "refs/heads/develop", git(base, "--git-dir", join(base, "o.git"), "rev-parse", "main~1").trim());
  writeFileSync(join(bin, "gh"), `#!/bin/sh\ncase "$1 $2" in "pr list") echo "";; *) echo "GitHub Actions is not permitted to create or approve pull requests" >&2; exit 1;; esac\n`, { mode: 0o755 });
  r = run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /::warning::não consegui abrir o PR main → develop/);
  // Runner sem o gh (imagem actions-runner): aviso, job verde.
  const noGh = mkdtempSync(join(tmpdir(), "sync-nogh-"));
  symlinkSync(execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(), join(noGh, "git"));
  r = spawnSync("/bin/bash", ["-c", script], { cwd: w, encoding: "utf8", env: { ...process.env, PATH: noGh, VERSION: "1.0.0", AUTO_MERGE: "true" } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /::warning::runner sem o gh: abra o PR main → develop à mão/);
  assert.match(jobBlock(rel({}), "sync"), /runs-on: \$\{\{ vars\.CI_RUNNER \|\| 'ubuntu-latest' \}\}/);
});

test("json: formata como Biome/Prettier, com a largura e a indentação do projeto", () => {
  const cfg = { deps: { ownPr: ["@biomejs/biome"], groups: [] }, branches: { integration: null }, x: undefined, release: { images: [{ name: "a" }] } };
  assert.equal(
    formatJson(cfg),
    '{\n  "deps": {\n    "ownPr": ["@biomejs/biome"],\n    "groups": []\n  },\n  "branches": {\n    "integration": null\n  },\n  "release": {\n    "images": [\n      {\n        "name": "a"\n      }\n    ]\n  }\n}\n',
  );
  assert.deepEqual(JSON.parse(formatJson(cfg)), JSON.parse(JSON.stringify(cfg)));
  // Borda: a última propriedade não tem vírgula, então a linha de exatamente 80 cabe; com vírgula, quebra.
  const a69 = "a".repeat(69);
  assert.match(formatJson({ k: [a69] }, 80), /^ {2}"k": \["a{69}"\]$/m);
  assert.match(formatJson({ k: [a69], z: 1 }, 80), /"k": \[\n/);
  // Matriz: o Prettier quebra, o Biome não.
  assert.match(formatJson({ a: [[1, 2], [3, 4]] }, { width: 80, indent: "  ", formatter: "prettier" }), /"a": \[\n {4}\[1, 2\],/);
  assert.match(formatJson({ a: [[1, 2], [3, 4]] }, { width: 80, indent: "  ", formatter: "biome" }), /"a": \[\[1, 2\], \[3, 4\]\]/);
  assert.match(formatJson({ a: { b: 1 } }, { width: 80, indent: "\t" }), /^\t"a": \{\n\t\t"b": 1\n\t\}/m);

  const d = () => mkdtempSync(join(tmpdir(), "style-"));
  assert.deepEqual(jsonStyle(d()), { width: 80, indent: "  ", formatter: null });
  // Biome: padrão tab; json.formatter vence formatter; biome.jsonc com comentário e vírgula final.
  const b = d();
  writeFileSync(join(b, "biome.json"), "{}");
  assert.deepEqual(jsonStyle(b), { width: 80, indent: "\t", formatter: "biome" });
  rmSync(join(b, "biome.json"));
  writeFileSync(join(b, "biome.jsonc"), '{\n  /* bloco */ "formatter": { "indentStyle": "space", "lineWidth": 100, }, // fim\n  "json": { "formatter": { "lineWidth": 120 } },\n}');
  assert.deepEqual(jsonStyle(b), { width: 120, indent: "  ", formatter: "biome" });
  // Prettier: YAML simples e package.json#prettier.
  const y = d();
  writeFileSync(join(y, ".prettierrc"), "printWidth: 100\ntabWidth: 4\n");
  assert.deepEqual(jsonStyle(y), { width: 100, indent: "    ", formatter: "prettier" });
  const pk = d();
  writeFileSync(join(pk, "package.json"), JSON.stringify({ name: "x", prettier: { printWidth: 90, useTabs: true } }));
  assert.deepEqual(jsonStyle(pk), { width: 90, indent: "\t", formatter: "prettier" });
  assert.equal(stripJsonc('{"u": "http://x//y", /* c */ "a": [1,],}'), '{"u": "http://x//y",  "a": [1]}');
});

const errs = (s, v) => formatErrors(validate(s, v));

test("schema: validador cobre tipos, enum, const, required, additionalProperties, items, minItems, anyOf e pattern", () => {
  const s = {
    type: "object",
    additionalProperties: false,
    required: ["a"],
    properties: {
      a: { type: ["string", "null"], minLength: 2 },
      b: { enum: ["x", null] },
      c: { const: "k" },
      d: { type: "array", minItems: 1, items: { anyOf: [{ type: "string" }, { type: "integer", minimum: 1 }] } },
      e: { type: "object", additionalProperties: { type: "integer" } },
      f: { type: "string", pattern: "^#\\d+$" },
    },
  };
  assert.deepEqual(errs(s, { a: "ok", b: null, c: "k", d: ["s", 2], e: { PORT: 3000 }, f: "#12" }), []);
  assert.deepEqual(errs(s, {}), ['$: falta a chave obrigatória "a"']);
  assert.deepEqual(errs(s, { a: 1 }), ["$.a: esperado string | null, veio integer"]);
  assert.deepEqual(errs(s, { a: "x" }), ["$.a: tamanho mínimo 2"]);
  assert.deepEqual(errs(s, { a: "ok", b: "y" }), ['$.b: valor "y" fora de ["x",null]']);
  assert.deepEqual(errs(s, { a: "ok", c: "j" }), ['$.c: esperado "k", veio "j"']);
  assert.deepEqual(errs(s, { a: "ok", d: [] }), ["$.d: mínimo de 1 item(ns)"]);
  assert.deepEqual(errs(s, { a: "ok", d: [0] }), ["$.d[0]: nenhuma das alternativas (anyOf) aceita 0"]);
  assert.deepEqual(errs(s, { a: "ok", e: { PORT: "3000" } }), ["$.e.PORT: esperado integer, veio string"]);
  assert.deepEqual(errs(s, { a: "ok", f: "12" }), ['$.f: "12" não casa com /^#\\d+$/']);
  assert.deepEqual(errs(s, { a: "ok", z: 1 }), ['$.z: chave não prevista no schema: "z"']);
  assert.throws(() => validate({ oneOf: [] }, 1), /não suportada/);
});

test("schema: o config.schema.json só usa palavras-chave do validador e aceita o config deste repo", () => {
  const schema = JSON.parse(readFileSync(resolve(import.meta.dirname, "../templates/harness/config.schema.json"), "utf8"));
  assert.deepEqual(errs(schema, {}), []);
  assert.deepEqual(errs(schema, JSON.parse(readFileSync(resolve(import.meta.dirname, "../.harness/config.json"), "utf8"))), []);
});

test("schema: ui.designSystem é opcional e só aceita theme, registry, version e references", () => {
  const schema = JSON.parse(readFileSync(resolve(import.meta.dirname, "../templates/harness/config.schema.json"), "utf8"));
  const ds = { theme: "@acme/ui-theme", registry: "@acme", version: "1.2.0", references: ["docs/design/home-360.png", "https://example.com/desktop.png"] };
  assert.deepEqual(errs(schema, { ui: {} }), []);
  assert.deepEqual(errs(schema, { ui: { designSystem: ds } }), []);
  assert.deepEqual(errs(schema, { ui: { designSystem: { registry: "owner/repo" } } }), []);
  assert.deepEqual(errs(schema, { ui: { designSystem: { tema: "x" } } }), ['$.ui.designSystem.tema: chave não prevista no schema: "tema"']);
  assert.deepEqual(errs(schema, { ui: { designSystem: { references: "print.png" } } }), ["$.ui.designSystem.references: esperado array, veio string"]);
});

test("doctor: valida o .harness/config.json contra o schema", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  assert.match(harness(d, "doctor", "--offline").stdout, /✓ \.harness\/config\.json segue o schema/);
  const f = join(d, ".harness/config.json");
  writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), branches: { integracao: "develop" } }));
  assert.match(harness(d, "doctor", "--offline").stdout, /✗ \.harness\/config\.json segue o schema.*\$\.branches\.integracao: chave não prevista/);
});

// ---------- distribuição por sync (#5) ----------

function syncRepo(distribution = { mode: "sync", plugins: ["flow", "sdd"] }, extra = {}) {
  const d = repo();
  mkdirSync(join(d, ".harness"), { recursive: true });
  writeFileSync(join(d, ".harness/config.json"), JSON.stringify({ distribution, ...extra }));
  return d;
}
const walkFiles = (dir) => (existsSync(dir) ? execFileSync("find", [dir, "-type", "f"], { encoding: "utf8" }).trim().split("\n").filter(Boolean) : []);

test("sync: copia os templates, sem rodar modelo de teste, e nenhuma referência das skills fica quebrada", () => {
  const d = syncRepo({ mode: "sync", plugins: ["flow", "stack", "monorepo"] }, { conventions: {} });
  writeFileSync(join(d, "package.json"), JSON.stringify({ dependencies: { next: "15.0.0" } }));
  assert.equal(harness(d, "init", "--yes").status, 0);
  const tpl = join(d, ".harness/plugins/stack/templates");
  assert.ok(existsSync(join(tpl, "eslint/next-layers.mjs")));
  assert.ok(existsSync(join(tpl, "nest/route-order.spec.ts.txt")));
  assert.ok(!existsSync(join(tpl, "nest/route-order.spec.ts")), "o runner do projeto varreria o modelo");
  assert.ok(existsSync(join(d, ".harness/plugins/monorepo/templates/biome/biome.json.txt")));
  assert.ok(!existsSync(join(d, ".harness/plugins/monorepo/templates/biome/biome.json")), "segundo biome.json de raiz aborta o biome check .");
  assert.notEqual(statSync(join(d, ".harness/plugins/monorepo/templates/deploy/deploy.sh")).mode & 0o111, 0);
  const skills = walkFiles(join(d, ".claude/skills")).filter((f) => f.endsWith(".md"));
  const text = skills.map((f) => readFileSync(f, "utf8")).join("\n");
  assert.doesNotMatch(text, /\.\.\/templates\/|`plugins\/\w+\/templates\//);
  const refs = [...text.matchAll(/\.harness\/plugins\/\w+\/templates\/[\w./-]*\w/g)].map((m) => m[0]);
  assert.ok(refs.some((r) => r.endsWith("next-layers.mjs")));
  for (const r of refs) assert.ok(existsSync(join(d, r)), `referência quebrada: ${r}`);
  assert.doesNotMatch(text, /(\.\.\/){2,}references\//);
  const shared = [...text.matchAll(/\.harness\/plugins\/\w+\/references\/[\w./-]*\w/g)].map((m) => m[0]);
  assert.ok(shared.some((r) => r.endsWith("constants.md")));
  for (const r of shared) assert.ok(existsSync(join(d, r)), `referência quebrada: ${r}`);
  const agent = harness(d, "agent");
  assert.notEqual(agent.status, 0);
  assert.match(agent.stderr, /ainda não funciona no modo sync/);
  const doctor = harness(d, "doctor", "--offline").stdout;
  assert.match(doctor, /\(\/gates\)/);
  assert.doesNotMatch(doctor, /\/flow:gates|stack:nextjs/);
});

test("sync: gera os arquivos de cada ferramenta, sem CLAUDE_PLUGIN_ROOT nem prefixo de plugin, e é idempotente", () => {
  const d = syncRepo();
  const r = harness(d, "init", "--yes");
  assert.equal(r.status, 0, r.stderr);
  for (const f of [".claude/skills/ship/SKILL.md", ".claude/skills/pr-watch/SKILL.md", ".claude/skills/spec/SKILL.md", ".claude/agents/code-reviewer.md", ".opencode/agents/evaluator.md", ".opencode/plugins/harness-guard.js", ".harness/plugins/flow/scripts/forge.mjs", ".harness/plugins/flow/bin/forge", ".harness/plugins/sdd/scripts/contract-check.mjs", ".harness/manifest.json", "opencode.json"]) {
    assert.ok(existsSync(join(d, f)), f);
  }
  assert.match(readFileSync(join(d, ".claude/skills/ship/SKILL.md"), "utf8"), /^---\nname: ship\ndescription: [^\n]*\nargument-hint: [^\n]*\ndisable-model-invocation: true\n---/);
  assert.doesNotMatch(readFileSync(join(d, ".claude/skills/pr-watch/SKILL.md"), "utf8"), /disable-model-invocation/, "skill segue invocável pelo modelo");
  const generated = [...walkFiles(join(d, ".claude")), ...walkFiles(join(d, ".opencode"))].filter((f) => !f.endsWith("settings.json"));
  for (const f of generated) {
    const t = readFileSync(f, "utf8");
    assert.doesNotMatch(t, /CLAUDE_PLUGIN_ROOT/, f);
    assert.doesNotMatch(t, /(^|[\s`(])\/?(flow|sdd):[a-z]/m, f);
  }
  assert.match(readFileSync(join(d, ".claude/skills/evaluate/SKILL.md"), "utf8"), /\.harness\/plugins\/sdd\/scripts\/contract-check\.mjs/);
  const cmd = readFileSync(join(d, ".opencode/commands/ship.md"), "utf8");
  assert.match(cmd, /^---\ndescription: ".+"\n---\n/, "command do OpenCode só com description");
  for (const f of readdirSync(join(d, ".opencode/commands"))) assert.doesNotMatch(readFileSync(join(d, ".opencode/commands", f), "utf8"), /!`/, `${f}: bloco !\` roda fora do guard`);
  assert.doesNotMatch(cmd, /disable-model-invocation|^name:/m);
  assert.match(readFileSync(join(d, ".opencode/agents/context-reader.md"), "utf8"), /mode: subagent\npermission:\n  edit: deny\n  bash: deny/);
  const s = JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8"));
  assert.equal(s.enabledPlugins, undefined);
  assert.equal(s.extraKnownMarketplaces, undefined);
  assert.match(s.hooks.PreToolUse[0].hooks[0].command, /\$CLAUDE_PROJECT_DIR\/\.harness\/plugins\/flow\/scripts\/hooks\.mjs" guard/);
  assert.equal(JSON.parse(readFileSync(join(d, "opencode.json"), "utf8")).permission.bash["git push --force*"], "deny");
  assert.match(readFileSync(join(d, "AGENTS.md"), "utf8"), /ficam versionados neste repo pelo `harness sync`/);
  assert.doesNotMatch(readFileSync(join(d, "AGENTS.md"), "utf8"), /\/flow:start/);
  const again = harness(d, "sync", "--yes");
  assert.match(again.stdout, /nada a mudar/);
  assert.doesNotMatch(again.stdout, /harness {3}\d/);
});

test("sync: arquivo do projeto nunca é sobrescrito; editado à mão fica e o doctor acusa; fora do perfil é apagado", () => {
  const d = syncRepo({ mode: "sync", plugins: ["flow", "sdd"] }, { hooks: { guard: true } });
  mkdirSync(join(d, ".claude/skills/ship"), { recursive: true });
  writeFileSync(join(d, ".claude/skills/ship/SKILL.md"), "# o ship do projeto\n");
  mkdirSync(join(d, ".claude/commands"), { recursive: true });
  writeFileSync(join(d, ".claude/commands/scaffold-feature.md"), "# do projeto\n");
  mkdirSync(join(d, ".claude"), { recursive: true });
  writeFileSync(join(d, ".claude/settings.json"), JSON.stringify({ permissions: { allow: ["Bash(bun:*)"] }, hooks: { Stop: [{ hooks: [{ type: "command", command: "echo projeto" }] }] }, enabledPlugins: { "flow@agent-harness": true, "outro@x": true } }));
  let r = harness(d, "init", "--yes");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /aviso: \.claude\/skills\/ship\/SKILL\.md é do projeto: não sobrescrito/);
  assert.equal(readFileSync(join(d, ".claude/skills/ship/SKILL.md"), "utf8"), "# o ship do projeto\n");
  assert.equal(readFileSync(join(d, ".claude/commands/scaffold-feature.md"), "utf8"), "# do projeto\n");
  const s = JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8"));
  assert.ok(s.permissions.allow.includes("Bash(bun:*)"));
  assert.deepEqual(s.enabledPlugins, { "outro@x": true });
  assert.equal(s.hooks.Stop.length, 2, "hook do projeto no mesmo evento fica");
  assert.equal(JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8")).hooks.Stop.filter((e) => JSON.stringify(e).includes("hooks.mjs")).length, 1);

  // editado à mão: o sync não sobrescreve e o doctor acusa
  writeFileSync(join(d, ".claude/skills/pr/SKILL.md"), "editado\n");
  r = harness(d, "sync", "--yes");
  assert.match(r.stdout, /aviso: \.claude\/skills\/pr\/SKILL\.md foi editado à mão/);
  assert.equal(readFileSync(join(d, ".claude/skills/pr/SKILL.md"), "utf8"), "editado\n");
  const doc = spawnSync(process.execPath, [HARNESS, "doctor", "--offline"], { cwd: d, encoding: "utf8" });
  assert.match(doc.stdout, /✗ cópia do harness sem edição à mão — editados: \.claude\/skills\/pr\/SKILL\.md/);
  assert.doesNotMatch(doc.stdout, /plugin flow@agent-harness/);

  // sdd sai do perfil: os arquivos dele somem, menos o editado
  writeFileSync(join(d, ".claude/skills/spec/SKILL.md"), "mexi\n");
  writeFileSync(join(d, ".harness/config.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(d, ".harness/config.json"), "utf8")), distribution: { mode: "sync", plugins: ["flow"] } }));
  r = harness(d, "sync", "--yes");
  assert.equal(existsSync(join(d, ".claude/skills/evaluate/SKILL.md")), false);
  assert.equal(existsSync(join(d, ".harness/plugins/sdd")), false, "pastas vazias também saem");
  assert.equal(existsSync(join(d, ".claude/skills/evaluate")), false);
  assert.equal(readFileSync(join(d, ".claude/skills/spec/SKILL.md"), "utf8"), "mexi\n");
});

test("sync: o guard do OpenCode decide igual ao do Claude Code", async () => {
  const d = syncRepo({ mode: "sync", plugins: ["flow"] });
  assert.equal(harness(d, "init", "--yes").status, 0);
  const claude = (tool_name, tool_input) => {
    const r = spawnSync(process.execPath, [join(d, ".harness/plugins/flow/scripts/hooks.mjs"), "guard"], { cwd: d, encoding: "utf8", input: JSON.stringify({ tool_name, tool_input, cwd: d }) });
    return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : null;
  };
  // Formato que o carregador do OpenCode v2 exige: só o default export, com id e setup.
  const mod = await import(join(d, ".opencode/plugins/harness-guard.js"));
  assert.deepEqual(Object.keys(mod), ["default"]);
  assert.equal(typeof mod.default.id, "string");
  assert.equal(typeof mod.default.setup, "function");
  const hooks = {};
  await mod.default.setup({ location: { directory: d }, tool: { hook: async (n, f) => (hooks[`tool.${n}`] = f) }, shell: { hook: async (n, f) => (hooks[`shell.${n}`] = f) } });
  const opencode = async (tool, input) => {
    try {
      await hooks["tool.execute.before"]({ tool, input });
      return "pass";
    } catch {
      return "block";
    }
  };
  const cases = [
    ["bash", { command: "git push --force origin main" }, "Bash", { command: "git push --force origin main" }],
    ["bash", { command: "git commit --no-verify -m x" }, "Bash", { command: "git commit --no-verify -m x" }],
    ["bash", { command: "forge pr merge 3" }, "Bash", { command: "forge pr merge 3" }],
    ["read", { filePath: join(d, ".env") }, "Read", { file_path: join(d, ".env") }],
    ["bash", { command: "git status" }, "Bash", { command: "git status" }],
  ];
  for (const [ot, oa, ct, ca] of cases) {
    const c = claude(ct, ca);
    const expected = c === "deny" || c === "ask" ? "block" : "pass";
    assert.equal(await opencode(ot, oa), expected, `${ot} ${JSON.stringify(oa)} (claude: ${c})`);
  }
  assert.notEqual(await opencode("subagent", { description: "review", prompt: "Use o checklist de .harness/review.md" }), "block", "prompt que cita caminho não é escrita");
  assert.equal(await opencode("apply_diff", { text: "use .harness/review.md" }), "block", "ferramenta desconhecida continua bloqueada");
  assert.equal(await opencode("patch", { patchText: "*** Update File: opencode.json\n" }), "block", "ferramenta sem equivalente que cita o guard");
  assert.equal(await opencode("patch", { patchText: "*** Update File: src/a.ts\n" }), "pass");
  assert.equal(await opencode("patch", { patchText: "*** Update File: .opencode/agents/evaluator.md\n" }), "block", "toda a pasta .opencode");
  assert.equal(await opencode("patch", { patchText: "*** Update File: .harness/journal/5.md\n" }), "pass", "diário fora da proteção");
  // um `command` a mais não tira a ferramenta de arquivo da regra de arquivo
  assert.equal(await opencode("write", { filePath: join(d, ".opencode/plugins/harness-guard.js"), content: "x", command: "true" }), "block");
  // workdir relativo à sessão; pasta inexistente não vira erro do guard
  mkdirSync(join(d, "sub"));
  assert.equal(await opencode("bash", { command: "git status", workdir: "sub" }), "pass");
  assert.equal(await opencode("bash", { command: "git status", workdir: "nao-existe" }), "pass");
  // o nome da ferramenta de shell não importa: quem tem `command` passa pelo guard
  for (const tool of ["bash", "shell"]) {
    assert.equal(await opencode(tool, { command: "killall harness-teste-inexistente" }), "block", tool);
    assert.equal(await opencode(tool, { command: "git status" }), "pass", tool);
  }
  const event = { env: { PATH: "/usr/bin" } };
  await hooks["shell.create.before"](event);
  assert.equal(event.env.PATH, `${join(d, ".harness/plugins/flow/bin")}:/usr/bin`);
});

test("sync: o guard de infra vale no Claude Code e no OpenCode, e sai junto com o plugin (#26)", async () => {
  const d = syncRepo({ mode: "sync", plugins: ["flow", "infra"] });
  mkdirSync(join(d, ".claude"), { recursive: true });
  const own = { matcher: "Bash", hooks: [{ type: "command", command: "node scripts/hooks.mjs" }] };
  writeFileSync(join(d, ".claude/settings.json"), JSON.stringify({ hooks: { PreToolUse: [own] } }));
  assert.equal(harness(d, "init", "--yes").status, 0);
  assert.equal(harness(d, "sync", "--yes").status, 0);
  const pre = () => JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8")).hooks.PreToolUse;
  const commands = () => pre().flatMap((e) => e.hooks.map((h) => h.command));
  assert.equal(commands().length, 3, "hook do projeto, flow e infra, sem duplicar");
  assert.equal(commands()[0], "node scripts/hooks.mjs");
  // Hook do projeto posto na mesma entrada do harness sobrevive ao sync.
  const f = join(d, ".claude/settings.json");
  const s = JSON.parse(readFileSync(f, "utf8"));
  s.hooks.PreToolUse.at(-1).hooks.push({ type: "command", command: "./meu.sh" });
  writeFileSync(f, JSON.stringify(s));
  assert.equal(harness(d, "sync", "--yes").status, 0);
  assert.equal(commands().filter((c) => c === "./meu.sh").length, 1);
  assert.equal(commands().length, 4);
  // O comando gravado no settings roda como o Claude Code roda: pelo shell, com CLAUDE_PROJECT_DIR.
  const command = "ansible-vault view segredos.yml"; // só o guard de infra trata
  const infra = commands().find((c) => c.includes("/infra/"));
  const r = spawnSync("sh", ["-c", infra], { cwd: d, encoding: "utf8", input: JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: d }), env: { ...process.env, CLAUDE_PROJECT_DIR: d } });
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, /^(ask|deny)$/);

  const load = async (v) => {
    const mod = await import(`${pathToFileURL(join(d, ".opencode/plugins/harness-guard.js")).href}?${v}`);
    let before;
    await mod.default.setup({ location: { directory: d }, tool: { hook: async (_, f) => (before = f) }, shell: { hook: async () => {} } });
    return (c) => before({ tool: "shell", input: { command: c } });
  };
  const withInfra = await load("infra");
  await assert.rejects(withInfra(command), /agent-harness \(infra\)/);
  await assert.rejects(withInfra("git push --force origin main"), /agent-harness: /);
  await withInfra("git status");

  const cfg = JSON.parse(readFileSync(join(d, ".harness/config.json"), "utf8"));
  writeFileSync(join(d, ".harness/config.json"), JSON.stringify({ ...cfg, distribution: { mode: "sync", plugins: ["flow"] } }));
  assert.equal(harness(d, "sync", "--yes").status, 0);
  assert.equal(commands().length, 3);
  assert.ok(!commands().some((c) => c.includes("/infra/")), "sem o plugin, sem o hook");
  await (await load("flow"))(command);
});

test("sync: forge harness-repo lê a origem do manifesto, mesmo com outro marketplace declarado (#26)", () => {
  const d = syncRepo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  const forge = (...a) => spawnSync(process.execPath, [join(d, ".harness/plugins/flow/scripts/forge.mjs"), "harness-repo", ...a], { cwd: d, encoding: "utf8" });
  assert.equal(forge().stdout.trim(), "elvisea/portable-harness");
  const f = join(d, ".claude/settings.json");
  const s = JSON.parse(readFileSync(f, "utf8"));
  writeFileSync(f, JSON.stringify({ ...s, extraKnownMarketplaces: { outro: { source: { source: "github", repo: "acme/outro" } } }, enabledPlugins: { "review@outro": true } }));
  assert.equal(forge().stdout.trim(), "elvisea/portable-harness");
  assert.equal(forge("--plugin", "review").stdout.trim(), "acme/outro", "plugin de overlay segue pelo marketplace dele");
});

test("sync: agent do OpenCode pelas tools (inline, lista ou ausente) e plugin de overlay só avisa", () => {
  const agent = (fm) => opencodeAgent(`---\nname: a\ndescription: >\n  texto\n${fm}model: sonnet\n---\ncorpo\n`);
  assert.match(agent("tools: Read, Grep\n"), /mode: subagent\npermission:\n  edit: deny\n  bash: deny\n---\ncorpo/);
  assert.match(agent("tools:\n  - Read\n  - Bash\n"), /mode: subagent\npermission:\n  edit: deny\n---/);
  assert.doesNotMatch(agent(""), /permission:/, "sem tools: todas, como no Claude");
  assert.match(agent(""), /description: >\n  texto\nmode: subagent/);
  assert.doesNotMatch(agent("tools: Read\n"), /^(name|tools|model):/m);
  const harnessRoot = resolve(import.meta.dirname, "..");
  const dist = distributionFor(harnessRoot, { distribution: { mode: "sync" } }, ["flow", "review@acme", "nao-existe"]);
  assert.deepEqual(dist.plugins, ["flow"]);
  assert.match(dist.warnings[0], /review@acme é de overlay/);
  assert.equal(distributionFor(harnessRoot, {}, ["flow"]), null, "fora do modo sync");
});

test("sync: hooks do git usam a cópia do repo (funcionam com o repo em outro caminho), nomes nativos ganham prefixo, .gitignore com um bloco só", () => {
  const d = syncRepo({ mode: "sync", plugins: ["flow", "qa"] });
  writeFileSync(join(d, ".gitignore"), "node_modules/\n\n# agent-harness\n.claude/worktrees/\n.claude/settings.local.json\n");
  const r = harness(d, "init", "--yes");
  assert.equal(r.status, 0, r.stderr);
  const hook = readFileSync(join(d, ".git/hooks/commit-msg"), "utf8");
  assert.match(hook, /"\$\(git rev-parse --show-toplevel\)\/\.harness\/plugins\/flow\/scripts\/githook\.mjs"/);
  assert.doesNotMatch(hook, new RegExp(resolve(import.meta.dirname, "..").replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")), "sem o caminho do clone do harness");
  const doc = spawnSync(process.execPath, [HARNESS, "doctor", "--offline"], { cwd: d, encoding: "utf8" });
  assert.match(doc.stdout, /✓ git hook commit-msg/);
  // o repo muda de lugar: o hook acha o script pela raiz do checkout
  const moved = join(mkdtempSync(join(tmpdir(), "harness-moved-")), "app");
  execFileSync("mv", [d, moved]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  execFileSync("git", ["add", "-A"], { cwd: moved });
  const bad = spawnSync("git", ["commit", "-q", "-m", "mudanças"], { cwd: moved, encoding: "utf8", env });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /Conventional Commits/);
  assert.equal(spawnSync("git", ["commit", "-q", "-m", "chore(agents): harness sync"], { cwd: moved, encoding: "utf8", env }).status, 0);
  // review (flow) e security (qa) colidem com comandos nativos do Claude Code
  assert.ok(existsSync(join(moved, ".claude/skills/flow-review/SKILL.md")));
  assert.ok(existsSync(join(moved, ".claude/skills/qa-security/SKILL.md")));
  assert.equal(existsSync(join(moved, ".claude/skills/review")), false);
  assert.match(readFileSync(join(moved, ".claude/skills/ship/SKILL.md"), "utf8"), /\/flow-review/);
  const gi = readFileSync(join(moved, ".gitignore"), "utf8");
  assert.equal(gi.match(/# agent-harness/g).length, 1);
  assert.match(gi, /# agent-harness\n\.claude\/worktrees\/\n\.claude\/settings\.local\.json\n\.harness\/state\/\n\.harness\/journal\//);
});

test("sync: resume sem o harness global, comando harness do repo não cai no CLI errado", () => {
  const d = syncRepo({ mode: "sync", plugins: ["flow"] });
  assert.equal(harness(d, "init", "--yes").status, 0);
  execFileSync("git", ["switch", "-q", "-c", "feat/4"], { cwd: d });
  const node = resolve(process.execPath, "..");
  const bin = (name, ...args) => spawnSync(join(d, ".harness/plugins/flow/bin", name), args, { cwd: d, encoding: "utf8", env: { ...process.env, PATH: `${node}:/usr/bin:/bin`, HOME: d } });
  let r = bin("forge", "resume");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /# Retomada: feat\/4 \(issue #4\)/);
  assert.equal(JSON.parse(bin("forge", "resume", "--json").stdout).issue, 4);
  r = bin("harness", "resume");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /# Retomada: feat\/4/);
  r = bin("harness", "sync", "--yes");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /modo sync: rode pelo clone do harness/);
  assert.match(readFileSync(join(d, "AGENTS.md"), "utf8"), /rode `forge resume` ao começar/);
});

test("sync: mantém os caminhos gerados no .prettierignore, sem duplicar; regra do Cursor sem plugins; Biome avisa", () => {
  const d = syncRepo({ mode: "sync", plugins: ["flow"] });
  writeFileSync(join(d, ".prettierrc"), "{}\n");
  writeFileSync(join(d, ".prettierignore"), "dist\n\n# agent-harness\n.claude/skills\n");
  assert.equal(harness(d, "init", "--yes").status, 0);
  const pi = readFileSync(join(d, ".prettierignore"), "utf8");
  assert.equal(pi.match(/\.claude\/skills/g).length, 1);
  assert.equal(pi.match(/# agent-harness/g).length, 1);
  for (const l of [".opencode", ".harness/plugins", ".harness/manifest.json"]) assert.ok(pi.split("\n").includes(l), l);
  assert.doesNotMatch(readFileSync(join(d, ".cursor/rules/agents-canonical.mdc"), "utf8"), /plugins `flow`|install-bin/);
  assert.match(harness(d, "sync", "--yes").stdout, /nada a mudar/);
  // sem Prettier, o arquivo não aparece; com Biome, só aviso
  const b = syncRepo({ mode: "sync", plugins: ["flow"] });
  writeFileSync(join(b, "biome.json"), "{}\n");
  assert.match(harness(b, "init", "--yes").stdout, /aviso: Biome/);
  assert.equal(existsSync(join(b, ".prettierignore")), false);
});

test("sync: o bloco cita o repo de onde o harness veio", () => {
  const block = "<!-- BEGIN:agent-harness — gerado por `harness sync`; edite em github.com/a/velho (templates/AGENTS.block.md), não aqui -->\n\nEste repositório usa o [agent-harness](https://github.com/a/velho). Resto.\n";
  const out = syncBlock(block, ["flow"], new Map(), { full: "b/novo", name: "novo" });
  assert.match(out, /usa o \[novo\]\(https:\/\/github\.com\/b\/novo\)/);
  assert.match(out, /edite em github\.com\/b\/novo \(templates/);
  assert.match(out, /BEGIN:agent-harness/, "o marcador não muda");
  assert.equal(syncBlock(block, ["flow"], new Map()), block, "sem remote, fica como está");
});

test("sync: branch sem a cópia não trava commit; sem o flow, hooks usam o clone; origem vem do package.json", () => {
  const d = syncRepo({ mode: "sync", plugins: ["flow"] });
  assert.equal(harness(d, "init", "--yes").status, 0);
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  // .git/hooks é de todas as branches; esta nasceu antes do sync e não tem a cópia
  rmSync(join(d, ".harness/plugins"), { recursive: true });
  execFileSync("git", ["add", "package.json"], { cwd: d });
  const c = spawnSync("git", ["commit", "-q", "-m", "qualquer coisa"], { cwd: d, encoding: "utf8", env });
  assert.equal(c.status, 0, c.stderr);
  assert.match(c.stderr, /aviso: harness: esta branch ainda não tem/);

  const s = syncRepo({ mode: "sync", plugins: ["sdd"] });
  assert.equal(harness(s, "init", "--yes").status, 0);
  assert.match(readFileSync(join(s, ".git/hooks/commit-msg"), "utf8"), /node '\/[^']*plugins\/flow\/scripts\/githook\.mjs' commit-msg/);

  assert.match(readFileSync(join(d, "AGENTS.md"), "utf8"), /usa o \[portable-harness\]\(https:\/\/github\.com\/elvisea\/portable-harness\)/);
  assert.doesNotMatch(readFileSync(join(d, "AGENTS.md"), "utf8"), /harness install-bin/);
  const p = syncRepo({ mode: "sync", plugins: ["flow", "sdd"] });
  writeFileSync(join(p, "prettier.config.ts"), "export default {}\n");
  assert.equal(harness(p, "init", "--yes").status, 0);
  assert.ok(existsSync(join(p, ".prettierignore")), "qualquer config do Prettier conta");
  assert.ok(existsSync(join(p, ".claude/skills/sdd-loop/SKILL.md")));
  assert.ok(existsSync(join(p, ".claude/skills/flow-debug/SKILL.md")));
});


// Só onde o OpenCode está instalado: o carregador dele é a prova que o teste com contexto falso não dá (#17).
test("sync: o carregador do OpenCode aceita o plugin gerado", (t) => {
  if (spawnSync("opencode", ["--version"], { encoding: "utf8", timeout: 5_000 }).status !== 0) return t.skip("opencode não instalado");
  const d = syncRepo({ mode: "sync", plugins: ["flow"] });
  assert.equal(harness(d, "init", "--yes").status, 0);
  // O serviço carrega o projeto de forma assíncrona: "No plugins found" só é resposta depois disso. Recusado sai com ID `-`.
  spawnSync("opencode", ["debug", "agents"], { cwd: d, encoding: "utf8", timeout: 60_000 });
  const until = Date.now() + 30_000;
  let out = "";
  while (Date.now() < until) {
    out = spawnSync("opencode", ["plugin", "list"], { cwd: d, encoding: "utf8", timeout: 30_000 }).stdout ?? "";
    if (out.includes("harness-guard.js")) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  if (!out.includes("harness-guard.js")) return t.skip("o serviço do OpenCode não carregou o projeto a tempo");
  assert.match(out, /agent-harness\.guard\s+local/, out);
  const cmds = spawnSync("opencode", ["api", "-H", `x-opencode-directory:${d}`, "command.list"], { cwd: d, encoding: "utf8", timeout: 30_000 }).stdout ?? "";
  for (const f of readdirSync(join(d, ".opencode/commands"))) assert.match(cmds, new RegExp(`"name":"${f.slice(0, -3)}"`), `o OpenCode descobre ${f}`);
});

test("ci: deps.auditIgnore troca o Audit pelo JSON filtrado; sem exceções, o comando de sempre", () => {
  const gates = [{ name: "typecheck", cmd: ["pnpm", "run", "typecheck"] }];
  const br = { integration: null, production: "main" };
  const auditIgnore = [{ id: "GHSA-35jh-r3h4-6jhm", reason: "sem alcance", issue: "#9", until: "2026-12-31" }];
  for (const ci of [undefined, {}]) {
    assert.match(renderCi({ pm: { name: "pnpm" }, gates, branches: br, ci, auditIgnore: [] }), /run: pnpm audit --audit-level high --prod\n/);
    const yml = renderCi({ pm: { name: "pnpm" }, gates, branches: br, ci, auditIgnore });
    assert.match(yml, /- name: Audit\n {8}# Exceções de \.harness\/config\.json → deps\.auditIgnore.*\n {8}run: \|\n {10}code=0\n {10}pnpm audit --audit-level high --prod --json > "\$RUNNER_TEMP\/audit\.json" \|\| code=\$\?\n {10}node - "\$RUNNER_TEMP\/audit\.json" "\$code" <<'EOF'\n/);
    assert.match(yml, /const ignore = \[\{"id":"GHSA-35jh-r3h4-6jhm","issue":"#9","until":"2026-12-31","reason":"sem alcance"\}\];/);
    assert.match(yml, /\n {10}EOF\n/);
    assert.doesNotMatch(yml, /(^|\s)pm audit/m, "o pm não existe no runner");
  }
  // yarn 1: no modo JSON não há a máscara de saída (quem decide é o filtro).
  const y1 = renderCi({ pm: { name: "yarn", version: "1.22.22" }, gates, branches: br, auditIgnore });
  assert.match(y1, /yarn audit --groups dependencies --json > "\$RUNNER_TEMP\/audit\.json" \|\| code=\$\?/);
});

test("doctor e ci: exceções do audit vigentes, vencidas e inválidas", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  const f = join(d, ".harness/config.json");
  const base = JSON.parse(readFileSync(f, "utf8"));
  const set = (auditIgnore) => writeFileSync(f, JSON.stringify({ ...base, deps: { ...base.deps, auditIgnore } }));
  set([
    { id: "GHSA-35jh-r3h4-6jhm", reason: "sem alcance", issue: "#9", until: "2999-12-31" },
    { id: "GHSA-xvch-5gv4-984h", reason: "mitigado", issue: 12, until: "2000-01-01" },
  ]);
  const out = harness(d, "doctor", "--offline").stdout;
  assert.match(out, /✓ \.harness\/config\.json segue o schema/);
  assert.match(out, /✓ exceção do audit GHSA-35jh-r3h4-6jhm — até 2999-12-31 · issue #9 · sem alcance/);
  assert.match(out, /✗ exceção do audit GHSA-xvch-5gv4-984h — exceção GHSA-xvch-5gv4-984h venceu em 2000-01-01 \(issue 12\): revise-a/);
  // A vencida entra no CI gerado: lá ela falha com a data do runner.
  const ci = harness(d, "ci");
  assert.equal(ci.status, 0, ci.stderr);
  const yml = harness(d, "ci", "--yes").status === 0 && readFileSync(join(d, ".github/workflows/ci.yml"), "utf8");
  assert.match(yml, /"id":"GHSA-xvch-5gv4-984h","issue":12,"until":"2000-01-01"/);
  set([{ id: "GHSA-35jh-r3h4-6jhm", reason: "sem alcance", until: "2999-12-31" }]);
  assert.match(harness(d, "doctor", "--offline").stdout, /✗ exceção do audit inválida — deps\.auditIgnore\[0\] \(GHSA-35jh-r3h4-6jhm\): falta issue/);
  assert.match(harness(d, "doctor", "--offline").stdout, /✗ \.harness\/config\.json segue o schema.*falta a chave obrigatória "issue"/);
  const bad = harness(d, "ci");
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /exceções do audit inválidas \(deps\.auditIgnore\):\n  deps\.auditIgnore\[0\].*falta issue/);
});

// ---------- conventions ----------
const conventionsProject = (files) => {
  const d = mkdtempSync(join(tmpdir(), "harness-conv-"));
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(join(d, f, ".."), { recursive: true });
    writeFileSync(join(d, f), typeof c === "string" ? c : JSON.stringify(c));
  }
  return d;
};
const byId = (list) => Object.fromEntries(list.map((c) => [c.id, c.adopted]));

test("conventions: monorepo Next + Nest sem nada adotado", async () => {
  const { checkConventions } = await import("../cli/lib/conventions.mjs");
  const d = conventionsProject({
    "package.json": {},
    "apps/web/package.json": { dependencies: { next: "16" } },
    "apps/api/package.json": { dependencies: { "@nestjs/core": "11" } },
    "apps/web/features/auth/view/v.tsx": 'import { Input } from "@/components/ui/input";',
    "biome.json": { linter: { rules: { preset: "recommended" } } },
  });
  assert.deepEqual(byId(checkConventions(d, { stack: { reference: { "next-feature": "apps/web/features/auth" } } })), {
    "biome-levels": false,
    "biome-complexity": false,
    "dup-check": false,
    "next-templates": false,
    "architecture-next": false,
    "next-ui-via-molecules": false,
    "next-reference-levels": false,
    "architecture-nest": false,
  });
});

test("conventions: projeto que adota tudo; warn conta como adotado; off não", async () => {
  const { checkConventions } = await import("../cli/lib/conventions.mjs");
  const biome = (level) => ({ linter: { rules: { complexity: { noExcessiveCognitiveComplexity: { level }, noExcessiveLinesPerFunction: level } } }, overrides: [{ includes: ["apps/web/components/organisms/**"] }] });
  const d = conventionsProject({
    "package.json": { scripts: { "dup:check": "jscpd . --baseline .jscpd-baseline.json --fail-on-new-clones" } },
    "apps/web/package.json": { dependencies: { next: "16" } },
    "apps/web/components/templates/page.tsx": "",
    "apps/web/features/auth/components/atoms/a.tsx": "",
    "biome.json": biome("warn"),
  });
  const cfg = { architecture: { next: { rules: { "elemento-nativo": "error" } } }, stack: { reference: { "next-feature": "apps/web/features/auth" } } };
  assert.ok(checkConventions(d, cfg).every((c) => c.adopted));
  writeFileSync(join(d, "biome.json"), JSON.stringify(biome("off")));
  assert.equal(byId(checkConventions(d, cfg))["biome-complexity"], false);
  assert.ok(!("biome-complexity" in byId(checkConventions(d, { ...cfg, conventions: { ignore: ["biome-complexity"] } }))));
});

test("conventions: gate de duplicação pelo script dup:check, que roda pelos gates.steps; mode off cala (#340)", async () => {
  const { checkConventions, conventionsChecks, dupCheck } = await import("../cli/lib/conventions.mjs");
  const nest = { "apps/api/package.json": { dependencies: { "@nestjs/core": "11" } } };
  const sem = conventionsProject({ "package.json": {}, ...nest });
  const com = conventionsProject({ "package.json": { scripts: { "dup:check": "jscpd ." } }, ...nest });
  const dup = (d, cfg) => byId(checkConventions(d, cfg))["dup-check"];

  assert.equal(dupCheck(sem), "missing");
  assert.equal(dup(sem, {}), false);
  assert.match(conventionsChecks(checkConventions(sem, {})).find((c) => c.name === "aviso: convenção dup-check").detail, /flow 0\.28\.0.*jscpd.*Duplicação/);
  assert.equal(dup(com, {}), true, "sem gates.steps, o gates acha o script sozinho");

  // Com gates.steps, o script só roda se a lista tiver o gate.
  assert.equal(dupCheck(com, { steps: ["lint", "test"] }), "not-in-steps");
  assert.equal(dup(com, { gates: { steps: ["lint", "test"] } }), false);
  assert.match(checkConventions(com, { gates: { steps: ["lint"] } }).find((c) => c.id === "dup-check").fix, /gates\.steps não lista "duplication"/);
  for (const step of ["duplication", "script:dup:check", { name: "duplication", run: ["jscpd", "."] }]) {
    assert.equal(dup(com, { gates: { steps: ["lint", step] } }), true, JSON.stringify(step));
  }

  // mode off é recusa explícita: some da lista; warn e error não mudam nada.
  assert.ok(!("dup-check" in byId(checkConventions(sem, { gates: { duplication: { mode: "off" } } }))));
  assert.equal(dup(sem, { gates: { duplication: { mode: "warn" } } }), false);
  assert.ok(!("dup-check" in byId(checkConventions(sem, { conventions: { ignore: ["dup-check"] } }))));

  // Fora de Next, Nest e Biome não há modelo de dup:check: a convenção não aparece.
  assert.ok(!("dup-check" in byId(checkConventions(conventionsProject({ "package.json": {} }), {}))));
  assert.equal(dup(conventionsProject({ "package.json": {}, "biome.json": {} }), {}), false, "Biome sozinho conta");
});

test("conventions: campos de formulário de components/ui só por molécula em view e organismo; Button direto não acusa (#313, #324)", async () => {
  const { checkConventions, uiPrimitivesInViews } = await import("../cli/lib/conventions.mjs");
  const d = conventionsProject({
    "package.json": {},
    "apps/web/package.json": { dependencies: { next: "16" } },
    "apps/web/features/o/list/view/list-view.tsx": 'import { Button } from "@/components/ui/button";\nimport { Input } from "@/components/ui/input";',
    "apps/web/features/o/list/view/list-view.test.tsx": 'import { Input } from "@/components/ui/input";',
    "apps/web/components/organisms/search.tsx": 'import { Button } from "../ui/button";\nimport { InputOTP } from "@/components/ui/input-otp";',
    "apps/web/components/organisms/menu.tsx": 'import { Card } from "@/components/ui/card";',
    "apps/web/components/organisms/theme-toggle.tsx": 'import { Button } from "@/components/ui/button";',
    "apps/web/components/organisms/notes.tsx": 'import { Textarea } from "@/components/ui/textarea";\nimport { Select, SelectTrigger } from "../ui/select";',
    "apps/web/components/organisms/finder.tsx": 'import { InputGroup, InputGroupInput } from "@/ui/input-group";',
    "apps/web/components/molecules/text-field.tsx": 'import { Input } from "@/components/ui/input";',
    "apps/web/features/o/components/organisms/filter.tsx": 'import type { SelectProps } from "@/components/ui/select";\nimport { type InputProps } from "@/components/ui/input";',
    "apps/web/features/o/components/organisms/toolbar.tsx": 'import { Button, type ButtonProps } from "@/ui/button";',
  });
  assert.deepEqual(uiPrimitivesInViews(d, [join(d, "apps/web")]), {
    total: 8,
    direct: ["apps/web/components/organisms/finder.tsx (input-group)", "apps/web/components/organisms/notes.tsx (textarea, select)", "apps/web/features/o/list/view/list-view.tsx (input)"],
  });
  const conv = checkConventions(d, {}).find((c) => c.id === "next-ui-via-molecules");
  assert.equal(conv.adopted, false);
  assert.match(conv.rule, /^Campos de formulário de components\/ui só por molécula/);
  assert.match(conv.fix, /list-view\.tsx \(input\).*molécula.*design-system\.md § 4 e § 5/);
  // Caso da adoção: organismos só com Button direto, nenhum campo cru.
  const buttons = conventionsProject({
    "package.json": {},
    "apps/web/package.json": { dependencies: { next: "16" } },
    "apps/web/components/organisms/menu.tsx": 'import { Button } from "@/components/ui/button";',
    "apps/web/features/o/components/organisms/form.tsx": 'import { Button } from "../../../../components/ui/button";\nimport { TextField } from "@/components/molecules/form/text-field";',
  });
  assert.equal(byId(checkConventions(buttons, {}))["next-ui-via-molecules"], true);
  const clean = conventionsProject({ "package.json": {}, "apps/web/package.json": { dependencies: { next: "16" } }, "apps/web/components/organisms/menu.tsx": 'import { TextField } from "../molecules/text-field";' });
  assert.equal(byId(checkConventions(clean, {}))["next-ui-via-molecules"], true);
  assert.ok(!("next-ui-via-molecules" in byId(checkConventions(conventionsProject({ "package.json": {}, "apps/web/package.json": { dependencies: { next: "16" } } }), {}))), "sem view nem organismo, sem a convenção");
});

test("conventions: autonomy.roots só com repo que usa o harness (#265)", async () => {
  const { checkConventions } = await import("../cli/lib/conventions.mjs");
  const base = mkdtempSync(join(tmpdir(), "harness-roots-"));
  for (const f of ["app", "web/.git", "web/.harness", "dados", "sem-config/.git"]) mkdirSync(join(base, f), { recursive: true });
  writeFileSync(join(base, "web/.harness/config.json"), "{}");
  const app = join(base, "app");
  const roots = (...r) => byId(checkConventions(app, { autonomy: { roots: r } }));
  assert.deepEqual(roots("../web"), { "autonomy-roots": true });
  assert.deepEqual(roots(join(base, "web")), { "autonomy-roots": true });
  assert.deepEqual(roots("../web", "../dados"), { "autonomy-roots": false });
  assert.deepEqual(roots("../sem-config"), { "autonomy-roots": false });
  assert.deepEqual(roots("../nao-existe"), { "autonomy-roots": false });
  // Sem roots, a regra não aparece; com ignore, também não.
  assert.deepEqual(roots(), {});
  assert.deepEqual(byId(checkConventions(app, {})), {});
  assert.deepEqual(byId(checkConventions(app, { autonomy: { roots: ["../dados"] }, conventions: { ignore: ["autonomy-roots"] } })), {});
});

test("conventions: projeto sem Next, Nest nem Biome não recebe nada; ESLint no Next", async () => {
  const { checkConventions, conventionsNotice } = await import("../cli/lib/conventions.mjs");
  assert.deepEqual(checkConventions(conventionsProject({ "package.json": {} })), []);
  assert.deepEqual(conventionsNotice([]), []);
  const d = conventionsProject({ "package.json": { dependencies: { next: "16" } }, "eslint.config.mjs": "export default []", "src/components/templates/p.tsx": "" });
  const list = checkConventions(d);
  assert.deepEqual(byId(list), { "dup-check": false, "eslint-limits": false, "next-templates": true, "architecture-next": false });
  assert.match(conventionsNotice(list).join("\n"), /limites por função no ESLint \(stack 0\.14\.0, eslint-limits\)/);
});

test("conventions: FROM node só com a major é aviso; versão exata, digest e ARG não (#277)", async () => {
  const { checkConventions, nodeImages } = await import("../cli/lib/conventions.mjs");
  const d = conventionsProject({
    "package.json": {},
    Dockerfile: "FROM node:24.22.1-alpine3.24 AS build\nFROM node:24-alpine\n",
    "apps/api/package.json": {},
    "apps/api/Dockerfile": "FROM --platform=linux/amd64 node AS base\nFROM node:lts@sha256:abc123\nARG V\nFROM node:${V}-alpine\nFROM nodejs-x:1\n",
  });
  assert.deepEqual(nodeImages(d), { total: 4, floating: ["Dockerfile (node:24-alpine)", "apps/api/Dockerfile (node)"] });
  const [conv] = checkConventions(d).filter((c) => c.id === "node-image-pinned");
  assert.equal(conv.adopted, false);
  assert.match(conv.fix, /Dockerfile \(node:24-alpine\)/);
  const pinned = conventionsProject({ "package.json": {}, Dockerfile: "FROM node:24.22.1-alpine3.24\n" });
  assert.equal(byId(checkConventions(pinned))["node-image-pinned"], true);
  assert.ok(!("node-image-pinned" in byId(checkConventions(conventionsProject({ "package.json": {}, Dockerfile: "FROM oven/bun:1.3-alpine\n" })))));
});

test("conventions: repository Nest com runInTransaction próprio é aviso; herdado da base não (#291)", async () => {
  const { checkConventions, nestRepositories } = await import("../cli/lib/conventions.mjs");
  const repo = "apps/api/src/modules/orders/repositories";
  const d = conventionsProject({
    "package.json": {},
    "apps/api/package.json": { dependencies: { "@nestjs/core": "11" } },
    [`${repo}/order.repository.ts`]: "export class OrderRepository {\n  runInTransaction<T>(fn) {\n    return this.prisma.$transaction(fn);\n  }\n}\n",
    [`${repo}/line.repository.ts`]: "export class LineRepository extends PrismaRepository {\n  async runInTransaction(fn) { return fn(); }\n}\n",
    [`${repo}/customer.repository.ts`]: "export class CustomerRepository extends PrismaRepository {}\n",
    [`${repo}/order.repository.interface.ts`]: "export interface IOrderRepository {\n  runInTransaction<T>(fn): Promise<T>;\n}\n",
    [`${repo}/order.repository.spec.ts`]: "  runInTransaction(fn) {}\n",
    "apps/api/src/modules/orders/services/create-order.service.ts": "    const row = await this.orders.runInTransaction(async (tx) => 1);\n",
    "apps/api/src/common/database/prisma.repository.ts": "export abstract class PrismaRepository {\n  runInTransaction<T>(fn) {}\n}\n",
  });
  assert.deepEqual(nestRepositories(d, [join(d, "apps/api")]), { total: 3, own: [`${repo}/line.repository.ts`, `${repo}/order.repository.ts`].sort() });
  const [conv] = checkConventions(d).filter((c) => c.id === "nest-base-transaction");
  assert.equal(conv.adopted, false);
  assert.match(conv.fix, /order\.repository\.ts.*PrismaRepository/);
  for (const f of ["order", "line"]) writeFileSync(join(d, repo, `${f}.repository.ts`), "export class X extends PrismaRepository {}\n");
  assert.equal(byId(checkConventions(d))["nest-base-transaction"], true);
  assert.ok(!("nest-base-transaction" in byId(checkConventions(d, { conventions: { ignore: ["nest-base-transaction"] } }))));
  // Sem repository, a regra não aparece.
  const empty = conventionsProject({ "package.json": { dependencies: { "@nestjs/core": "11" } } });
  assert.ok(!("nest-base-transaction" in byId(checkConventions(empty))));
});

test("conventions: modelo falso de IA sem a trava AI_EVAL_ENV é aviso (#297)", async () => {
  const { aiFakeGuard, checkConventions } = await import("../cli/lib/conventions.mjs");
  const mod = "apps/api/src/common/ai/ai-models.module.ts";
  const d = conventionsProject({
    "package.json": {},
    "apps/api/package.json": { dependencies: { "@nestjs/core": "12.6.3", ai: "7.0.184" } },
    [mod]: 'const script = config.get("AI_FAKE_SCRIPT");\n',
    "apps/api/src/common/ai/ai-models.module.spec.ts": 'process.env.AI_EVAL_ENV = "1";\n',
  });
  // A trava citada só no teste não conta.
  assert.deepEqual(aiFakeGuard(d), { total: 1, unguarded: [mod] });
  const [conv] = checkConventions(d).filter((c) => c.id === "ai-fake-guarded");
  assert.equal(conv.adopted, false);
  assert.match(conv.fix, /ai-models\.module\.ts: AI_FAKE_SCRIPT só com AI_EVAL_ENV=1/);
  // Menção solta (comentário, sem NODE_ENV nem production) não é trava.
  writeFileSync(join(d, "apps/api/src/notes.ts"), "// TODO: AI_EVAL_ENV\n");
  assert.deepEqual(aiFakeGuard(d).unguarded, [mod]);
  writeFileSync(join(d, "apps/api/src/env.schema.ts"), 'export const lock = (e) => e.AI_EVAL_ENV === "1" && e.NODE_ENV !== "production";\n');
  assert.equal(byId(checkConventions(d))["ai-fake-guarded"], true);
  assert.ok(!("ai-fake-guarded" in byId(checkConventions(d, { conventions: { ignore: ["ai-fake-guarded"] } }))));
  // Trava num pacote compartilhado: falso positivo conhecido, documentado no fix (conventions.ignore).
  const lock = 'export const lock = (e) => e.AI_EVAL_ENV === "1" && e.NODE_ENV !== "production";\n';
  const shared = conventionsProject({
    "package.json": { workspaces: ["libs/*"] },
    "apps/api/package.json": { dependencies: { "@nestjs/core": "12.6.3" } },
    [mod]: 'config.get("AI_FAKE_SCRIPT");\n',
    "libs/config/package.json": {},
    "libs/config/src/env.schema.ts": lock,
  });
  assert.deepEqual(aiFakeGuard(shared).unguarded, [mod]);
  assert.match(checkConventions(shared).find((c) => c.id === "ai-fake-guarded").fix, /outro pacote ou fora de src.*conventions\.ignore/);
  // Dois pacotes com o fake: só o sem trava aparece.
  const two = conventionsProject({
    "package.json": {},
    "apps/api/package.json": {},
    [mod]: 'config.get("AI_FAKE_SCRIPT");\n',
    "apps/api/src/env.schema.ts": lock,
    "apps/worker/package.json": {},
    "apps/worker/src/ai.module.ts": 'config.get("AI_FAKE_SCRIPT");\n',
  });
  assert.deepEqual(aiFakeGuard(two), { total: 2, unguarded: ["apps/worker/src/ai.module.ts"] });
  // Sem modelo falso, a regra não aparece.
  const plain = conventionsProject({ "package.json": { dependencies: { ai: "7.0.184" } }, "src/ai.models.ts": "export {};\n" });
  assert.ok(!("ai-fake-guarded" in byId(checkConventions(plain))));
});

test("conventions: guard de rate limit próprio em app Nest sem @nestjs/throttler é aviso (#289)", async () => {
  const { checkConventions, ownThrottlers } = await import("../cli/lib/conventions.mjs");
  const infra = "apps/api/src/infra/throttling";
  const d = conventionsProject({
    "package.json": {},
    "apps/api/package.json": { dependencies: { "@nestjs/core": "12.6.3" } },
    [`${infra}/rate-limit.guard.ts`]: "export class RateLimitGuard {}\n",
    [`${infra}/rate-limit.store.ts`]: "export class RateLimitStore {}\n",
    "apps/api/src/auth/login-throttle.guard.ts": "export class LoginThrottleGuard {}\n",
    "apps/api/src/auth/auth.guard.ts": "export class AuthGuard {}\n",
    "apps/api/src/auth/accelerate.guard.ts": "export class AccelerateGuard {}\n",
  });
  assert.deepEqual(ownThrottlers(d, [join(d, "apps/api")]), ["apps/api/src/auth/login-throttle.guard.ts", `${infra}/rate-limit.guard.ts`]);
  const [conv] = checkConventions(d).filter((c) => c.id === "nest-framework-throttler");
  assert.equal(conv.adopted, false);
  assert.match(conv.fix, /rate-limit\.guard\.ts.*@nestjs\/throttler/);
  assert.ok(!("nest-framework-throttler" in byId(checkConventions(d, { conventions: { ignore: ["nest-framework-throttler"] } }))));
  // Com @nestjs/throttler na app ou na raiz, o guard é extensão do pacote: a regra não aparece.
  writeFileSync(join(d, "apps/api/package.json"), JSON.stringify({ dependencies: { "@nestjs/core": "12.6.3", "@nestjs/throttler": "6.8.0" } }));
  assert.ok(!("nest-framework-throttler" in byId(checkConventions(d))));
  const rootDep = conventionsProject({
    "package.json": { devDependencies: { "@nestjs/throttler": "6.8.0" } },
    "apps/api/package.json": { dependencies: { "@nestjs/core": "12.6.3" } },
    "apps/api/src/throttler.guard.ts": "",
  });
  assert.deepEqual(ownThrottlers(rootDep, [join(rootDep, "apps/api")]), []);
  // App Nest em packages/* e app na raiz também são varridas.
  const pkg = conventionsProject({
    "package.json": { dependencies: { "@nestjs/core": "12.6.3" } },
    "src/rate-limiter.guard.ts": "",
    "packages/api/package.json": { dependencies: { "@nestjs/core": "12.6.3" } },
    "packages/api/src/throttling.guard.ts": "",
    "packages/ui/package.json": {},
    "packages/ui/src/rate-limit.guard.ts": "",
  });
  assert.deepEqual(ownThrottlers(pkg), ["packages/api/src/throttling.guard.ts", "src/rate-limiter.guard.ts"]);
  assert.equal(byId(checkConventions(pkg))["nest-framework-throttler"], false);
  // @nestjs/throttler num pacote compartilhado vale para o projeto: o guard da doc (atrás de proxy) não é acusado.
  const shared = conventionsProject({
    "package.json": { workspaces: ["libs/*"] },
    "apps/api/package.json": { dependencies: { "@nestjs/core": "12.6.3" } },
    "apps/api/src/common/custom-throttler-behind-proxy.guard.ts": "export class ThrottlerBehindProxyGuard extends ThrottlerGuard {}\n",
    "libs/seguranca/package.json": { dependencies: { "@nestjs/throttler": "6.8.0" } },
  });
  assert.deepEqual(ownThrottlers(shared), []);
  assert.ok(!("nest-framework-throttler" in byId(checkConventions(shared))));
  // Sem Nest, não olha.
  const plain = conventionsProject({ "package.json": {}, "src/rate-limit.guard.ts": "" });
  assert.ok(!("nest-framework-throttler" in byId(checkConventions(plain))));
});

test("conventions: pacote em Experimentar exige versão exata e ignore de minor (e patch em 0.0.x) no bot (#298)", async () => {
  const { checkConventions, experimentalDeps } = await import("../cli/lib/conventions.mjs");
  const d = conventionsProject({
    "package.json": {},
    "apps/api/package.json": { dependencies: { "@nestjs/core": "12.6.3", "@nestjs/ai": "^0.0.2", "@nestjs/workflows": "0.3.1" } },
  });
  const deps = { ignoreMajors: [{ name: "@nestjs/workflows", reason: "0.x em Experimentar", issue: "#7", updateTypes: ["minor"] }] };
  assert.deepEqual(experimentalDeps(d, [join(d, "apps/api")], deps), [
    { name: "@nestjs/ai", app: "apps/api", version: "^0.0.2", missing: ["versão exata (sem ^, ~ nem range)", "ignore de minor e patch no bot"] },
    { name: "@nestjs/workflows", app: "apps/api", version: "0.3.1", missing: [] },
  ]);
  const [conv] = checkConventions(d, { deps }).filter((c) => c.id === "experimental-deps-guarded");
  assert.equal(conv.adopted, false);
  assert.match(conv.fix, /@nestjs\/ai \^0\.0\.2 \(apps\/api\): versão exata \(sem \^, ~ nem range\), ignore de minor e patch no bot/);
  assert.doesNotMatch(conv.fix, /@nestjs\/workflows/);
  // packages/* e workspaces declarados também entram; entradas repetidas somam os tipos.
  const ws = conventionsProject({
    "package.json": { workspaces: ["libs/*"] },
    "packages/ia/package.json": { dependencies: { "@nestjs/mcp": "0.0.5" } },
    "libs/agentes/package.json": { devDependencies: { "@nestjs/ai": "0.0.2" } },
    "libs/peer/package.json": { peerDependencies: { "@nestjs/resilience": "^0.0.3" } },
  });
  const twice = { deps: { ignoreMajors: ["@nestjs/mcp", "@nestjs/ai"].flatMap((name) => [{ name, reason: "r", issue: "#1", updateTypes: ["minor"] }, { name, reason: "r", issue: "#1", updateTypes: ["patch"] }]) } };
  assert.equal(byId(checkConventions(ws, twice))["experimental-deps-guarded"], true);
  const [half] = checkConventions(ws, { deps: { ignoreMajors: [{ name: "@nestjs/mcp", reason: "r", updateTypes: ["minor"] }] } }).filter((c) => c.id === "experimental-deps-guarded");
  assert.match(half.fix, /@nestjs\/mcp 0\.0\.5 \(packages\/ia\): ignore de patch no bot/);
  assert.match(half.fix, /@nestjs\/ai 0\.0\.2 \(libs\/agentes\): ignore de minor e patch no bot/);
  assert.doesNotMatch(half.fix, /resilience/); // peerDependencies fica de fora
  // Experimentar ≥ 1.0 (MCP v2, menos de 6 meses de estável): só a versão exata, sem ignore no bot (#294).
  const mcp = conventionsProject({ "package.json": { dependencies: { "@modelcontextprotocol/server": "^2.4.0", "@modelcontextprotocol/node": "2.1.2" } } });
  assert.deepEqual(experimentalDeps(mcp, [mcp]), [
    { name: "@modelcontextprotocol/node", app: ".", version: "2.1.2", missing: [] },
    { name: "@modelcontextprotocol/server", app: ".", version: "^2.4.0", missing: ["versão exata (sem ^, ~ nem range)"] },
  ]);
  // Versão exata e ignore com minor e patch: adotada.
  writeFileSync(join(d, "apps/api/package.json"), JSON.stringify({ dependencies: { "@nestjs/ai": "0.0.2" } }));
  const ok = { deps: { ignoreMajors: [{ name: "@nestjs/ai", reason: "0.0.x em Experimentar", issue: "#8", updateTypes: ["patch", "minor"] }] } };
  assert.equal(byId(checkConventions(d, ok))["experimental-deps-guarded"], true);
  // Sem pacote em Experimentar, a regra não aparece; conventions.ignore a cala.
  assert.ok(!("experimental-deps-guarded" in byId(checkConventions(conventionsProject({ "package.json": { dependencies: { ai: "^7.0.0" } } })))));
  assert.ok(!("experimental-deps-guarded" in byId(checkConventions(d, { conventions: { ignore: ["experimental-deps-guarded"] } }))));
});

test("conventions: apps como arquivo, pasta sem package.json e arquivo que é pasta não derrubam", async () => {
  const { checkConventions } = await import("../cli/lib/conventions.mjs");
  assert.deepEqual(checkConventions(conventionsProject({ "package.json": {}, apps: "não é pasta" })), []);
  assert.deepEqual(checkConventions(conventionsProject({ "package.json": {}, "apps/docs/README.md": "x", "apps/leia.txt": "x" })), []);
  assert.deepEqual(checkConventions(conventionsProject({ "package.json": {}, "biome.json/x": "x", "apps/web/package.json/x": "x" })), []);
});

test("conventions: biome.json inválido não vira aviso de Biome nem de ESLint; JSONC é lido", async () => {
  const { checkConventions } = await import("../cli/lib/conventions.mjs");
  const next = { "package.json": { dependencies: { next: "16" } }, "src/components/templates/p.tsx": "", "eslint.config.mjs": "export default []" };
  const invalid = byId(checkConventions(conventionsProject({ ...next, "biome.json": "{ quebrado" })));
  assert.deepEqual(invalid, { "dup-check": false, "next-templates": true, "architecture-next": false });
  const jsonc = conventionsProject({ ...next, "biome.jsonc": '// components/organisms só no comentário\n{ "linter": {} }' });
  assert.equal(byId(checkConventions(jsonc))["biome-levels"], false);
});

test("conventions: Biome em app e em overrides; ESLint julga cada app Next; ignore em string", async () => {
  const { checkConventions } = await import("../cli/lib/conventions.mjs");
  const limits = { complexity: { noExcessiveCognitiveComplexity: "warn", noExcessiveLinesPerFunction: "warn" } };
  const web = { "apps/web/package.json": { dependencies: { next: "16" } } };
  const inApp = conventionsProject({ "package.json": {}, ...web, "apps/web/biome.json": { linter: { rules: limits } } });
  assert.equal(byId(checkConventions(inApp))["biome-complexity"], true);
  const inOverride = conventionsProject({ "package.json": {}, ...web, "biome.json": { overrides: [{ linter: { rules: limits } }] } });
  assert.equal(byId(checkConventions(inOverride))["biome-complexity"], true);
  assert.ok(!("biome-complexity" in byId(checkConventions(inOverride, { conventions: { ignore: "biome-complexity" } }))));

  const two = conventionsProject({
    "package.json": {},
    ...web,
    "apps/admin/package.json": { dependencies: { next: "16" } },
    "apps/web/eslint.config.cjs": "nextLimits()",
    "apps/admin/eslint.config.mts": "export default []",
  });
  assert.equal(byId(checkConventions(two))["eslint-limits"], false);
  writeFileSync(join(two, "apps/admin/eslint.config.mts"), "nextLimits()");
  assert.equal(byId(checkConventions(two))["eslint-limits"], true);
});

test("doctor e sync avisam sobre convenção sem reprovar", () => {
  const d = conventionsProject({ "package.json": { dependencies: { next: "16" } }, ".harness/config.json": {} });
  execFileSync("git", ["init", "-q"], { cwd: d });
  const doctor = harness(d, "doctor", "--offline");
  assert.match(doctor.stdout, /✗ aviso: convenção next-templates — página montada por components\/templates/);
  assert.match(doctor.stdout, /✓ convenções adotadas — 0 de 3/);
  const sync = harness(d, "sync");
  assert.equal(sync.status, 0, sync.stderr);
  assert.match(sync.stdout, /Regras canônicas que o projeto ainda não adota/);
  writeFileSync(join(d, ".harness/config.json"), JSON.stringify({ conventions: { ignore: ["next-templates", "architecture-next", "dup-check"] } }));
  assert.doesNotMatch(harness(d, "sync").stdout, /Regras canônicas/);
});

test("notInstalledHere: plugin declarado sem instalação para a pasta (projectPath antigo)", () => {
  const declared = { "flow@agent-harness": true, "sdd@agent-harness": true, "qa@agent-harness": false, "stack@agent-harness": true };
  const file = { plugins: {
    "flow@agent-harness": [{ scope: "project", projectPath: "/p/antigo" }],
    "sdd@agent-harness": [{ scope: "project", projectPath: "/p/novo/" }],
    "stack@agent-harness": [{ scope: "user" }],
  } };
  assert.deepEqual(notInstalledHere(declared, file, ["/p/novo"]), ["flow@agent-harness"]);
  assert.deepEqual(notInstalledHere(declared, file, ["/p/novo", "/p/antigo"]), []);
  assert.equal(notInstalledHere(declared, null, ["/p/novo"]), null);
  assert.equal(notInstalledHere(declared, { plugins: [] }, ["/p/novo"]), null);
  assert.deepEqual(notInstalledHere({ "flow@agent-harness": true }, { plugins: { "flow@agent-harness": { scope: "user" } } }, ["/p"]), ["flow@agent-harness"]);
});

test("sync: settings em dia mas plugin sem instalação na pasta não diz \"tudo em dia\"", () => {
  const d = repo();
  const home = mkdtempSync(join(tmpdir(), "harness-home-"));
  const sync = (...args) => spawnSync(process.execPath, [HARNESS, "sync", ...args], { cwd: d, encoding: "utf8", env: { ...process.env, HOME: home } });
  assert.equal(harness(d, "init", "--yes").status, 0);
  const declared = Object.keys(JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8")).enabledPlugins ?? {});
  assert.ok(declared.length > 0);
  mkdirSync(join(home, ".claude/plugins"), { recursive: true });
  const write = (projectPath) => writeFileSync(join(home, ".claude/plugins/installed_plugins.json"), JSON.stringify({ version: 2, plugins: Object.fromEntries(declared.map((id) => [id, [{ scope: "project", installPath: "/x", projectPath }]])) }));
  // Instalação presa ao caminho antigo (pasta movida).
  write("/home/x/pasta-antiga");
  const moved = sync("--yes");
  assert.equal(moved.status, 0, moved.stderr);
  assert.doesNotMatch(moved.stdout, /tudo em dia/);
  assert.match(moved.stdout, /nada a mudar nos arquivos/);
  assert.match(moved.stdout, /sem instalação para esta pasta: .*flow@agent-harness/);
  assert.match(moved.stdout, /harness plugins --install/);
  assert.match(sync().stdout, /sem instalação para esta pasta/); // também no plano, sem --yes
  // Instalado para a pasta atual: volta o "tudo em dia".
  write(d);
  const ok = sync("--yes");
  assert.match(ok.stdout, /nada a mudar: tudo em dia/);
  assert.doesNotMatch(ok.stdout, /sem instalação/);
  // Sem installed_plugins.json (máquina sem Claude Code): não afirma nada.
  rmSync(join(home, ".claude/plugins/installed_plugins.json"));
  assert.doesNotMatch(sync("--yes").stdout, /sem instalação/);
});

test("staleRules: rule copiada de modelo que mudou vira aviso; paths e espaços não contam", () => {
  const H = resolve(import.meta.dirname, "..");
  const d = mkdtempSync(join(tmpdir(), "harness-rules-"));
  mkdirSync(join(d, ".claude/rules"), { recursive: true });
  const tpl = readFileSync(join(H, "plugins/stack/templates/rules/prisma.md"), "utf8");
  // Mesma rule com paths do projeto e espaço no fim da linha: em dia.
  writeFileSync(join(d, ".claude/rules/prisma.md"), tpl.replace('"prisma/**"', '"apps/api/prisma/**"').replace("\n- ", "  \n- "));
  // Cópia antiga do modelo: diverge.
  writeFileSync(join(d, ".claude/rules/next-features.md"), "---\npaths:\n  - x\n---\n\n# texto antigo\n");
  // Rule própria do projeto, sem modelo com o mesmo nome: fora.
  writeFileSync(join(d, ".claude/rules/viki-prisma.md"), "# do projeto\n");
  assert.deepEqual(staleRules(d, H), [{ rule: ".claude/rules/next-features.md", template: "plugins/stack/templates/rules/next-features.md", plugin: "stack" }]);
  assert.equal(ruleBody("---\npaths: [a]\n---\nx  \r\ny\n"), "x\ny");
  const checks = rulesChecks(staleRules(d, H));
  assert.equal(checks.length, 1);
  assert.match(checks[0].name, /^aviso: rule \.claude\/rules\/next-features\.md difere do modelo/);
  assert.deepEqual(rulesChecks(staleRules(d, H), ["rules-template"]), []);
  assert.deepEqual(rulesChecks(staleRules(d, H), "rules-template"), []);
  assert.equal(rulesChecks(staleRules(d, H), "x-rules-template-y").length, 1);
  assert.deepEqual(staleRules(mkdtempSync(join(tmpdir(), "harness-norules-")), H), []);
  // O doctor mostra o aviso sem reprovar por causa dele.
  execFileSync("git", ["init", "-q"], { cwd: d });
  assert.match(harness(d, "doctor", "--offline").stdout, /✗ aviso: rule \.claude\/rules\/next-features\.md difere do modelo — compare com plugins\/stack\/templates\/rules\/next-features\.md/);
});

test("install-bin: links na pasta pedida; arquivo comum fica", () => {
  const d = mkdtempSync(join(tmpdir(), "harness-bin-"));
  writeFileSync(join(d, "pm"), "meu");
  const r = harness(d, "install-bin", "--dir", d);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /forge → .*plugins\/flow\/bin\/forge/);
  assert.match(r.stdout, /theme-contrast → .*plugins\/flow\/bin\/theme-contrast/);
  assert.match(r.stderr, /pulado .*\/pm: já existe e não é symlink/);
  assert.equal(readFileSync(join(d, "pm"), "utf8"), "meu");
  assert.equal(harness(d, "install-bin", "--dir", d).status, 0); // de novo: troca os links
});

test("ci: repo de infra sem package.json gera o CI com os gates de infra que se aplicam", async () => {
  const { renderInfraCi } = await import("../cli/lib/ci.mjs");
  const yml = renderInfraCi({ branches: { integration: "develop", production: "main" }, checks: ["secrets", "shell", "compose"] });
  assert.match(yml, /branches: \[develop, main\]/);
  assert.match(yml, /zricethezav\/gitleaks:v\d+\.\d+\.\d+ detect --no-git/);
  assert.match(yml, /shellcheck -x --source-path=SCRIPTDIR --severity=warning/);
  assert.match(yml, /docker compose "\$@" config --quiet/);
  assert.match(yml, /shellcheck-py==/, "shell precisa do venv com o shellcheck pinado");
  assert.doesNotMatch(yml, /ansible-lint --nocolor|actionlint$/m);

  const d = repo();
  rmSync(join(d, "package.json"));
  rmSync(join(d, "pnpm-lock.yaml"));
  writeFileSync(join(d, "ansible.cfg"), "[defaults]\nvault_password_file = ~/.ansible-vault/prod\n");
  execFileSync("mkdir", ["-p", join(d, "playbooks")]);
  writeFileSync(join(d, "playbooks/site.yml"), "- hosts: all\n");
  execFileSync("git", ["add", "-A"], { cwd: d });
  assert.equal(harness(d, "ci", "--yes").status, 0);
  const out = readFileSync(join(d, ".github/workflows/ci.yml"), "utf8");
  assert.match(out, /name: Ansible/);
  assert.match(out, /ANSIBLE_VAULT_PASSWORD_FILE: \$\{\{ runner\.temp \}\}\/vault-pass/);
  assert.doesNotMatch(out, /name: Compose/);
});

test("perfis de app ativam o security-guidance oficial; doctor avisa quando falta e respeita o opt-out", async () => {
  const { securityGuidanceCheck, SECURITY_GUIDANCE } = await import("../cli/lib/plugins.mjs");
  const d = repo();
  assert.equal(harness(d, "init", "--profile", "next", "--yes").status, 0);
  const s = JSON.parse(readFileSync(join(d, ".claude/settings.json"), "utf8"));
  assert.equal(s.enabledPlugins[SECURITY_GUIDANCE], true);
  assert.equal(s.enabledPlugins["flow@agent-harness"], true, "o marketplace padrão continua sendo o do harness");
  assert.equal(s.extraKnownMarketplaces["claude-plugins-official"].source.repo, "anthropics/claude-plugins-official");
  const agents = readFileSync(join(d, "AGENTS.md"), "utf8");
  assert.match(agents, /Os plugins do Claude Code \(`flow, qa, sdd, stack`\) vêm do marketplace `agent-harness/);
  assert.match(agents, /Do marketplace `claude-plugins-official`: `security-guidance`\./);
  assert.equal(securityGuidanceCheck(s, { hasPackage: true })[0].pass, true);
  assert.equal(securityGuidanceCheck({}, { hasPackage: true })[0].pass, false);
  assert.deepEqual(securityGuidanceCheck({}, { hasPackage: true, ignore: ["security-guidance"] }), []);
  assert.deepEqual(securityGuidanceCheck({}, { hasPackage: false }), [], "repo de infra sem package.json não recebe o aviso");
});

// ---------- agent (fábrica) ----------

const agentInput = (over = {}) => ({
  pm: { name: "pnpm" },
  branches: { integration: "develop", production: "main" },
  plugins: ["flow", "sdd"],
  harnessRepo: "acme/agent-harness",
  scopes: ["@acme"],
  dispatch: ["api.yml", "web.yml"],
  nodeVersionFile: ".nvmrc",
  ...over,
});

test("agent: label, permissão de quem rotulou, plugins, base e CI disparada na branch", () => {
  const yml = renderAgent(agentInput());
  assert.match(yml, /^# Gerado por `harness agent`/);
  assert.match(yml, /types: \[labeled\]/);
  assert.match(yml, /if: github\.event\.label\.name == 'agent' && github\.event\.sender\.type == 'User'/);
  assert.match(yml, /collaborators\/\$\{SENDER\}\/permission/, "confere a permissão de quem rotulou, não do autor da issue");
  assert.match(yml, /case "\$perm" in admin\|maintain\|write\)/);
  assert.match(yml, /for p in flow sdd; do/);
  assert.match(yml, /clone --depth 1 https:\/\/github\.com\/acme\/agent-harness /);
  assert.match(yml, /BASE: develop/);
  assert.match(yml, /PROTECTED: develop main/, "não dispara CI se o agente ficou na integração ou na produção");
  assert.match(yml, /for wf in api\.yml web\.yml; do gh workflow run "\$wf" --ref "\$branch"; done/);
  assert.match(yml, /--permission-mode bypassPermissions/);
  assert.match(yml, /--max-turns 200 /);
  assert.doesNotMatch(yml, /--model/);
  assert.match(yml, /hasTrustDialogAccepted: true/, "sem confiar no workspace, o settings do projeto é ignorado");
  assert.match(yml, /runs-on: \$\{\{ vars\.AGENT_RUNNER \|\| vars\.CI_RUNNER \|\| 'ubuntu-latest' \}\}/);
  assert.match(yml, /token: \$\{\{ steps\.app\.outputs\.token \|\| github\.token \}\}/);
  assert.match(yml, /--add-assignee "\$SENDER"/);
  for (const name of ["actions/checkout", "actions/setup-node", "pnpm/action-setup", "actions/create-github-app-token"]) {
    assert.ok(yml.includes(`${name}@${ACTIONS[name][0]} # ${ACTIONS[name][1]}`), `${name} pinado por SHA`);
  }
  assert.doesNotMatch(yml, /elvisea/, "nada de dono fixo: o repo do harness vem do marketplace do projeto");
  const steps = [...yml.matchAll(/^ {6}- (?:name|id|uses): (.+)$/gm)].map((m) => m[1]);
  assert.equal(steps[0], "Instala o gh", "o gh vem antes de tudo: a checagem de permissão e o relato dependem dele");
  assert.equal(steps[1], "Quem rotulou pode escrever no repo");
  assert.match(yml, /summary="❌ o agente não rodou \(veja a execução\)"\n.*\n {10}command -v node >\/dev\/null && summary=/, "relato sem node quando o job falha cedo");
});

test("agent: GitHub Packages só com escopo no .npmrc; sem integração, base e proteção = produção", () => {
  const withPkg = renderAgent(agentInput());
  assert.match(withPkg, /packages: read # @acme no GitHub Packages/);
  assert.match(withPkg, /NODE_AUTH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/);
  assert.match(withPkg, /registry-url: https:\/\/npm\.pkg\.github\.com\n {10}scope: "@acme"/);
  const plain = renderAgent(agentInput({ scopes: [], dispatch: [], branches: { integration: null, production: "main" } }));
  assert.doesNotMatch(plain, /packages: read|NODE_AUTH_TOKEN|registry-url/);
  assert.match(plain, /BASE: main/);
  assert.match(plain, /PROTECTED: main\n/);
  assert.match(plain, /Nenhum workflow com pull_request e workflow_dispatch para disparar/);
});

test("agent: config agent (label, turnos, timeout, modelo) e erros", () => {
  assert.deepEqual(resolveAgent(), { label: "agent", maxTurns: 200, timeoutMinutes: 60, model: null });
  const yml = renderAgent(agentInput({ agent: { label: "bot", maxTurns: 50, timeoutMinutes: 30, model: "claude-sonnet-5-5" } }));
  assert.match(yml, /label\.name == 'bot'/);
  assert.match(yml, /LABEL: bot/);
  assert.match(yml, /timeout-minutes: 30/);
  assert.match(yml, /--max-turns 50 \\\n {12}--model claude-sonnet-5-5 \\/);
  assert.throws(() => renderAgent(agentInput({ plugins: [] })), /nenhum plugin/);
  assert.throws(() => renderAgent(agentInput({ pm: { name: "cargo" } })), /sem suporte/);
});

test("agent: helpers do .npmrc, dos workflows e do marketplace", () => {
  assert.deepEqual(githubPackageScopes("@acme:registry=https://npm.pkg.github.com\n@x:registry=https://registry.npmjs.org\n"), ["@acme"]);
  assert.deepEqual(githubPackageScopes(""), []);
  const files = [
    { name: "api.yml", content: "on:\n  pull_request:\n  workflow_dispatch:\n" },
    { name: "release.yml", content: "on:\n  push:\n  workflow_dispatch:\n" },
    { name: "web.yml", content: "on:\n  pull_request:\n    paths: [x]\n  workflow_dispatch:\n" },
    { name: "agent.yml", content: "on:\n  pull_request:\n  workflow_dispatch:\n" },
  ];
  assert.deepEqual(dispatchableWorkflows(files), ["api.yml", "web.yml"]);
  assert.equal(harnessRepo({ extraKnownMarketplaces: { "agent-harness": { source: { source: "github", repo: "acme/h" } } } }), "acme/h");
  assert.throws(() => harnessRepo({}), /marketplace agent-harness/);
});

test("agent: harness agent --yes gera o workflow num repo com o harness", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  mkdirSync(join(d, ".github/workflows"), { recursive: true });
  writeFileSync(join(d, ".github/workflows/ci.yml"), "on:\n  pull_request:\n  workflow_dispatch:\n");
  writeFileSync(join(d, ".npmrc"), "@acme:registry=https://npm.pkg.github.com\n");
  const r = harness(d, "agent", "--yes");
  assert.equal(r.status, 0, r.stderr);
  const yml = readFileSync(join(d, ".github/workflows/agent.yml"), "utf8");
  assert.match(yml, /^# Gerado por `harness agent`/);
  assert.match(yml, /for wf in ci\.yml; do/);
  assert.match(yml, /packages: read/);
  assert.match(yml, /Install|pnpm install --frozen-lockfile/);
  assert.equal(harness(d, "agent", "--yes").status, 0, "idempotente");
});

import { pmVars } from "../cli/lib/agents-md.mjs";
test("AGENTS.md: sem package.json, sem pm e com os gates de infra ou do gates.steps (#264)", () => {
  const npm = pmVars({ name: "npm", version: null, source: "lockfile" });
  assert.equal(npm.pmRule, "**npm** (detectado por lockfile). Use `pm install`, `pm run <script>`, `pm exec <bin>`. Nunca gere lockfile de outro gerenciador.", "texto idêntico ao bloco anterior");
  assert.equal(npm.gatesList, "security, format, lint, typecheck, test, build — os que o projeto tiver");
  const infra = pmVars({ name: null });
  assert.doesNotMatch(infra.pmRule, /pm install/);
  assert.equal(infra.gatesList, "secrets, shell, compose, ansible, actions — os que o repo tiver");
  assert.equal(pmVars({ name: null }, ["shell", "script:lint", { name: "check", run: ["make check"] }]).gatesList, "shell, lint, check — os que o repo tiver");
});

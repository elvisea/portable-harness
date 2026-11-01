// Testes do CLI harness num repositório git descartável.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ACTIONS, keepNewerPins } from "../cli/lib/actions.mjs";
import { branchReport, decideIntegration, protectionReport } from "../cli/lib/branches.mjs";
import { formatJson, jsonStyle, stripJsonc } from "../cli/lib/json.mjs";
import { renderCi, translate } from "../cli/lib/ci.mjs";
import { renderRelease, renderReleaserc, resolveRelease } from "../cli/lib/release.mjs";
import { formatErrors, validate } from "../cli/lib/schema.mjs";
import { distributionFor, opencodeAgent, syncBlock } from "../cli/lib/distribute.mjs";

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
  assert.equal(cfg.hooks.stopGates, false);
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

test("ci: com ci.services, security → quality → test com services, todos no runner de CI_RUNNER", () => {
  const yml = renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: { integration: "develop", production: "main" }, nodeVersionFile: ".nvmrc", ci: CI_SERVICES });
  const [security, quality, test] = ["security", "quality", "test"].map((id) => jobBlock(yml, id));
  assert.match(security, /runs-on: \$\{\{ vars\.CI_RUNNER \|\| 'ubuntu-latest' \}\}/);
  assert.match(security, /run: pnpm audit --audit-level high --prod\n/);
  assert.match(quality, /needs: security\n/);
  assert.match(quality, /runs-on: \$\{\{ vars\.CI_RUNNER/);
  assert.match(quality, /- run: pnpm exec prisma validate\n {6}- name: Lint/);
  assert.doesNotMatch(quality, /name: Test/);
  assert.match(quality, /name: Build/);
  assert.match(test, /needs: quality\n/);
  assert.match(test, /runs-on: \$\{\{ vars\.CI_RUNNER \|\| 'ubuntu-latest' \}\}/);
  assert.match(test, /cache: \$\{\{ vars\.CI_RUNNER == '' && 'pnpm' \|\| '' \}\}/);
  assert.doesNotMatch(yml, /runs-on: ubuntu-latest/);
  assert.match(test, /node-version-file: \.nvmrc/);
  assert.match(test, /postgres:\n {8}image: postgres:18\n {8}env:\n {10}POSTGRES_USER: 'app'/);
  assert.match(test, /PGTZ: 'America\/Sao_Paulo'/);
  assert.match(test, /ports:\n {10}- '5432:5432'/);
  assert.match(test, /--health-cmd "pg_isready -U app -d app_test"/);
  assert.match(test, /mailpit:\n {8}image: axllent\/mailpit:v1\.21/);
  assert.match(test, /env:\n {6}DATABASE_URL: 'postgresql:\/\/app:app@localhost:5432\/app_test'/);
  assert.match(test, /- run: pnpm run test\n {6}- run: \|\n {10}cp \.env\.test\.example \.env\.test\n {10}pnpm run test:e2e/);
  assert.doesNotMatch(yml, /uses: [\w.-]+\/[\w.-]+@v\d/);
});

test("ci: ci vazio gera estágios sem test; trivy e gate security no estágio security", () => {
  const gates = [{ name: "security", cmd: ["bun", "--bun", "run", "security:check"] }, ...CI_GATES];
  const yml = renderCi({ pm: { name: "bun" }, gates, branches: { integration: "develop", production: "main" }, ci: {} });
  assert.equal(jobBlock(yml, "test"), "");
  assert.match(jobBlock(yml, "quality"), /name: Test\n {8}run: pnpm run test/);
  assert.doesNotMatch(jobBlock(yml, "security"), /trivy/);
  const trivy = renderCi({ pm: { name: "bun" }, gates, branches: { integration: "develop", production: "main" }, ci: { trivy: true } });
  const security = jobBlock(trivy, "security");
  assert.match(security, /name: Security\n {8}run: bun --bun run security:check/);
  assert.doesNotMatch(security, /name: Audit/);
  assert.doesNotMatch(jobBlock(trivy, "quality"), /security:check/);
  assert.equal(security.match(/uses: aquasecurity\/trivy-action@[0-9a-f]{40} # v\d/g).length, 2);
  assert.match(security, /scanners: vuln,secret/);
});

test("ci: qualityEnv vai só para o quality e env só para o test", () => {
  const yml = renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: { integration: null, production: "main" }, ci: CI_SERVICES });
  const [security, quality, test] = ["security", "quality", "test"].map((id) => jobBlock(yml, id));
  assert.match(quality, /timeout-minutes: 20\n {4}env:\n {6}API_URL: 'http:\/\/localhost:3333'\n {6}NEXT_TELEMETRY_DISABLED: '1'\n {6}SENTRY_TOKEN: '\$\{\{ secrets\.SENTRY_TOKEN \}\}'\n/);
  assert.doesNotMatch(quality, /DATABASE_URL/);
  assert.doesNotMatch(test, /API_URL/);
  assert.match(test, /^ {4}env:\n {6}DATABASE_URL: /m);
  assert.doesNotMatch(security, /^ {4}env:/m);
  // sem qualityEnv, o quality não ganha env:
  assert.doesNotMatch(jobBlock(renderCi({ pm: { name: "pnpm" }, gates: CI_GATES, branches: { integration: null, production: "main" }, ci: {} }), "quality"), /^ {4}env:/m);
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
  assert.match(jobBlock(yml, "test"), /services:/);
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
  assert.match(y, /package-ecosystem: 'npm'/);
  assert.match(y, /target-branch: 'develop'/);
  assert.match(y, /default-days: 7/);
  assert.match(y, /exclude-patterns:\n {10}- 'prettier'/);
  assert.match(y, /# next: migração 16 #9/);
  assert.doesNotMatch(y, /@types\/node/); // override substitui a lista
  assert.match(y, /package-ecosystem: 'github-actions'/);
  assert.match(renderDependabot({ deps: {}, pm: "bun", target: "main", hasActions: false }), /package-ecosystem: 'bun'/);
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
    "apps/web/features/auth/view/v.tsx": "",
    "biome.json": { linter: { rules: { preset: "recommended" } } },
  });
  assert.deepEqual(byId(checkConventions(d, { stack: { reference: { "next-feature": "apps/web/features/auth" } } })), {
    "biome-levels": false,
    "biome-complexity": false,
    "next-templates": false,
    "architecture-next": false,
    "next-reference-levels": false,
    "architecture-nest": false,
  });
});

test("conventions: projeto que adota tudo; warn conta como adotado; off não", async () => {
  const { checkConventions } = await import("../cli/lib/conventions.mjs");
  const biome = (level) => ({ linter: { rules: { complexity: { noExcessiveCognitiveComplexity: { level }, noExcessiveLinesPerFunction: level } } }, overrides: [{ includes: ["apps/web/components/organisms/**"] }] });
  const d = conventionsProject({
    "package.json": {},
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

test("conventions: projeto sem Next, Nest nem Biome não recebe nada; ESLint no Next", async () => {
  const { checkConventions, conventionsNotice } = await import("../cli/lib/conventions.mjs");
  assert.deepEqual(checkConventions(conventionsProject({ "package.json": {} })), []);
  assert.deepEqual(conventionsNotice([]), []);
  const d = conventionsProject({ "package.json": { dependencies: { next: "16" } }, "eslint.config.mjs": "export default []", "src/components/templates/p.tsx": "" });
  const list = checkConventions(d);
  assert.deepEqual(byId(list), { "eslint-limits": false, "next-templates": true, "architecture-next": false });
  assert.match(conventionsNotice(list).join("\n"), /limites por função no ESLint \(stack 0\.14\.0, eslint-limits\)/);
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
  assert.deepEqual(invalid, { "next-templates": true, "architecture-next": false });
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
  assert.match(doctor.stdout, /✓ convenções adotadas — 0 de 2/);
  const sync = harness(d, "sync");
  assert.equal(sync.status, 0, sync.stderr);
  assert.match(sync.stdout, /Regras canônicas que o projeto ainda não adota/);
  writeFileSync(join(d, ".harness/config.json"), JSON.stringify({ conventions: { ignore: ["next-templates", "architecture-next"] } }));
  assert.doesNotMatch(harness(d, "sync").stdout, /Regras canônicas/);
});

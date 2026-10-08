// Testes do CLI harness num repositório git descartável.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { renderCi } from "../cli/lib/ci.mjs";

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
  assert.match(gh, /pnpm\/action-setup@v4/);
  assert.match(gh, /pnpm install --frozen-lockfile/);
  assert.match(gh, /branches: \[develop, main\]/);
  assert.match(gh, /group: ci-\$\{\{ github\.ref \}\}/);
  const bun = renderCi({ pm: { name: "bun" }, gates, branches: { integration: null, production: "main" } });
  assert.match(bun, /oven-sh\/setup-bun@v2/);
  assert.match(bun, /group: ci-\$\{\{ github\.ref \}\}/);
  assert.match(bun, /branches: \[main\]/);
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

import { classify, cmpVersion, fixCommands } from "../cli/lib/plugins.mjs";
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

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
  git("remote", "add", "origin", "https://git.example.dev/acme/app.git");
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
  assert.match(agents, /Gitea \(git\.example\.dev/);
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

test("ci: workflow por forge e gerenciador", () => {
  const gates = [{ name: "typecheck", cmd: ["pnpm", "run", "typecheck"] }];
  const gh = renderCi({ forge: "github", pm: { name: "pnpm" }, gates, branches: { integration: "develop", production: "main" } });
  assert.match(gh, /pnpm\/action-setup@v4/);
  assert.match(gh, /pnpm install --frozen-lockfile/);
  assert.match(gh, /branches: \[develop, main\]/);
  assert.match(gh, /group: ci-\$\{\{ github\.ref \}\}/);
  const gt = renderCi({ forge: "gitea", pm: { name: "bun" }, gates, branches: { integration: null, production: "main" } });
  assert.match(gt, /oven-sh\/setup-bun@v2/);
  assert.match(gt, /group: ci-\$\{\{ gitea\.ref \}\}/);
  assert.match(gt, /branches: \[main\]/);
});

import { renderDependabot, renderRenovate } from "../cli/lib/deps.mjs";
test("deps: dependabot com a política central e overrides", () => {
  const y = renderDependabot({ deps: { ignoreMajors: [{ name: "next", reason: "migração 16", issue: "#9" }] }, pm: "pnpm", target: "develop", hasActions: true });
  assert.match(y, /package-ecosystem: 'npm'/);
  assert.match(y, /target-branch: 'develop'/);
  assert.match(y, /default-days: 7/);
  assert.match(y, /exclude-patterns:\n {10}- 'prettier'/);
  assert.match(y, /# next: migração 16 \(#9\)/);
  assert.doesNotMatch(y, /@types\/node/); // override substitui a lista
  assert.match(y, /package-ecosystem: 'github-actions'/);
  assert.match(renderDependabot({ deps: {}, pm: "bun", target: "main", hasActions: false }), /package-ecosystem: 'bun'/);
});
test("deps: renovate para Gitea", () => {
  const r = JSON.parse(renderRenovate({ deps: { day: "tuesday" }, target: "develop", forge: "gitea" }));
  assert.deepEqual(r.baseBranches, ["develop"]);
  assert.equal(r.minimumReleaseAge, "7 days");
  assert.equal(r.automerge, false);
  assert.ok(r["github-actions"].managerFilePatterns[0].includes(".gitea"));
  assert.ok(r.packageRules.some((p) => p.matchUpdateTypes.includes("major") && p.dependencyDashboardApproval));
  assert.ok(r.packageRules.some((p) => p.matchPackageNames?.includes("@types/node") && p.enabled === false));
  assert.match(r.schedule[0], / 2$/);
});

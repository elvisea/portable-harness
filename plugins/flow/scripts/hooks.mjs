#!/usr/bin/env node
// Hooks do Claude Code do plugin flow: guard (PreToolUse), session (SessionStart), stop (Stop).
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadContext } from "./lib/config.mjs";
import { evaluate } from "./lib/guard.mjs";
import { readState } from "./lib/wt.mjs";
import { run, readStdin } from "./lib/sh.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const event = process.argv[2];
const input = JSON.parse((await readStdin()) || "{}");
const cwd = input.cwd ?? process.cwd();

function ctxOrNull() {
  try {
    return loadContext(cwd);
  } catch {
    return null;
  }
}

if (event === "guard") {
  const ctx = ctxOrNull();
  if (ctx && ctx.config.hooks.guard === false) process.exit(0);
  const b = ctx?.config.branches ?? {};
  const verdict = evaluate(input.tool_name, input.tool_input ?? {}, {
    root: ctx?.root ?? cwd,
    cwd,
    branch: ctx?.branch ?? null,
    protectedBranches: [b.integration, b.production, "main", "master"].filter(Boolean),
    allowEnvRead: ctx?.config.hooks.allowEnvRead ?? false,
  });
  if (verdict) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: verdict.decision,
        permissionDecisionReason: `agent-harness: ${verdict.reason}`,
      },
    }));
  }
  process.exit(0);
}

if (event === "session") {
  // Disponibiliza forge/pm/gates/wt como comandos no Bash da sessão.
  if (process.env.CLAUDE_ENV_FILE) {
    appendFileSync(process.env.CLAUDE_ENV_FILE, `export PATH="${join(here, "..", "bin")}:$PATH"\n`);
  }
  const ctx = ctxOrNull();
  if (!ctx) process.exit(0);
  const wt = readState(ctx.root);
  const lines = [
    `agent-harness: forge=${ctx.forge ?? "?"} repo=${ctx.repo ?? "?"} pm=${ctx.pm.name ?? "-"} branch=${ctx.branch ?? "(detached)"}` +
      `${ctx.isWorktree ? ` worktree=${ctx.root}` : ""}${ctx.configFile ? "" : " (sem .harness/config.json: valores detectados)"}`,
  ];
  if (wt) lines.push(`worktree: portas ${JSON.stringify(wt.ports)}${wt.db ? ` banco ${wt.db.name}` : ""}${wt.composeProject ? ` compose ${wt.composeProject}` : ""} (em ${wt.envFile})`);
  for (const w of ctx.pm.warnings) lines.push(`aviso pm: ${w}`);
  lines.push("Comandos: forge (issue/pr/ci), pm (install/run/exec), gates (pronto = gates verdes), wt (worktrees).");
  process.stdout.write(lines.join("\n") + "\n");
  process.exit(0);
}

if (event === "stop") {
  // Evita laço: se já estamos continuando por causa deste hook, deixa parar.
  if (input.stop_hook_active) process.exit(0);
  const ctx = ctxOrNull();
  if (!ctx || ctx.config.hooks.stopGates === false || !ctx.pm.name) process.exit(0);
  const changed = run("git", ["status", "--porcelain"], { cwd: ctx.root }).stdout
    .split("\n").map((l) => l.slice(3)).filter((f) => /\.(m?[jt]sx?|cts|mts|vue|svelte|json)$/.test(f));
  if (!changed.length) process.exit(0);
  const r = run(process.execPath, [join(here, "gates.mjs"), "--fast"], { cwd: ctx.root, timeout: 280_000 });
  if (r.code === 1) {
    process.stdout.write(JSON.stringify({
      decision: "block",
      reason: `agent-harness: gates --fast falharam com as mudanças atuais. Corrija antes de encerrar:\n${(r.stderr + r.stdout).trim().split("\n").slice(-40).join("\n")}`,
    }));
  }
  process.exit(0);
}

process.stderr.write(`hooks.mjs: evento desconhecido ${event}\n`);
process.exit(0);

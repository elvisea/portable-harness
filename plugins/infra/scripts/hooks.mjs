#!/usr/bin/env node
// Hook PreToolUse do plugin infra: guard de infraestrutura. Regras em lib/guard.mjs; config em
// .harness/config.json → infra.guard (veja docs/hooks.md do harness).
//
// Falha FECHADA: um erro aqui vira `ask`, nunca "tudo liberado". `--host` liga o modo host (o Claude roda
// na própria máquina gerenciada: apagar fora do /tmp e do repo pede confirmação).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { evaluate, normalizeConfig } from "./lib/guard.mjs";

function emit(decision, reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: `agent-harness (infra): ${reason}` },
  }));
}

/** Sobe a partir de `dir` até achar .harness/config.json; devolve { root, config } ou { root: dir, config: {} }. */
export function findConfig(dir) {
  let d = resolve(dir);
  for (;;) {
    const f = join(d, ".harness", "config.json");
    if (existsSync(f)) return { root: d, config: JSON.parse(readFileSync(f, "utf8")) };
    const up = dirname(d);
    if (up === d) return { root: resolve(dir), config: {} };
    d = up;
  }
}

async function readStdin() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

try {
  const input = JSON.parse((await readStdin()) || "{}");
  const cwd = input.cwd ?? process.cwd();
  const { root, config } = findConfig(process.env.CLAUDE_PROJECT_DIR ?? cwd);
  const g = config.infra?.guard ?? {};
  if (g.enabled === false) process.exit(0);
  const cfg = normalizeConfig({ ...g, host: g.host === true || process.argv.includes("--host") }, root);
  const v = evaluate(input.tool_name, input.tool_input ?? {}, { root, cwd, config: cfg });
  if (v) emit(v.decision, v.reason);
} catch (e) {
  process.stderr.write(`agent-harness (infra): erro interno do guard: ${e?.stack ?? e}\n`);
  emit("ask", `o guard de infra falhou ao analisar (${e?.name ?? "erro"}); confira o comando`);
}
process.exit(0);

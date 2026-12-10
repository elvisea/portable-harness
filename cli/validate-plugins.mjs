#!/usr/bin/env node
// Valida o marketplace e cada plugin com `claude plugin validate --strict --json`.
// Reprova em qualquer erro ou aviso, salvo os avisos de ALLOWED: regras do catálogo público do claude.ai que não
// valem para este harness, que é privado e não é publicado lá (#328).
//
// Uso: node cli/validate-plugins.mjs [-- <comando do claude>...]   (padrão: claude; na CI: npx -y @anthropic-ai/claude-code)
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Avisos tolerados, pelo começo exato da mensagem, cada um com o motivo. */
export const ALLOWED = [
  {
    prefix: "claude.ai refuses a plugin with files in its bin/ folder",
    reason: "o bin/ dos plugins (flow, sdd, monorepo) põe os CLIs do harness no PATH; o harness não é publicado no claude.ai (#328)",
  },
];

/**
 * Separa os achados de um relatório `--json` em bloqueantes e tolerados.
 * Relatório que falhou sem nenhum achado reconhecível vira bloqueante (formato novo do validador: falha fechada).
 */
export function classify(report, allowed = ALLOWED) {
  const blocking = [];
  const tolerated = [];
  const sections = [report?.manifest, ...(report?.contents ?? [])].filter(Boolean);
  for (const s of sections) {
    for (const e of s.errors ?? []) blocking.push(`${s.file ?? ""}: ${e.message ?? JSON.stringify(e)}`);
    for (const w of s.warnings ?? []) {
      const msg = w.message ?? JSON.stringify(w);
      const ok = allowed.find((a) => msg.startsWith(a.prefix));
      (ok ? tolerated : blocking).push(`${s.file ?? ""}: ${msg}${ok ? ` (tolerado: ${ok.reason})` : ""}`);
    }
  }
  for (const f of report?.directory?.findings ?? []) blocking.push(`catálogo: ${f.message ?? JSON.stringify(f)}`);
  if (report?.directory?.failure) blocking.push(`catálogo: ${JSON.stringify(report.directory.failure)}`);
  if (report && report.success === false && !blocking.length && !tolerated.length) blocking.push("o validador falhou sem achado reconhecível; rode sem --json para ver");
  return { blocking, tolerated };
}

function run(cmd, target) {
  const [bin, ...args] = cmd;
  const r = spawnSync(bin, [...args, "plugin", "validate", "--strict", "--json", target], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error) return { blocking: [`${target}: não rodou ${bin}: ${r.error.message}`], tolerated: [] };
  let report;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    return { blocking: [`${target}: saída não é JSON (exit ${r.status}): ${(r.stderr || r.stdout).slice(0, 500)}`], tolerated: [] };
  }
  return classify(report);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sep = process.argv.indexOf("--");
  const cmd = sep >= 0 && process.argv.length > sep + 1 ? process.argv.slice(sep + 1) : ["claude"];
  const root = join(fileURLToPath(import.meta.url), "..", "..");
  const targets = [".", ...readdirSync(join(root, "plugins")).sort().map((p) => join("plugins", p))];
  let failed = false;
  for (const t of targets) {
    const { blocking, tolerated } = run(cmd, join(root, t));
    for (const m of tolerated) console.log(`~ ${t}: ${m}`);
    for (const m of blocking) console.error(`✗ ${t}: ${m}`);
    console.log(`${blocking.length ? "✗" : "✓"} ${t}`);
    failed ||= blocking.length > 0;
  }
  process.exit(failed ? 1 : 0);
}

#!/usr/bin/env node
// contract-check: confere o contract.md (e o plan.md e o spec.md ao lado) de uma ou mais features do sdd.
// Uso: contract-check <pasta da feature>… [--json] [--strict] [--rules]
// Sai com 0 sem erro, 1 com erro (ou aviso, com --strict) e 2 em uso incorreto. Só lê arquivos.
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { checkContract, RULES, summarizeContract } from "./lib/contract.mjs";

const HELP = `contract-check — confere o contrato de uma feature do sdd (regras de skills/spec/references/contract-rules.md)

  contract-check docs/features/F03-upload-de-video
  contract-check docs/features/*/        várias features de uma vez

  --json     saída em JSON ([{ dir, summary, findings: [{ level, file, path, line, rule, message }] }])
  --strict   avisos também fazem sair com 1
  --rules    lista as regras

Exit 0 = ok; 1 = erro no contrato, no plano ou na spec; 2 = uso incorreto (pasta inexistente ou sem contract.md).`;

function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("-")));
  const dirs = argv.filter((a) => !a.startsWith("-"));
  for (const f of flags) if (!["--json", "--strict", "--rules", "--help", "-h"].includes(f)) return usage(`opção desconhecida: ${f}`);
  if (flags.has("--help") || flags.has("-h")) return console.log(HELP), 0;
  if (flags.has("--rules")) return console.log(Object.entries(RULES).map(([k, v]) => `${k.padEnd(22)} ${v}`).join("\n")), 0;
  if (!dirs.length) return usage("informe a pasta da feature");

  const results = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) return usage(`pasta não existe: ${dir}`);
    const contractPath = join(dir, "contract.md");
    if (!existsSync(contractPath)) {
      // Na lista (docs/features/*/), pasta sem contrato é feature ainda sem spec: pula, avisando.
      if (dirs.length > 1) {
        process.stderr.write(`pulada (sem contract.md): ${dir}\n`);
        continue;
      }
      return usage(`sem contract.md em ${dir}`);
    }
    const contract = readFileSync(contractPath, "utf8");
    const planPath = join(dir, "plan.md");
    const plan = existsSync(planPath) ? readFileSync(planPath, "utf8") : undefined;
    const specPath = join(dir, "spec.md");
    const spec = existsSync(specPath) ? readFileSync(specPath, "utf8") : undefined;
    const rel = relative(process.cwd(), dir);
    const shown = !rel ? "." : rel.startsWith("..") ? dir : rel;
    const findings = checkContract({ contract, plan, spec }).map((f) => ({ ...f, path: join(shown, f.file) }));
    results.push({ dir: shown, summary: summarizeContract(contract), findings });
  }
  // Glob errado ou pastas renomeadas não podem virar "ok".
  if (!results.length) return usage("nenhuma das pastas tem contract.md");

  const failed = results.some((r) => r.findings.some((f) => f.level === "error" || flags.has("--strict")));
  if (flags.has("--json")) {
    console.log(JSON.stringify(results, null, 2));
    return failed ? 1 : 0;
  }
  for (const r of results) {
    const errors = r.findings.filter((f) => f.level === "error").length;
    const surfaces = Object.entries(r.summary.bySurface).map(([k, v]) => `${k} ${v}`).join(", ");
    console.log(`${errors ? "✗" : "✓"} ${r.dir}: ${r.summary.items} itens (${surfaces || "nenhum"}), ${r.summary.criteria} critérios`);
    for (const f of r.findings) console.log(`  ${f.level === "error" ? "ERRO " : "aviso"} ${f.path}:${f.line} [${f.rule}] ${f.message}`);
  }
  return failed ? 1 : 0;
}

function usage(msg) {
  console.error(`contract-check: ${msg}\n\n${HELP}`);
  return 2;
}

process.exitCode = main(process.argv.slice(2));

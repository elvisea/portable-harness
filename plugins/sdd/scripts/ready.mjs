#!/usr/bin/env node
// ready: lista as features prontas para o sdd:spec ou o sdd:loop (dependências diretas `done`, sem olhar a onda)
// e confere se um lote do sdd:spec pode sair junto. Só lê o progress.json.
import { existsSync, readFileSync } from "node:fs";
import { batchConflicts, readyFeatures, unknownIds, unknownStatuses, STATUSES } from "./lib/progress.mjs";

const HELP = `ready — features do progress.json prontas para começar (dependências diretas done)

  ready --stage loop             features em "spec" com as dependências done (padrão)
  ready --stage spec             features em "todo" com as dependências done
  ready --stage loop --wave 9    só as da onda 9
  ready --check F21 F22          o lote pode sair junto? (nenhuma depende de outra da lista)

  --file <caminho>   progress.json (padrão docs/features/progress.json)
  --json             saída em JSON

"parked" não entra e só segura quem depende dela.
Exit 0 = ok; 1 = --check com dependência dentro da lista ou ID desconhecido; 2 = uso incorreto.`;

function main(argv) {
  const opts = { stage: "loop", file: "docs/features/progress.json", json: false, check: null, wave: undefined };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") return console.log(HELP), 0;
    else if (a === "--json") opts.json = true;
    else if (a === "--check") opts.check = [];
    else if (a === "--stage" || a === "--file" || a === "--wave") {
      const v = argv[++i];
      if (v === undefined) return usage(`${a} precisa de um valor`);
      if (a === "--wave") {
        if (!/^\d+$/.test(v)) return usage(`onda inválida: ${v}`);
        opts.wave = Number(v);
      } else opts[a.slice(2)] = v;
    } else if (a.startsWith("-")) return usage(`opção desconhecida: ${a}`);
    else rest.push(a);
  }
  if (!["spec", "loop"].includes(opts.stage)) return usage(`etapa desconhecida: ${opts.stage} (use spec ou loop)`);
  if (rest.length && !opts.check) return usage(`argumento solto: ${rest[0]} (lista de features vai com --check)`);
  if (!existsSync(opts.file)) return usage(`progress.json não encontrado: ${opts.file}`);
  let progress;
  try {
    progress = JSON.parse(readFileSync(opts.file, "utf8"));
  } catch (e) {
    return usage(`progress.json inválido: ${e.message}`);
  }

  for (const f of unknownStatuses(progress)) process.stderr.write(`aviso: ${f.id} com status desconhecido "${f.status}" (válidos: ${STATUSES.join(", ")})\n`);

  if (opts.check) {
    const ids = [...new Set(rest.map((s) => s.toUpperCase()))];
    if (!ids.length) return usage("--check precisa da lista de features");
    const unknown = unknownIds(progress, ids);
    const conflicts = batchConflicts(progress, ids);
    if (opts.json) console.log(JSON.stringify({ ok: !unknown.length && !conflicts.length, unknown, conflicts }, null, 2));
    else {
      for (const id of unknown) console.log(`✗ ${id}: não existe no progress.json`);
      for (const c of conflicts) console.log(`✗ ${c.id} depende de ${c.dependsOn.join(", ")}, da mesma lista`);
      if (!unknown.length && !conflicts.length) console.log(`✓ ${ids.join(" ")}: nenhuma depende de outra da lista`);
    }
    return unknown.length || conflicts.length ? 1 : 0;
  }

  const { ready, waiting } = readyFeatures(progress, { stage: opts.stage, wave: opts.wave });
  if (opts.json) return console.log(JSON.stringify({ stage: opts.stage, ready, waiting }, null, 2)), 0;
  if (!ready.length && !waiting.length) console.log(`nenhuma feature em ${opts.stage === "spec" ? "todo" : "spec"}${opts.wave === undefined ? "" : ` na onda ${opts.wave}`}`);
  for (const f of ready) console.log(`✓ ${f.id} (onda ${f.wave ?? "-"}${f.issue ? `, #${f.issue}` : ""})`);
  for (const f of waiting) console.log(`… ${f.id} (onda ${f.wave ?? "-"}) espera ${f.blockers.map((b) => `${b.id} ${b.status}`).join(", ")}`);
  return 0;
}

function usage(msg) {
  process.stderr.write(`ready: ${msg}\n\n${HELP}\n`);
  return 2;
}

process.exitCode = main(process.argv.slice(2));

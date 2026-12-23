#!/usr/bin/env node
// gates — a definição de "pronto": format → lint → typecheck → test → build (+ extras do .harness/config.json).
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadContext } from "./lib/config.mjs";
import { failureExcerpt, headState, resolveGates, selectGates, writeGatesState } from "./lib/gates.mjs";
import { INFRA_FAST, isInfraRepo } from "./lib/infra-gates.mjs";
import { cmdLine, resolveCmd } from "./lib/pm.mjs";
import { fail, parseArgs, print, run } from "./lib/sh.mjs";

const HELP = `gates — checagens determinísticas antes de declarar trabalho pronto

  gates                    roda todos, para no primeiro que falhar
  gates --fast             só os gates rápidos (padrão: typecheck; ajuste em gates.fast)
  gates --only lint,test   gates --skip build   gates --keep-going
  gates --list             mostra o plano sem rodar
  gates --json             relatório em JSON

O resultado fica em .harness/state/last-gates.json (SHA do HEAD, árvore suja ou não, passos, data).

Exit 0 = tudo verde; 1 = algum gate falhou; 2 = nada para rodar.`;

const a = parseArgs(process.argv.slice(2));
if (a.help) {
  print(HELP);
  process.exit(0);
}

let ctx;
try {
  ctx = loadContext();
} catch (e) {
  fail(e.message);
}
// Repo de infra (sem package.json), com ou sem gates.steps: o --fast usa os gates de infra (#264).
const infra = !ctx.pm.name && isInfraRepo(ctx.pkgDir);
if (!ctx.pm.name && !ctx.config.gates.steps && !infra) fail(`nenhum package.json em ${ctx.pkgDir}, nenhum gates.steps no .harness/config.json e nada de infra (ansible.cfg, playbooks, Compose, scripts de shell)`, 2);

const list = (v) => (typeof v === "string" ? v.split(",").map((s) => s.trim()) : undefined);
const { gates: all, skipped, warnings } = resolveGates(ctx.pkgDir, ctx.pm, ctx.config.gates, ctx.config.architecture, { auditIgnore: ctx.config.deps?.auditIgnore });
const gates = selectGates(all, { fast: a.fast, only: list(a.only), skip: list(a.skip), fastList: infra && String(ctx.config.gates.fast) === "typecheck" && all.some((g) => INFRA_FAST.includes(g.name)) ? INFRA_FAST : ctx.config.gates.fast });

if (a.list) {
  print({ pm: ctx.pm.name, dir: ctx.pkgDir, gates: gates.map((g) => ({ name: g.name, cmd: g.display ?? g.cmd.join(" "), source: g.source, ...(g.warnOnly && { warnOnly: true }) })), skipped, warnings }, true);
  process.exit(0);
}
if (!gates.length) fail("nenhum gate selecionado", 2);
if (!a.json) for (const w of warnings) process.stderr.write(`aviso: ${w}\n`);

// SHA e árvore antes de rodar: um build que deixe artefatos não ignorados não muda o que foi verificado.
const head = headState(ctx.root);
const mark = (r) => (r.warned ? "⚠" : r.ok ? "✓" : "✗");
const results = [];
let failed = false;
for (const g of gates) {
  const t0 = Date.now();
  const cmd = g.steps ? ["sh", "-c", g.steps.map((x) => cmdLine(resolveCmd(x))).join(" && ")] : resolveCmd(g.cmd);
  if (!a.json) process.stderr.write(`→ ${g.name}: ${cmd.join(" ")}\n`);
  const r = spawnSync(cmd[0], cmd.slice(1), {
    cwd: ctx.pkgDir,
    encoding: "utf8",
    env: { ...process.env, CI: process.env.CI ?? "1", FORCE_COLOR: "0", NO_COLOR: "1" },
    maxBuffer: 64 * 1024 * 1024,
  });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  const code = r.error?.code === "ENOENT" ? 127 : (r.status ?? 1);
  const output = (`${r.stdout ?? ""}${r.stderr ?? ""}${r.error && code === 127 ? `${g.cmd[0]}: comando não encontrado` : ""}`).replace(/\x1b\[[0-9;]*m/g, "");
  // Só exit 1 é achado. Binário ausente (127), erro de uso (2) ou morte por sinal (status null) reprova: em aviso, o
  // gate passaria sem medir nada.
  const warned = r.status === 1 && !r.error && Boolean(g.warnOnly);
  const ok = code === 0 || warned;
  // Gate que passa com achados em modo warn (architecture): a contagem aparece na linha e no --json.
  const notices = code === 0 && g.countWarnings ? g.countWarnings(output) : 0;
  const excerpt = code === 0 && !notices ? null : failureExcerpt(output);
  const tail = excerpt?.text;
  // Falha com saída cortada: a completa vai para o git-dir do checkout (do usuário, um por worktree, fora do /tmp
  // compartilhado e do status do git), com 0600, para chegar ao erro do meio (#234).
  let log;
  if (code !== 0 && excerpt?.omitted) {
    try {
      const gitDir = run("git", ["rev-parse", "--absolute-git-dir"], { cwd: ctx.root }).stdout.trim();
      const dir = join(gitDir, "agent-harness", "gates");
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      log = join(dir, `${g.name.replace(/[^\w.-]+/g, "_")}.log`);
      rmSync(log, { force: true });
      writeFileSync(log, output, { mode: 0o600, flag: "wx" });
    } catch {
      log = undefined;
    }
  }
  results.push({ name: g.name, ok, ...(warned && { warned }), ...(notices && { notices }), code, ...(r.signal && { signal: r.signal }), secs: Number(secs), tail, ...(excerpt?.failures?.length && { failures: excerpt.failures }), ...(log && { log }) });
  if (!a.json) {
    const outcome = r.signal ? `morto por ${r.signal}` : `exit ${code}${warned ? " (só aviso)" : ""}`;
    const note = notices ? ` — ${notices} aviso(s) em modo warn; lista completa: ${g.cmd.join(" ")}` : "";
    process.stderr.write(`${mark(results.at(-1))} ${g.name} (${secs}s)${code === 0 ? "" : ` ${outcome}`}${note}\n`);
    if (tail && !notices) process.stderr.write(tail + "\n");
    if (log) process.stderr.write(`saída completa: ${log}\n`);
  }
  if (!ok) {
    failed = true;
    if (!a["keep-going"]) break;
  }
}

// Estado por SHA: só a seleção padrão (sem --fast/--only/--skip) conta como verde completo.
const complete = !a.fast && !a.only && !a.skip;
try {
  writeGatesState(ctx.root, { ok: !failed, complete, results, head });
} catch (e) {
  if (!a.json) process.stderr.write(`aviso: não gravei o estado do gates: ${e.message}\n`);
}

if (a.json) print({ ok: !failed, results, skipped, warnings }, true);
else {
  const ran = results.map((r) => `${mark(r)} ${r.name}${r.notices ? ` (${r.notices} aviso(s))` : ""}`).join("  ");
  print(`${failed ? "GATES FALHARAM" : "GATES OK"}: ${ran}${skipped.length ? `  (sem: ${skipped.map((s) => s.name).join(", ")})` : ""}`);
}
process.exit(failed ? 1 : 0);

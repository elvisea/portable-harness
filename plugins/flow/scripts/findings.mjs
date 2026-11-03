#!/usr/bin/env node
// findings — registro local de achados do harness (.harness/.findings.jsonl, fora do git).
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadContext } from "./lib/config.mjs";
import { addFinding, clearFindings, fillMarkers, findingsSection, linkFinding, pendingMarker, pluginVersions, projectPath, readFindings } from "./lib/findings.mjs";
import { fail, parseArgs, print } from "./lib/sh.mjs";

const HELP = `findings — achados do harness registrados durante uma tarefa do projeto

  findings add --what T [--source S] [--workaround W] [--trace f1,f2] [--plugin P] [--issue N] [--blocking]
      --what: o que aconteceu; --source: comando, skill ou arquivo do harness envolvido;
      --workaround: contorno usado; --trace: arquivos do projeto com o contorno (levam o marcador provisório);
      --issue: issue do projeto (padrão: número da branch). Grava as versões dos plugins instalados.
  findings list [--json | --md]          pendentes; --md = seção "Achados do harness (N)" para o PR
  findings link ID owner/repo#N          liga à issue do harness e preenche o marcador nos arquivos rastreados
  findings clear [ID…]                   remove os informados (todos, sem ID)

Exit 0 = ok; 1 = falha; 2 = uso incorreto.`;

const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const flag = (a, k) => {
  if (a[k] === true) fail(`--${k} pede um valor`, 2);
  return a[k] === undefined ? undefined : String(a[k]);
};

function main() {
  const a = parseArgs(process.argv.slice(2));
  const [verb, ...rest] = a._;
  if (!verb || a.help) return print(HELP);
  const ctx = loadContext();
  switch (verb) {
    case "add": {
      const what = flag(a, "what") ?? fail("--what é obrigatório", 2);
      const issue = flag(a, "issue") ?? ctx.branch?.match(/(?:^|\/)(\d+)(?:-[a-z0-9-]*)?$/)?.[1];
      const trace = [];
      for (const raw of (flag(a, "trace") ?? "").split(",").map((x) => x.trim()).filter(Boolean)) {
        const rel = projectPath(ctx.root, raw);
        if (!rel) fail(`--trace fora do projeto: ${raw}`, 2);
        if (!trace.includes(rel)) trace.push(rel);
      }
      const rec = addFinding(ctx.root, {
        what,
        source: flag(a, "source") ?? null,
        workaround: flag(a, "workaround") ?? null,
        plugin: flag(a, "plugin") ?? null,
        project: ctx.repo,
        projectIssue: issue ? Number(issue) : null,
        branch: ctx.branch,
        blocking: Boolean(a.blocking),
        trace,
        versions: pluginVersions(pluginRoot),
      });
      const lines = [`achado ${rec.id} registrado em .harness/.findings.jsonl`];
      if (trace.length) lines.push(`marque o contorno em ${trace.join(", ")} com: ${pendingMarker(rec.id)}`);
      return print(a.json ? rec : lines.join("\n"), Boolean(a.json));
    }
    case "list": {
      const list = readFindings(ctx.root);
      if (a.json) return print(list, true);
      if (a.md) return print(findingsSection(list) || "");
      return print(list.map((x) => `${x.id}  ${x.what}${x.issue ? `  (${x.issue})` : ""}`).join("\n") || "nenhum achado pendente");
    }
    case "link": {
      const [id, ref] = rest;
      if (!id || !/^[\w.-]+\/[\w.-]+#\d+$/.test(ref ?? "")) fail("uso: findings link ID owner/repo#N", 2);
      const rec = linkFinding(ctx.root, id, ref);
      if (!rec) fail(`achado ${id} não encontrado`);
      const { changed, skipped } = fillMarkers(ctx.root, rec);
      if (skipped.length) process.stderr.write(`aviso: marcador não preenchido em ${skipped.join(", ")} (fora do projeto, symlink ou ilegível)\n`);
      return print(`achado ${id} → ${ref}${changed.length ? `; marcador preenchido em ${changed.join(", ")}` : ""}`);
    }
    case "clear": {
      const n = clearFindings(ctx.root, rest);
      return print(`${n} achado(s) removido(s)`);
    }
    default:
      fail(`subcomando desconhecido: ${verb}\n\n${HELP}`, 2);
  }
}

try {
  main();
} catch (e) {
  fail(e.message);
}

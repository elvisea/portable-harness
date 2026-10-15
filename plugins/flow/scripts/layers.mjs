#!/usr/bin/env node
// layers — checa as camadas de dados (architecture.dataLayer no .harness/config.json). Rodado pelo `gates`.
import { loadContext } from "./lib/config.mjs";
import { checkDataLayer, formatFinding } from "./lib/layers.mjs";
import { fail, parseArgs, print } from "./lib/sh.mjs";

const HELP = `layers — client do banco só na camada de dados; imports na direção certa

  layers            checa conforme .harness/config.json → architecture.dataLayer
  layers --json     relatório em JSON

Modo error: client do banco fora da camada falha (exit 1); o resto é aviso.
Modo warn: tudo é aviso (exit 0). Modo off ou sem config: não roda.`;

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
const cfg = ctx.config.architecture?.dataLayer;
if (!cfg || (cfg.mode ?? "off") === "off") {
  print("layers: architecture.dataLayer desligado no .harness/config.json");
  process.exit(0);
}

const r = checkDataLayer(ctx.pkgDir, cfg);
if (a.json) print(r, true);
else {
  for (const f of r.findings) print(formatFinding(f));
  const errors = r.findings.filter((f) => f.level === "error").length;
  const warns = r.findings.length - errors;
  print(`layers (${r.mode}): ${errors} erro(s) de client fora da camada, ${warns} aviso(s)${r.mode === "warn" && errors ? " — modo warn, não falha" : ""}`);
}
process.exit(r.ok ? 0 : 1);

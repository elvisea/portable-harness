#!/usr/bin/env node
// layers — checa a arquitetura (architecture.dataLayer, .nest e .next no .harness/config.json). Rodado pelo `gates`.
import { loadContext } from "./lib/config.mjs";
import { checkDataLayer, formatFinding } from "./lib/layers.mjs";
import { fail, parseArgs, print } from "./lib/sh.mjs";
import { checkStructure, checkThemeContrast, structureOn } from "./lib/structure.mjs";

const HELP = `layers — regras de arquitetura do .harness/config.json → architecture

  layers            checa dataLayer, nest e next, os que estiverem ligados
  layers --json     relatório em JSON

dataLayer: client do banco só na camada de dados; imports na direção certa.
nest e next: estrutura de controller, service, repository, view e componentes; no next, também o
contraste do tema (contraste-tema), valor arbitrário e fonte pequena em campo.
Achado em error falha (exit 1); achado em warn só avisa. Sem nada ligado, não roda.`;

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
const arch = ctx.config.architecture ?? {};
const dataLayer = arch.dataLayer;
const on = (c) => (c?.mode ?? "off") !== "off";
if (!on(dataLayer) && !structureOn(arch.nest) && !structureOn(arch.next)) {
  print("layers: nada ligado em architecture no .harness/config.json");
  process.exit(0);
}

const data = on(dataLayer) ? checkDataLayer(ctx.pkgDir, dataLayer) : { findings: [], ok: true };
const structure = checkStructure(ctx.pkgDir, arch, ctx.config.ui);
// contraste-tema é assíncrono: o verificador do pacote de tema (ui.designSystem.theme) entra por import().
const theme = structureOn(arch.next) ? await checkThemeContrast(ctx.pkgDir, arch.next, ctx.config.ui) : [];
// Em dataLayer.mode warn, o achado continua marcado "error", mas não falha: quem decide é `data.ok`.
// Com nest ligado, service-importa-camada-dados cobre o mesmo import.
const dataFindings = structureOn(arch.nest) ? data.findings.filter((f) => f.rule !== "service-importa-select-builder") : data.findings;
const findings = [...dataFindings, ...structure.findings, ...theme];
const ok = data.ok && structure.ok && !theme.some((f) => f.level === "error");
if (a.json) print({ ok, findings }, true);
else {
  for (const f of findings) print(formatFinding(f));
  const errors = findings.filter((f) => f.level === "error").length;
  print(`layers: ${errors} erro(s), ${findings.length - errors} aviso(s)${ok && errors ? " — modo warn, não falha" : ""}`);
}
process.exit(ok ? 0 : 1);

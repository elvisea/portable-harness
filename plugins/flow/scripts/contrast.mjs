#!/usr/bin/env node
// theme-contrast — mede o contraste WCAG dos pares do tema (globals.css) nos temas claro e escuro.
import { readFileSync } from "node:fs";
import { applySkips, checkContrast, DEFAULT_THEMES, defaultPairs, explainMissing, formatReport, projectPairs, readCss } from "./lib/contrast.mjs";

const USAGE = `theme-contrast — contraste WCAG dos pares do tema, nos temas claro e escuro

  theme-contrast [opções] <arquivo.css>...

Os arquivos entram em ordem de cascata (o primeiro é sobrescrito pelos seguintes); o @import relativo de cada
um é lido no lugar.

  --theme nome=sel,sel   define um tema (repetível); o primeiro seletor é a base. Padrão:
                         light=:root,.light,html.light,:root.light e dark=:root,.dark,html.dark,:root.dark
  --ring-opacity 0.5     soma o ring nessa opacidade (ring-ring/50) sobre background e card (repetível)
  --pairs arquivo.json   pares extras ([{ fg, bg, min, kind, fgOpacity?, bgOpacity?, under?, note? }])
                         ou { "pairs": [...], "skip": [{ fg, bg, theme?, reason }] }, o formato de ui.contrast;
                         min padrão 4,5 (text) ou 3 (ui), e skip sem reason é erro de uso
  --only-pairs           usa só os pares de --pairs, sem os padrões
  --json                 saída em JSON ({ ok, results, failures })

Saída: 0 = todos os pares passam; 1 = algum par reprovou ou não pôde ser medido; 2 = uso incorreto.`;

class UsageError extends Error {}

function parse(argv) {
  const o = { files: [], themes: [], ring: [], pairs: null, only: false, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new UsageError(`${a} pede um valor`);
      return v;
    };
    if (a === "--help" || a === "-h") o.help = true;
    else if (a === "--json") o.json = true;
    else if (a === "--only-pairs") o.only = true;
    else if (a === "--pairs") o.pairs = value();
    else if (a === "--theme") {
      const raw = value();
      const eq = raw.indexOf("=");
      const name = eq < 0 ? "" : raw.slice(0, eq);
      const sel = eq < 0 ? "" : raw.slice(eq + 1);
      if (!name || !sel) throw new UsageError(`--theme inválido: ${raw}`);
      o.themes.push({ name, selectors: sel.split(",").map((s) => s.trim()) });
    } else if (a === "--ring-opacity") {
      const n = Number(value());
      if (!(n > 0 && n <= 1)) throw new UsageError("--ring-opacity vai de 0 (exclusivo) a 1");
      o.ring.push(n);
    } else if (a.startsWith("--")) throw new UsageError(`opção desconhecida: ${a}`);
    else o.files.push(a);
  }
  return o;
}

function readExtra(file) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new UsageError(`--pairs: ${e.message}`);
  }
  const raw = Array.isArray(data) ? { pairs: data } : (data ?? {});
  if (!Array.isArray(raw.pairs ?? []) || !Array.isArray(raw.skip ?? [])) throw new UsageError("--pairs: pairs e skip devem ser listas");
  const parsed = projectPairs(raw);
  if (parsed.invalid.length) throw new UsageError(`--pairs: ${parsed.invalid.join("; ")}`);
  return parsed;
}

function main(argv) {
  const o = parse(argv);
  if (o.help) {
    console.log(USAGE);
    return 0;
  }
  if (!o.files.length) throw new UsageError("informe ao menos um arquivo CSS");
  if (o.only && !o.pairs) throw new UsageError("--only-pairs exige --pairs");
  const unresolved = [];
  const css = o.files.map((f) => {
    try {
      const r = readCss(f);
      unresolved.push(...r.unresolved);
      return r.text;
    } catch (e) {
      throw new UsageError(`não li ${f}: ${e.code ?? e.message}`);
    }
  });
  const themes = o.themes.length ? o.themes : DEFAULT_THEMES;
  const extra = o.pairs ? readExtra(o.pairs) : { pairs: [], skip: [] };
  const pairs = [...(o.only ? [] : defaultPairs(css, { themes, ringOpacity: o.ring })), ...extra.pairs];
  const result = explainMissing(applySkips(checkContrast({ css, themes, pairs }), extra.skip), [...new Set(unresolved)]);
  console.log(o.json ? JSON.stringify(result, null, 2) : formatReport(result));
  return result.ok ? 0 : 1;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  console.error(`theme-contrast: ${e.message}${e instanceof UsageError ? `\n\n${USAGE}` : ""}`);
  process.exitCode = 2;
}

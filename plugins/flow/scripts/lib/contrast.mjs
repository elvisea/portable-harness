// Verificador de contraste do tema (WCAG 2.2: 1.4.3 texto e 1.4.11 não texto), sem dependência.
// Interface igual à do verificador do pacote de tema compartilhado, para um substituir o outro sem mudar o gate:
//   checkContrast({ css: string[], themes?, pairs? }) → { ok, results, failures }
// Fórmulas: luminância relativa e razão de contraste da WCAG 2.x (limiar 0,04045, sem arredondar);
// OKLCH → OKLab → LMS → XYZ (D65) → sRGB linear → sRGB pelas matrizes da CSS Color 4 (conversions.js);
// color-mix() pela CSS Color 5 (interpolação com alpha pré-multiplicado).
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { composite, contrastRatio, parseColor, rgba, topLevelSplit } from "./color.mjs";

export { composite, contrastRatio, luminance, oklabToRgb, parseColor, rgbToOklab, toLinear, topLevelSplit } from "./color.mjs";

const WHITE = rgba(1, 1, 1);

// ---------- CSS ----------

/**
 * Regras do CSS (aninhamento e at-rules incluídos): { prelude, ancestors, start, declarations: [[nome, valor,
 * posição]], statements: [texto] }. Comentário vira espaço (as posições batem com o arquivo); `\"` dentro de
 * string não fecha a string.
 */
export function parseRules(css) {
  const rules = [];
  const stack = [];
  let depth = 0;
  let quote = null;
  let buf = "";
  let bufStart = 0;
  let opened = 0;
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  for (let k = 0; k < text.length; k++) {
    const ch = text[k];
    let structural = false;
    if (quote) {
      if (ch === "\\") {
        buf += ch + (text[k + 1] ?? "");
        k++;
        continue;
      }
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else structural = depth === 0 && "{};".includes(ch);
    if (!structural) {
      if (!buf.trim()) bufStart = k;
      buf += ch;
      continue;
    }
    const top = stack.at(-1);
    if (ch === "{") stack.push({ prelude: buf.trim(), start: bufStart, declarations: [], statements: [], order: opened++ });
    else {
      const stmt = buf.trim();
      const i = stmt.indexOf(":");
      if (top && stmt) {
        top.statements.push(stmt);
        if (i > 0 && !stmt.startsWith("@")) top.declarations.push([stmt.slice(0, i).trim(), stmt.slice(i + 1).trim(), bufStart]);
      }
      if (ch === "}" && top) {
        stack.pop();
        rules.push({ prelude: top.prelude, start: top.start, ancestors: stack.map((f) => f.prelude), declarations: top.declarations, statements: top.statements, order: top.order });
      }
    }
    buf = "";
  }
  return rules.sort((a, b) => a.order - b.order).map(({ order, ...r }) => r);
}

/**
 * Temas padrão (convenção do shadcn e do next-themes com `attribute="class"`): `:root` é o claro e `.dark`
 * sobrescreve no escuro, também escrito `html.dark`, `:root.dark` ou `.dark:root`. `.light` vale para quem força o
 * claro por classe. O primeiro seletor é a base; os outros são os do tema.
 */
export const DEFAULT_THEMES = [
  { name: "light", selectors: [":root", ".light", "html.light", ":root.light", ".light:root"] },
  { name: "dark", selectors: [":root", ".dark", "html.dark", ":root.dark", ".dark:root"] },
];

// `@media`, `@supports` e afins não valem como tema base; `@layer` sim.
const selectorsOf = (rule) => topLevelSplit(rule.prelude).map((x) => x.replace(/\s+/g, " "));
const baseContext = (ancestors) => ancestors.every((a) => a.startsWith("@layer"));
const isTheme = (prelude) => /^@theme(\s+inline)?(\s|$)/.test(prelude);

/**
 * Custom properties por tema. `@theme`/`@theme inline` (Tailwind v4) entram primeiro, como base de todos os temas;
 * depois os seletores de cada tema, na ordem do documento (mesma especificidade: vence o último, como no navegador).
 */
export function collectVariables(sources, themes = DEFAULT_THEMES) {
  const rules = sources.flatMap((css) => parseRules(css));
  const result = new Map();
  for (const theme of themes) {
    const vars = new Map();
    const custom = (r) => r.declarations.filter(([n]) => n.startsWith("--"));
    for (const r of rules) if (isTheme(r.prelude) && baseContext(r.ancestors)) for (const [n, v] of custom(r)) vars.set(n, v);
    for (const r of rules) {
      if (!baseContext(r.ancestors) || isTheme(r.prelude)) continue;
      if (selectorsOf(r).some((x) => theme.selectors.includes(x))) for (const [n, v] of custom(r)) vars.set(n, v);
    }
    result.set(theme.name, vars);
  }
  return result;
}

/** `--x` ou, se faltar, o `--color-x` do `@theme`. */
const varName = (vars, name) => {
  const n = `--${String(name).replace(/^--/, "")}`;
  return vars.has(n) || !vars.has(n.replace(/^--/, "--color-")) ? n : n.replace(/^--/, "--color-");
};

/** Resolve `var(--x, fallback)` recursivamente. Lança em ciclo ou variável ausente sem fallback. */
export function resolveVariable(vars, name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`ciclo em ${[...seen, name].join(" → ")}`);
  const raw = vars.get(name);
  if (raw === undefined) throw new Error(`${name} não definida`);
  const next = new Set([...seen, name]);
  let value = raw;
  for (let guard = 0; guard < 50; guard++) {
    const i = value.indexOf("var(");
    if (i < 0) break;
    // acha o parêntese que fecha este var()
    let depth = 0;
    let end = i + 3;
    for (; end < value.length; end++) {
      if (value[end] === "(") depth++;
      else if (value[end] === ")" && --depth === 0) break;
    }
    const [ref, ...rest] = topLevelSplit(value.slice(i + 4, end));
    const fallback = rest.length ? rest.join(",") : undefined;
    const resolved = vars.has(ref) || fallback === undefined ? resolveVariable(vars, ref, next) : fallback;
    value = value.slice(0, i) + resolved + value.slice(end + 1);
  }
  return value;
}

/**
 * Temas que têm regra própria no CSS (além da base `:root`): sem nenhuma, o tema escuro mediria o claro de novo.
 * Devolve os nomes, ex.: ["dark"].
 */
export function themesFound(sources, themes = DEFAULT_THEMES) {
  const rules = sources.flatMap((css) => parseRules(css)).filter((r) => baseContext(r.ancestors) && !isTheme(r.prelude));
  return themes.filter((t) => rules.some((r) => selectorsOf(r).some((x) => t.selectors.slice(1).includes(x)))).map((t) => t.name);
}

/** Linha (1…) da declaração `--name` no bloco do tema (o seletor do tema antes da base `:root`), ou 1. */
export function declarationLine(css, name, theme = DEFAULT_THEMES[0]) {
  const n = `--${String(name).replace(/^--/, "")}`;
  const rules = parseRules(css).filter((r) => !isTheme(r.prelude));
  const own = theme.selectors.slice(1);
  const pick = (sels) => {
    for (const r of rules) {
      if (!selectorsOf(r).some((x) => sels.includes(x))) continue;
      const d = r.declarations.find(([k]) => k === n || k === n.replace(/^--/, "--color-"));
      if (d) return d[2];
    }
    return -1;
  };
  let at = pick(own);
  if (at < 0) at = pick(theme.selectors.slice(0, 1));
  if (at < 0) at = parseRules(css).filter((r) => isTheme(r.prelude)).flatMap((r) => r.declarations).find(([k]) => k === n.replace(/^--/, "--color-"))?.[2] ?? -1;
  return at < 0 ? 1 : String(css).slice(0, at).split("\n").length;
}

/**
 * Lê o CSS trocando cada `@import` relativo (`./brand.css`) pelo conteúdo do arquivo, recursivamente. O `@import`
 * de pacote (`tailwindcss`) e o relativo que não existe ficam como estão. Devolve { text, unresolved: [specs] }.
 */
export function readCss(file, seen = new Set()) {
  const unresolved = [];
  const walk = (f) => {
    if (seen.has(f)) return "";
    seen.add(f);
    return readFileSync(f, "utf8").replace(/@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?[^;]*;/g, (whole, spec) => {
      const target = resolve(dirname(f), spec);
      if (/^\.{1,2}\//.test(spec) && existsSync(target)) return walk(target);
      unresolved.push(spec);
      return whole;
    });
  };
  const text = walk(resolve(file));
  return { text, unresolved: [...new Set(unresolved)] };
}

/** Na variável ausente, acrescenta os `@import` que não foram lidos (a variável pode estar num deles). */
export function explainMissing(result, unresolved = []) {
  if (!unresolved.length) return result;
  const note = (r) => (r.status === "error" && /não definida/.test(r.error ?? "") ? { ...r, error: `${r.error}; import não resolvido: ${unresolved.join(", ")}` } : r);
  return { ...result, results: result.results.map(note), failures: result.failures.map(note) };
}

/**
 * Pares e dispensas do projeto (`ui.contrast` ou o `--pairs` da CLI). Par: `min` padrão 4,5 (`text`) ou 3 (`ui`),
 * e `kind` deduzido do `min`; `reason` vira a nota. Dispensa sem `reason` vai para `invalid`.
 * Devolve { pairs, skip, invalid: [mensagens] }.
 */
export function projectPairs({ pairs = [], skip = [] } = {}) {
  const invalid = [];
  const out = [];
  for (const p of [pairs].flat()) {
    if (!p?.fg || !p?.bg) {
      invalid.push(`par sem fg ou bg: ${JSON.stringify(p)}`);
      continue;
    }
    const kind = p.kind ?? (p.min !== undefined && p.min < TEXT ? "ui" : "text");
    const { reason, ...rest } = p;
    out.push({ ...rest, kind, min: p.min ?? (kind === "ui" ? UI : TEXT), note: p.note ?? reason });
  }
  const valid = [];
  for (const x of [skip].flat()) {
    if (typeof x?.reason === "string" && x.reason.trim() && x.fg && x.bg) valid.push(x);
    else invalid.push(`dispensa de ${x?.fg} sobre ${x?.bg} sem motivo: skip pede fg, bg e reason`);
  }
  return { pairs: out, skip: valid, invalid };
}

// ---------- pares ----------

const TEXT = 4.5;
const UI = 3;
const text = (fg, bg, extra = {}) => ({ fg, bg, min: TEXT, kind: "text", ...extra });
const ui = (fg, bg, extra = {}) => ({ fg, bg, min: UI, kind: "ui", ...extra });
const STATUS = ["destructive", "success", "warning", "info"];

/** Nomes de cor definidos em algum tema, sem o `--` (os do `@theme` sem o `color-`). */
function definedNames(variables) {
  const names = new Set();
  for (const vars of variables.values()) for (const n of vars.keys()) names.add(n.replace(/^--(color-)?/, ""));
  return names;
}

/**
 * Pares padrão para o tema dado, só com os papéis que ele define:
 * - texto (4,5:1): `foreground` sobre `background`; cada `X-foreground` sobre `X`; `foreground` e
 *   `muted-foreground` sobre `background`, `card`, `muted` e `popover`; `destructive`, `success`, `warning` e
 *   `info` como texto sobre `background` e `card`;
 * - não texto (3:1): `input` (borda do campo) e `ring` (foco) sobre `background` e `card`, e o `ring` em cada
 *   opacidade de `ringOpacity` (`ring-ring/50` → 0.5), composto sobre a superfície.
 */
export function defaultPairs(css, { themes = DEFAULT_THEMES, ringOpacity = [] } = {}) {
  const has = definedNames(collectVariables(css, themes));
  const pairs = [text("foreground", "background")];
  for (const n of [...has].sort()) {
    const role = n.replace(/-foreground$/, "");
    if (n !== role && role !== "foreground" && has.has(role)) pairs.push(text(n, role));
  }
  const surfaces = ["background", "card", "muted", "popover"].filter((s) => has.has(s));
  for (const fg of ["foreground", "muted-foreground"].filter((f) => has.has(f))) for (const bg of surfaces) pairs.push(text(fg, bg));
  for (const s of STATUS.filter((r) => has.has(r))) for (const bg of ["background", "card"].filter((b) => has.has(b))) pairs.push(text(s, bg, { note: "texto de status (text-destructive)" }));
  for (const bg of ["background", "card"].filter((b) => has.has(b))) {
    if (has.has("input")) pairs.push(ui("input", bg, { note: "borda do campo" }));
    if (has.has("ring")) {
      pairs.push(ui("ring", bg, { note: "foco" }));
      for (const o of ringOpacity) pairs.push(ui("ring", bg, { fgOpacity: o, note: `foco (ring-ring/${Math.round(o * 100)})` }));
    }
  }
  // um par só uma vez (muted-foreground sobre muted sai das duas listas)
  const seen = new Set();
  return pairs.filter((p) => {
    const k = `${p.fg}|${p.bg}|${p.fgOpacity ?? ""}|${p.bgOpacity ?? ""}`;
    return !seen.has(k) && seen.add(k);
  });
}

// ---------- verificação ----------

const colorOf = (vars, name) => parseColor(resolveVariable(vars, varName(vars, name)));

function measure(vars, pair, theme) {
  try {
    const base = composite(colorOf(vars, pair.under ?? "background"), WHITE);
    const bg = composite(colorOf(vars, pair.bg), base, pair.bgOpacity ?? 1);
    const fg = composite(colorOf(vars, pair.fg), bg, pair.fgOpacity ?? 1);
    const exact = contrastRatio(fg, bg);
    // A comparação usa o valor exato (WCAG: 4,499 não atinge 4,5). A exibição arredonda para duas casas, salvo
    // quando o arredondamento alcançaria o mínimo de um par que reprovou: aí trunca (4,499 → 4,49, nunca 4,50).
    const status = exact >= pair.min ? "pass" : "fail";
    const rounded = Math.round(exact * 100) / 100;
    const ratio = status === "fail" && rounded >= pair.min ? Math.floor(exact * 100) / 100 : rounded;
    return { ...pair, theme, ratio, status };
  } catch (e) {
    return { ...pair, theme, ratio: null, status: "error", error: e.message };
  }
}

/**
 * Mede cada par em cada tema. `css`: os arquivos em ordem de cascata. `themes`: padrão `DEFAULT_THEMES`.
 * `pairs`: padrão `defaultPairs(css)`. `ok` é falso se algum par reprovar ou não puder ser medido.
 */
export function checkContrast({ css, themes = DEFAULT_THEMES, pairs } = {}) {
  if (!Array.isArray(css)) throw new TypeError("checkContrast: css deve ser uma lista de textos CSS");
  const list = pairs ?? defaultPairs(css, { themes });
  const variables = collectVariables(css, themes);
  const results = themes.flatMap((t) => list.map((p) => measure(variables.get(t.name), p, t.name)));
  const failures = results.filter((r) => r.status === "fail" || r.status === "error");
  return { ok: failures.length === 0, results, failures };
}

const sameName = (a, b) => String(a ?? "").replace(/^--/, "") === String(b ?? "").replace(/^--/, "");

/**
 * Dispensa os pares de `skip` ([{ fg, bg, theme?, reason }]): o resultado vira `skipped`, com o motivo, e sai das
 * falhas. Sem `theme`, vale nos dois temas; com `fgOpacity`/`bgOpacity`, só o par nessa opacidade.
 */
export function applySkips(result, skip = []) {
  const match = (r) =>
    skip.find((s) => sameName(s.fg, r.fg) && sameName(s.bg, r.bg) && (!s.theme || s.theme === r.theme) && (s.fgOpacity === undefined || s.fgOpacity === r.fgOpacity) && (s.bgOpacity === undefined || s.bgOpacity === r.bgOpacity));
  const results = result.results.map((r) => {
    const s = r.status === "pass" ? undefined : match(r);
    return s ? { ...r, status: "skipped", reason: s.reason } : r;
  });
  const failures = results.filter((r) => r.status === "fail" || r.status === "error");
  return { ok: failures.length === 0, results, failures };
}

/** `input sobre background (fg/50)`. */
export function describePair(r) {
  const mods = [r.fgOpacity === undefined ? "" : ` fg/${Math.round(r.fgOpacity * 100)}`, r.bgOpacity === undefined ? "" : ` bg/${Math.round(r.bgOpacity * 100)}`].join("");
  return `${r.fg} sobre ${r.bg}${mods}`;
}

/** `1.26:1 (mínimo 3:1, ui; borda do campo)` ou a mensagem de erro. */
export function describeMeasure(r) {
  const measured = r.ratio === null ? (r.error ?? "erro") : `${r.ratio.toFixed(2)}:1`;
  return `${measured} (mínimo ${r.min}:1, ${r.kind}${r.note ? `; ${r.note}` : ""})`;
}

/** Relatório legível: uma linha por par reprovado, ou o resumo quando tudo passa. */
export function formatReport(result) {
  const skipped = result.results.filter((r) => r.status === "skipped").length;
  const tail = skipped ? `, ${skipped} dispensado(s)` : "";
  if (result.ok) return `contraste ok: ${result.results.length} pares medidos${tail}`;
  const lines = result.failures.map((r) => `✗ [${r.theme}] ${describePair(r)}: ${describeMeasure(r)}`);
  return [`contraste: ${result.failures.length} de ${result.results.length} pares reprovados${tail}`, ...lines].join("\n");
}

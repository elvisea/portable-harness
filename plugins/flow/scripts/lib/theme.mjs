// Regras do gate architecture que leem o tema do Next (architecture.next): contraste-tema e a parte de
// input-fonte-pequena que olha o primitivo gerado. As regras por arquivo ficam em structure.mjs.
import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { applySkips, checkContrast, collectVariables, DEFAULT_THEMES, declarationLine, defaultPairs, describeMeasure, describePair, explainMissing, parseRules, projectPairs, readCss, themesFound, topLevelSplit } from "./contrast.mjs";
import { walk } from "./layers.mjs";
import { allowed, BIG_FONT, classNames, INPUT_TAG, levelOf, lineOf, NEXT_DEFAULTS, scan, SMALL_FONT, stripComments, structureOn, tagAttributes } from "./structure.mjs";

/**
 * CSS do tema: `ui.contrast.css` (caminhos relativos ao packageDir) ou, sem ele, cada `app/globals.css` e
 * `src/app/globals.css` dentro das `roots` do Next (em monorepo, um por app). Devolve { files: [{ rel, text, raw,
 * unresolved }], missing: [caminhos configurados que não existem] }.
 */
export function themeCss(dir, next = {}, ui = {}) {
  const cfg = { ...NEXT_DEFAULTS, ...next };
  const read = (rel) => ({ rel, raw: readFileSync(join(dir, rel), "utf8"), ...readCss(join(dir, rel)) });
  const configured = [ui?.contrast?.css ?? []].flat().filter(Boolean);
  if (configured.length) {
    const missing = configured.filter((rel) => !existsSync(join(dir, rel)));
    return { files: configured.filter((rel) => !missing.includes(rel)).map(read), missing };
  }
  const rels = new Set();
  for (const root of cfg.roots) {
    for (const file of walk(join(dir, root), /^globals\.css$/)) {
      const rel = relative(dir, file).split(sep).join("/");
      if (/(^|\/)(src\/)?app\/globals\.css$/.test(rel)) rels.add(rel);
    }
  }
  return { files: [...rels].sort().map(read), missing: [] };
}

// Raiz do app de um arquivo: `apps/web/` para `apps/web/src/app/globals.css` ou `apps/web/components/ui/input.tsx`.
const cssRoot = (rel) => rel.replace(/(?:src\/)?(?:app\/|styles\/)?[^/]+\.css$/, "");
const appRoot = (rel) => rel.replace(/(?:src\/)?(?:features\/[^/]+\/)?components\/.*$/, "");
const sameApp = (fileRel, css) => appRoot(fileRel).startsWith(cssRoot(css.rel));

// Seletor que mira o elemento do campo: `input`, `textarea` ou `select` como tipo (inclusive dentro de `:is()`),
// não `.input-group`, `.select-none` nem `[data-slot="input"]`.
const FIELD_ELEMENT = /(?:^|[\s>+~(,])(?:input|textarea|select)(?![\w-])/;
const FONT_16 = /^(?:max\(\s*)?(?:1[6-9]px|[2-9]\dpx|1(?:\.\d+)?rem|var\(--text-base\b)/;

/** Bloco do CSS do tema que leva o campo a 16 px: `font-size` de 16 px, `1rem` ou `max(16px, …)`, ou `@apply text-base`. */
export function cssInputOverride(text) {
  return parseRules(text).some((r) => {
    if (r.prelude.startsWith("@")) return false;
    if (!topLevelSplit(r.prelude).some((sel) => FIELD_ELEMENT.test(sel))) return false;
    return r.declarations.some(([n, v]) => n === "font-size" && FONT_16.test(v)) || r.statements.some((st) => /^@apply\b/.test(st) && BIG_FONT.test(st));
  });
}

// Primitivo gerado pelo shadcn → componente que o renderiza (no select.tsx, só a função SelectTrigger conta).
const UI_INPUTS = { input: "Input", textarea: "Textarea", select: "SelectTrigger" };

/**
 * `md:text-sm`/`text-sm` no primitivo gerado (`components/ui/input.tsx`, `textarea.tsx`, `SelectTrigger` em
 * `select.tsx`). O shadcn gera assim e a referência manda sobrescrever, não editar o gerado: só é achado quando não
 * há override no mesmo app, nem no CSS do tema (bloco de base com 16 px para `input`, `textarea` ou `select`) nem
 * numa molécula que importa o primitivo e põe `text-base` no próprio `<Input>`.
 */
export function checkUiInputFont(dir, rels, config = {}, css = []) {
  const cfg = { ...NEXT_DEFAULTS, ...config };
  const level = levelOf("input-fonte-pequena", cfg);
  if (level === "off") return [];
  const read = (rel) => stripComments(readFileSync(join(dir, rel), "utf8"));
  const molecules = rels.filter((rel) => /(^|\/)molecules\/.*\.tsx$/.test(rel) && !allowed(rel, cfg));
  const out = [];
  for (const rel of rels) {
    const m = rel.match(/(^|\/)components\/ui\/(input|textarea|select)\.tsx$/);
    if (!m || allowed(rel, cfg)) continue;
    if (css.some((c) => sameApp(rel, c) && cssInputOverride(c.text))) continue;
    const text = read(rel);
    const fn = UI_INPUTS[m[2]];
    const start = m[2] === "select" ? text.search(/function\s+SelectTrigger\b|SelectTrigger\s*=/) : 0;
    if (start < 0) continue;
    const end = m[2] === "select" ? text.slice(start + 1).search(/\nfunction\s|\nconst\s+\w+\s*=/) : -1;
    const body = end < 0 ? text.slice(start) : text.slice(start, start + 1 + end);
    const small = body.match(SMALL_FONT);
    if (!small) continue;
    const wrapped = molecules.some((mol) => {
      if (!appRoot(mol).startsWith(appRoot(rel))) return false;
      const t = read(mol);
      if (!new RegExp(`from\\s*["'][^"']*(?:^|/)ui/${m[2]}["']`).test(t)) return false;
      return [...t.matchAll(INPUT_TAG)].some((tag) => tag[1] === fn && BIG_FONT.test(classNames(tagAttributes(t, tag.index + tag[0].length))));
    });
    if (wrapped) continue;
    out.push({ file: rel, line: lineOf(text, start + body.indexOf(small[0])), level, rule: "input-fonte-pequena", message: `${fn} gerado com ${small[0]} e sem override: campo abaixo de 16 px faz o iOS dar zoom no foco; sobrescreva num wrapper em components/molecules (text-base no <${fn}>) ou no bloco de base do tema, sem editar o gerado (stack:nextjs → references/design-system.md)` });
  }
  return out;
}

const RING_OPACITY = /(?<![\w-])(?:[\w-]+:)*(?:ring|outline)-ring\/(\d{1,3})(?![\w-])/g;

/** Opacidades do ring usadas no projeto (`ring-ring/50`, `outline-ring/50` no CSS do shadcn) → [0.5]. */
function ringOpacities(texts) {
  const set = new Set();
  for (const t of texts) for (const m of t.matchAll(RING_OPACITY)) if (Number(m[1]) > 0 && Number(m[1]) < 100) set.add(Number(m[1]) / 100);
  return [...set].sort();
}

/** Alvo de `exports` para o subcaminho, com as condições do `import()` do Node (`import`, `node`, `default`). */
function exportTarget(exports, subpath) {
  const pick = (t) => {
    if (typeof t === "string") return t;
    if (Array.isArray(t)) return t.map(pick).find(Boolean) ?? null;
    if (t && typeof t === "object") {
      for (const [k, v] of Object.entries(t)) if (["import", "node", "default"].includes(k)) return pick(v);
    }
    return null;
  };
  if (typeof exports === "string" || Array.isArray(exports)) return subpath === "." ? pick(exports) : null;
  if (!exports || typeof exports !== "object") return null;
  const keys = Object.keys(exports);
  if (!keys.some((k) => k.startsWith("."))) return subpath === "." ? pick(exports) : null;
  return exports[subpath] === undefined ? null : pick(exports[subpath]);
}

/** Pasta do pacote instalado, subindo de `dir` pelos `node_modules`, como o Node. */
function packageDir(dir, name) {
  for (let d = dir; ; ) {
    const candidate = join(d, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    const up = join(d, "..");
    if (up === d) return null;
    d = up;
  }
}

/** Arquivo do subcaminho de um pacote instalado (`<pacote>/test`), pelo `exports`; sem `exports`, o caminho direto. */
function resolveExport(dir, name, sub) {
  const root = packageDir(dir, name);
  if (!root) return null;
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (pkg.exports === undefined) {
    const direct = [join(root, sub), join(root, `${sub}.js`), join(root, `${sub}.mjs`), join(root, sub, "index.js")].find(existsSync);
    return direct ?? null;
  }
  const target = exportTarget(pkg.exports, `./${sub}`);
  return target ? join(root, target) : null;
}

/**
 * Verificador do pacote de tema (`ui.designSystem.theme`), se instalado no projeto e com a mesma interface
 * (`<pacote>/test` exportando `checkContrast`). Pacote ausente ou sem `./test`: null, vale o embutido sem aviso.
 * Pacote que existe mas não carrega: `{ error }`, que o gate mostra como aviso antes de cair no embutido.
 */
async function packageVerifier(dir, ui) {
  const name = ui?.designSystem?.theme;
  if (typeof name !== "string" || !name) return null;
  let file;
  try {
    file = resolveExport(dir, name, "test");
  } catch (e) {
    return { name, error: `package.json de ${name} ilegível: ${e.message}` };
  }
  if (!file) return null;
  let mod;
  try {
    mod = await import(pathToFileURL(file).href);
  } catch (e) {
    return { name, error: `${name}/test não carregou: ${e.message.split("\n")[0]}` };
  }
  if (typeof mod.checkContrast !== "function") return { name, error: `${name}/test não exporta checkContrast` };
  let theme = null;
  const css = resolveExport(dir, name, "theme.css");
  if (css && existsSync(css)) theme = readFileSync(css, "utf8");
  return { name, mod, theme };
}

/**
 * Projeto com tema escuro em uso: `dark:` nas classes, o script de tema do `stack:nextjs` (`themeScript` ou
 * `classList.toggle("dark"` nos fontes) ou `next-themes` no package.json (projetos que ainda não migraram).
 */
function usesDark(dir, sources) {
  if (sources.some((t) => /(?<![\w-])dark:/.test(t) || /\bthemeScript\b|classList\.toggle\(\s*["'`]dark["'`]/.test(t))) return true;
  try {
    const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    return Boolean(p.dependencies?.["next-themes"] ?? p.devDependencies?.["next-themes"]);
  } catch {
    return false;
  }
}

/** Algum tema define `--background` ou `--foreground` (ou o `--color-*` do `@theme`)? Sem nenhum, o projeto ainda não tem tema. */
function hasBaseTokens(css) {
  const names = ["--background", "--foreground", "--color-background", "--color-foreground"];
  return [...collectVariables(css).values()].some((vars) => names.some((n) => vars.has(n)));
}

/**
 * Regra `contraste-tema`: mede os pares do tema (padrão + `ui.contrast.pairs`, menos `ui.contrast.skip`) nos temas
 * claro e escuro, com o verificador do pacote de `ui.designSystem.theme` ou o embutido (lib/contrast.mjs).
 */
export async function checkThemeContrast(dir, next = {}, ui = {}) {
  const cfg = { ...NEXT_DEFAULTS, ...next };
  const level = levelOf("contraste-tema", cfg);
  if (level === "off") return [];
  const out = [];
  const add = (file, line, message, lvl = level) => out.push({ file, line, level: lvl, rule: "contraste-tema", message });
  const { files, missing } = themeCss(dir, cfg, ui);
  for (const rel of missing) add(rel, 1, `${rel} de ui.contrast.css não existe`);
  if (!files.length && !missing.length) {
    add(".", 1, "CSS do tema não encontrado (app/globals.css ou src/app/globals.css nas roots do Next); declare ui.contrast.css", "warn");
    return out;
  }
  const project = projectPairs(ui?.contrast ?? {});
  for (const msg of project.invalid) add(".harness/config.json", 1, `ui.contrast: ${msg}`);
  const code = scan(dir, cfg.roots).map((rel) => ({ rel, text: readFileSync(join(dir, rel), "utf8") }));
  const sources = code.filter((f) => f.rel.endsWith(".tsx")).map((f) => f.text);
  let pkg = await packageVerifier(dir, ui);
  if (pkg?.error) {
    add(".harness/config.json", 1, `ui.designSystem.theme: ${pkg.error}; medido com o verificador embutido`, "warn");
    pkg = null;
  }
  const dark = usesDark(dir, code.map((f) => f.text));
  for (const { rel, text, raw, unresolved } of files) {
    const ringOpacity = ringOpacities([...sources, text]);
    const css = pkg?.theme ? [pkg.theme, text] : [text];
    // import relativo que não existe: o tema pode estar nele, e o explainMissing aponta o import no erro
    if (!unresolved.some((u) => /^\.{1,2}\//.test(u)) && !hasBaseTokens(css)) {
      add(rel, 1, "tema sem tokens de cor (nenhum de --background, --foreground, --color-background nem --color-foreground); o contraste não foi medido. Defina a paleta (ex.: shadcn init) ou declare ui.contrast.css", "warn");
      continue;
    }
    if (dark && !themesFound(css).includes("dark")) {
      add(rel, 1, `tema escuro não encontrado (nenhum de ${DEFAULT_THEMES[1].selectors.slice(1).join(", ")}) e o projeto usa dark:, o script de tema ou next-themes; o escuro não foi medido`, "warn");
    }
    let result;
    try {
      const base = pkg
        ? typeof pkg.mod.defaultPairs === "function"
          ? pkg.mod.defaultPairs(css, { ringOpacity })
          : [...(pkg.mod.DEFAULT_PAIRS ?? []), ...ringOpacity.flatMap((o) => ["background", "card"].map((bg) => ({ fg: "ring", bg, min: 3, kind: "ui", fgOpacity: o, note: `foco (ring-ring/${Math.round(o * 100)})` })))]
        : defaultPairs(css, { ringOpacity });
      result = explainMissing(applySkips((pkg ? pkg.mod.checkContrast : checkContrast)({ css, pairs: [...base, ...project.pairs] }), project.skip), unresolved);
    } catch (e) {
      add(rel, 1, `verificador ${pkg ? `de ${pkg.name}` : "embutido"} falhou: ${e.message}`);
      continue;
    }
    const by = pkg ? ` (verificador de ${pkg.name})` : "";
    const themeOf = (name) => DEFAULT_THEMES.find((t) => t.name === name) ?? DEFAULT_THEMES[0];
    for (const r of result.failures) {
      add(rel, declarationLine(raw, r.fg, themeOf(r.theme)), `[${r.theme}] ${describePair(r)}: ${describeMeasure(r)}${by}; corrija a paleta ou, se for exceção real, ui.contrast.skip com o motivo`);
    }
  }
  return out;
}

/** As regras de tema do Next: contraste-tema e input-fonte-pequena no primitivo gerado. */
export async function checkTheme(dir, next, ui = {}) {
  if (!structureOn(next)) return [];
  const cfg = { ...NEXT_DEFAULTS, ...next };
  const rels = scan(dir, cfg.roots);
  const font = levelOf("input-fonte-pequena", cfg) === "off" ? [] : checkUiInputFont(dir, rels, cfg, themeCss(dir, cfg, ui).files);
  return [...font, ...(await checkThemeContrast(dir, cfg, ui))];
}

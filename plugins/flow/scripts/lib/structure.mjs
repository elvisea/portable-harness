// Checagem determinística da estrutura do Nest e do Next (stack:nestjs e stack:nextjs → references/architecture.md §10).
// Cada regra vale off | warn | error: architecture.<stack>.rules.<regra> vence architecture.<stack>.mode.
import { readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { globToRegExp, ORM_BUILDER, walk } from "./layers.mjs";

export const NEST_DEFAULTS = { mode: "off", roots: ["src"], rules: {}, allow: [], supportServices: [] };
export const NEXT_DEFAULTS = { mode: "off", roots: ["."], rules: {}, allow: [] };

// Sinal, não violação certa: mesmo com mode "error" ficam em aviso, salvo regra explícita em `rules`.
const WARN_ONLY = new Set(["service-metodo-publico", "componentes-sem-niveis", "componente-importa-view-model", "arquivo-solto-em-view", "cor-crua", "valor-arbitrario", "input-fonte-pequena"]);

export const NEST_RULES = ["controller-um-handler", "controller-sem-docs", "service-metodo-publico", "service-importa-camada-dados", "repository-sem-builder"];
export const NEXT_RULES = ["view-importa-repository", "feature-importa-interno", "elemento-nativo", "layout-fora-do-template", "cor-crua", "componentes-sem-niveis", "componente-importa-view-model", "arquivo-solto-em-view", "contraste-tema", "valor-arbitrario", "input-fonte-pequena"];

const LEVELS = new Set(["atoms", "molecules", "organisms", "templates", "ui"]);
const LIFECYCLE = /^(on(Module|Application)|before(Application|Module))/;
const TS_OR_TSX = /\.[cm]?tsx?$/;
// Cor da paleta do Tailwind (`bg-blue-500`, `dark:text-emerald-400`, `bg-red-500/10`) em vez de token semântico do tema.
const RAW_COLOR = /(?<![\w-])(?:bg|text|border(?:-[tblrxyse])?|ring(?:-offset)?|inset-ring|fill|stroke|from|via|to|outline|divide|decoration|shadow|inset-shadow|drop-shadow|text-shadow|accent|caret|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)(?![\w-])/g;

// Valor arbitrário de tamanho, espaço, fonte, raio ou cor (`h-[44px]`, `p-[13px]`, `text-[13px]`, `rounded-[10px]`,
// `bg-[#fff]`). Grupo 1: utilitário (com o `-` de negativo); grupo 2: valor entre colchetes (Tailwind não aceita
// espaço nele; `_` é o espaço).
const SPACING = "p|px|py|pt|pb|pl|pr|ps|pe|m|mx|my|mt|mb|ml|mr|ms|me|gap|gap-x|gap-y|space-x|space-y|inset|inset-x|inset-y|top|left|right|bottom|start|end";
const ARBITRARY = new RegExp(`(?<![\\w-])(-?(?:w|h|size|min-w|min-h|max-h|${SPACING}|text|leading|rounded(?:-(?:[tblrse]|tl|tr|bl|br|ss|se|es|ee))?|bg|border(?:-[tblrxyse])?|ring|outline|fill|stroke|from|via|to|decoration|accent|caret|divide))-\\[([^\\]\\s]+)\\]`, "g");
const SIZE_UTILITY = new RegExp(`^-?(?:w|h|size|min-w|min-h|max-h|${SPACING}|text|leading|rounded.*)$`);
// `calc()` que mistura unidade relativa (`100vw-2rem`, `100%-44px`) depende da tela: não é token que falta.
const RELATIVE_IN_CALC = /calc\(.*\d(?:%|vw|vh|dvh|svh|lvh|dvw|svw|lvw|ch|fr|cqw|cqh)/;
// Token ou valor do ambiente: `[var(--x)]`, `[env(safe-area-inset-bottom)]`, `[--spacing(4)]`, `calc` com algum desses.
const TOKEN_VALUE = /var\(|env\(|--spacing\(|theme\(|^--/;
const COLOR_VALUE = /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color|color-mix)\()/i;
// Só unidade absoluta conta: `%`, `ch`, `vh`, `dvh`, `fr` são relativos e ficam fora.
const ABSOLUTE_LENGTH = /\d(?:px|rem|em|pt)(?![a-z])/;
// Fonte pequena em campo: `text-sm`, `text-xs`, com qualquer variante (`md:text-sm`).
export const SMALL_FONT = /(?<![\w-])(?:[\w-]+:)*text-(?:xs|sm)(?![\w-])/;
export const BIG_FONT = /(?<![\w-])(?:[\w-]+:)*text-(?:base|lg|xl)(?![\w-])/;
// `<Input`, `<Input<Form>` (genérico) e afins; `<InputGroup` não.
export const INPUT_TAG = /<(Input|Textarea|SelectTrigger)(?=[\s/>]|<)/g;
// Texto para gente (placeholder, alt, title, aria-label) não é classe: some antes das regras de classe.
const TEXT_ATTR = /\b(?:placeholder|alt|title|aria-label|aria-description|aria-placeholder)=(?:"[^"\n]*"|'[^'\n]*')/g;
export const blankTextAttrs = (text) => text.replace(TEXT_ATTR, (m) => m.replace(/[^\n]/g, " "));

/** Valor arbitrário que deveria ser token: tamanho, fonte e raio com unidade absoluta; cor em qualquer utilitário. */
function arbitraryToken(utility, raw) {
  const value = raw.replace(/^(length|color|size|number|percentage):/, "");
  if (TOKEN_VALUE.test(value) || RELATIVE_IN_CALC.test(value)) return false;
  if (COLOR_VALUE.test(value)) return !SIZE_UTILITY.test(utility) || utility === "text";
  if (/^-?(?:space-[xy])$/.test(utility) && !ABSOLUTE_LENGTH.test(value)) return false;
  return SIZE_UTILITY.test(utility) && ABSOLUTE_LENGTH.test(value);
}

/**
 * Atributos de uma tag JSX a partir de `start` (logo depois do nome), até o `>` fora de chaves e aspas. Pula o
 * genérico (`<Input<Form> …`).
 */
export function tagAttributes(text, start) {
  let depth = 0;
  let quote = null;
  if (text[start] === "<") {
    let g = 0;
    for (; start < text.length; start++) {
      if (text[start] === "<") g++;
      else if (text[start] === ">" && --g === 0) break;
    }
    start++;
  }
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return text.slice(start, i);
  }
  return text.slice(start);
}

/** Valores de `className`/`class` dos atributos (string ou expressão entre chaves), juntos. */
export function classNames(attrs) {
  const out = [];
  for (const m of attrs.matchAll(/\bclass(?:Name)?\s*=\s*/g)) {
    let i = m.index + m[0].length;
    const open = attrs[i];
    if (open === '"' || open === "'") {
      const end = attrs.indexOf(open, i + 1);
      out.push(attrs.slice(i + 1, end < 0 ? attrs.length : end));
    } else if (open === "{") {
      let depth = 0;
      const from = i;
      for (; i < attrs.length; i++) {
        if (attrs[i] === "{") depth++;
        else if (attrs[i] === "}" && --depth === 0) break;
      }
      out.push(attrs.slice(from + 1, i));
    }
  }
  return out.join(" ");
}

/** Stack ligada: `mode` diferente de off, ou alguma regra ligada em `rules`. */
export const structureOn = (cfg) => !!cfg && ((cfg.mode ?? "off") !== "off" || Object.values(cfg.rules ?? {}).some((v) => v !== "off"));

export const levelOf = (rule, cfg) => cfg.rules[rule] ?? (cfg.mode === "error" && WARN_ONLY.has(rule) ? "warn" : cfg.mode);
export const lineOf = (text, index) => text.slice(0, index).split("\n").length;
export const allowed = (rel, cfg) => cfg.allow.some((g) => globToRegExp(g).test(rel));

/**
 * Apaga comentários, mantendo as posições. Aspas simples e duplas valem só até o fim da linha, porque texto de JSX
 * tem apóstrofo; template literal pode ter várias linhas. Regex literal não é entendido.
 */
export function stripComments(text) {
  let out = "";
  let quote = null;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (quote) {
      if (c === "\\") {
        out += text.slice(i, i + 2);
        i += 2;
        continue;
      }
      if (c === quote || (c === "\n" && quote !== "`")) quote = null;
      out += c;
      i++;
    } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const close = text[i + 1] === "/" ? text.indexOf("\n", i) : text.indexOf("*/", i + 2) + 2;
      const end = close < (text[i + 1] === "/" ? 0 : 2) ? text.length : close;
      out += text.slice(i, end).replace(/[^\n]/g, " ");
      i = end;
    } else {
      if (c === "'" || c === '"' || c === "`") quote = c;
      out += c;
      i++;
    }
  }
  return out;
}

/** `import`/`export ... from`, com `type` quando só traz tipos. */
function imports(text) {
  const out = [];
  const re = /(?:^|\n)\s*(import|export)\b([^'";=]*?)\bfrom\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(text))) {
    // `export function f() {}` sem `from` pode emendar no import seguinte: vale o último statement.
    const clause = m[2].split(/\n\s*(?:import|export)\b/).pop().trim();
    const named = clause.match(/^\{([\s\S]*)\}$/);
    const allTypes = named && named[1].split(",").map((s) => s.trim()).filter(Boolean).every((s) => s.startsWith("type "));
    out.push({ spec: m[3], line: lineOf(text, m.index + m[0].indexOf(m[3])), typeOnly: clause.startsWith("type ") || !!allTypes });
  }
  return out;
}

/**
 * Métodos no primeiro nível de uma classe, fora de parênteses (parâmetros do construtor não contam), um por nome
 * (sobrecarga não repete). Limites conhecidos: decorator na mesma linha do método e propriedade arrow não são vistos.
 */
function classMethods(text) {
  const out = [];
  let braces = 0;
  let parens = 0;
  let inClass = false;
  let opened = false;
  let offset = 0;
  const seen = new Set();
  for (const line of text.split("\n")) {
    if (inClass && braces === 1 && parens === 0) {
      const m = line.match(/^\s*((?:(?:public|protected|private|static|abstract|override|async|get|set)\s+)*)([A-Za-z_$][\w$]*)\s*(?:<[^>\n]*>)?\(/);
      if (m && m[2] !== "constructor" && !seen.has(m[2])) {
        seen.add(m[2]);
        out.push({ name: m[2], modifiers: m[1], index: offset });
      }
    }
    if (!inClass && /\bclass\s+\w+/.test(line)) inClass = true;
    for (const c of line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "")) {
      if (c === "{") braces++;
      else if (c === "}") braces--;
      else if (c === "(") parens++;
      else if (c === ")") parens--;
      if (inClass && c === "{") opened = true;
      if (inClass && opened && braces === 0) inClass = opened = false;
    }
    offset += line.length + 1;
  }
  return out;
}

export function checkNestFile(rel, raw, config = {}) {
  const cfg = { ...NEST_DEFAULTS, ...config };
  const text = stripComments(raw);
  const out = [];
  const at = (rule, line, message) => {
    const level = levelOf(rule, cfg);
    if (level !== "off") out.push({ file: rel, line, level, rule, message });
  };
  if (allowed(rel, cfg)) return out;

  if (/\.controller\.[cm]?ts$/.test(rel)) {
    const handlers = [...text.matchAll(/@(Get|Post|Put|Patch|Delete|Options|Head|All)\(/g)];
    if (handlers.length > 1) at("controller-um-handler", lineOf(text, handlers[1].index), `${handlers.length} handlers HTTP; o padrão é um controller por rota`);
    if (handlers.length && !/@\w+Docs\(/.test(text)) at("controller-sem-docs", lineOf(text, handlers[0].index), "sem decorator @<X>Docs(); a documentação da rota fica em docs/");
  }

  const inServices = /(^|\/)services\//.test(rel) && /\.service\.[cm]?ts$/.test(rel);
  if (inServices && !cfg.supportServices.some((g) => globToRegExp(g).test(rel))) {
    for (const m of classMethods(text)) {
      if (m.name === "execute" || LIFECYCLE.test(m.name) || /private|protected/.test(m.modifiers)) continue;
      at("service-metodo-publico", lineOf(text, m.index), `método público ${m.name}() além de execute(); service de apoio entra em architecture.nest.supportServices`);
    }
  }

  if (/(^|\/)(services|mappers)\//.test(rel)) {
    for (const { spec, line, typeOnly } of imports(text)) {
      if (!typeOnly && (/\.(select|sql)(\.[cm]?js)?$/.test(spec) || ORM_BUILDER.test(spec))) at("service-importa-camada-dados", line, `importa ${spec}; select, builder e sql são internos da camada de dados`);
    }
  }

  if (/\.repository\.[cm]?ts$/.test(rel)) {
    for (const m of text.matchAll(/\.\.\.\([^()\n]*(?:\?|&&)|\bwhere\.\w+\s*=(?!=)/g)) at("repository-sem-builder", lineOf(text, m.index), "where com regra no repository; monte em <entidade>-prisma.builder.ts");
  }
  return out;
}

/** Resolve `spec` relativo ao arquivo; alias e pacote ficam como estão. */
const resolveSpec = (rel, spec) => (spec.startsWith(".") ? posix.join(posix.dirname(rel), spec) : spec);
const featureOf = (path) => path.match(/(?:^|\/)features\/([^/]+)\//)?.[1] ?? null;

export function checkNextFile(rel, raw, config = {}) {
  const cfg = { ...NEXT_DEFAULTS, ...config };
  const text = stripComments(raw);
  const out = [];
  const at = (rule, line, message) => {
    const level = levelOf(rule, cfg);
    if (level !== "off") out.push({ file: rel, line, level, rule, message });
  };
  if (allowed(rel, cfg)) return out;

  const isUi = /(^|\/)components\/ui\//.test(rel);
  const isViewOrComponent = /(^|\/)(view|components)\//.test(rel);
  const isComponent = /(^|\/)components\//.test(rel) && !isUi;
  const isLowLevel = /(^|\/)components\/(atoms|molecules|templates)\//.test(rel);
  const own = featureOf(rel);

  for (const { spec, line, typeOnly } of imports(text)) {
    const target = resolveSpec(rel, spec);
    if (isViewOrComponent && !isUi && !typeOnly && /(^|\/)repository(\/|$)/.test(target)) {
      at("view-importa-repository", line, `importa valor de ${spec}; a view recebe tudo por props (import de tipo é permitido)`);
    }
    if (isComponent && !typeOnly && /(^|\/)view-model(\/|$)/.test(target) && (isLowLevel || !/(^|\/)use-[^/]*$/.test(target))) {
      at("componente-importa-view-model", line, `importa ${spec}; só organismo chama view-model, e só o hook use-* da interação dele`);
    }
    const other = target.match(/(?:^|\/)features\/([^/]+)\/(?:[^/]+\/)*(view|view-model)(\/|$)/);
    if (own && other && other[1] !== own) at("feature-importa-interno", line, `importa ${other[2]}/ da feature ${other[1]}; entre features só repository, domain, routes e components`);
  }

  if (/\.tsx$/.test(rel) && !isUi) {
    for (const m of text.matchAll(/<(button|select|textarea|table)[\s>]|type="(date|time|datetime-local|checkbox|radio)"/g)) {
      at("elemento-nativo", lineOf(text, m.index), `elemento nativo ${m[1] ? `<${m[1]}>` : `input ${m[2]}`} fora de components/ui; use o componente do shadcn`);
    }
    const isTestOrStory = /(\.(test|spec|stories)\.tsx$|(^|\/)__tests__\/)/.test(rel);
    for (const m of isTestOrStory ? [] : text.matchAll(RAW_COLOR)) {
      at("cor-crua", lineOf(text, m.index), `${m[0]} fora de components/ui; use o token do tema (bg-primary, text-muted-foreground) ou crie um (--success)`);
    }
    const classes = isTestOrStory ? "" : blankTextAttrs(text);
    for (const m of isTestOrStory ? [] : classes.matchAll(ARBITRARY)) {
      if (arbitraryToken(m[1], m[2])) at("valor-arbitrario", lineOf(text, m.index), `${m[0]} é valor arbitrário fora de components/ui; use o token do tema (h-control, size-target, text-sm, rounded-md, bg-primary) ou crie um (stack:nextjs → references/design-system.md)`);
    }
    for (const m of isTestOrStory ? [] : text.matchAll(INPUT_TAG)) {
      const small = classNames(tagAttributes(text, m.index + m[0].length)).match(SMALL_FONT);
      if (small) at("input-fonte-pequena", lineOf(text, m.index), `<${m[1]}> com ${small[0]}: campo abaixo de 16 px faz o iOS dar zoom no foco; deixe o tamanho do componente (stack:nextjs → references/design-system.md)`);
    }
    if (!/(^|\/)components\/templates\//.test(rel)) {
      // Limite de elemento interno em unidade relativa a ele (max-w-[85%], max-w-[60ch]) é permitido; largura fixa vira token.
      for (const m of text.matchAll(/<main[\s>]|max-w-(?:screen|xs|sm|md|lg|[0-9]?xl|\[(?![\d.]+(?:%|ch)\]))/g)) {
        at("layout-fora-do-template", lineOf(text, m.index), `${m[0].startsWith("<") ? "<main>" : m[0]} fora de components/templates; página e largura vêm do template`);
      }
    }
  }
  return out;
}

/** Pasta `components/` com arquivo fora dos níveis atômicos. Um achado por pasta, não por arquivo. */
export function checkComponentLevels(rels, config = {}) {
  const cfg = { ...NEXT_DEFAULTS, ...config };
  const level = levelOf("componentes-sem-niveis", cfg);
  if (level === "off") return [];
  const hits = new Map();
  for (const rel of rels) {
    if (allowed(rel, cfg) || !/\.tsx$/.test(rel)) continue;
    const m = rel.match(/^(.*?(?:^|\/)components)\/([^/]+)(\/|$)/);
    if (m && !LEVELS.has(m[2]) && !hits.has(m[1])) hits.set(m[1], rel);
  }
  return [...hits].map(([dir, rel]) => ({ file: rel, line: 1, level, rule: "componentes-sem-niveis", message: `${dir}/ sem pastas de nível (atoms, molecules, organisms); variante "pastas por área" pede ADR e esta regra em off` }));
}

/**
 * Arquivo em `features/<f>/…/view/` que não é a view do fluxo (`<fluxo>-view.tsx`) nem teste. Peça usada por uma tela
 * só mora em `features/<f>/components/<nível>/` (§5), não em `view/` (passos de wizard, cards, seções).
 */
export function checkViewFiles(rels, config = {}) {
  const cfg = { ...NEXT_DEFAULTS, ...config };
  const level = levelOf("arquivo-solto-em-view", cfg);
  if (level === "off") return [];
  // features/<f>/<fluxo>/view/… ou features/<f>/view/…; a view é um *-view.tsx direto em view/ (o prefixo é do projeto).
  const inView = /(?:^|\/)features\/[^/]+\/(?:[^/]+\/)?view\/(.+)$/;
  const support = /(\.(test|spec|stories)\.[cm]?tsx?$)|(^|\/)__tests__\/|(^|\/)test-utils\.[cm]?tsx?$/;
  return rels
    .filter((rel) => !allowed(rel, cfg) && TS_OR_TSX.test(rel) && !support.test(rel))
    .filter((rel) => {
      const m = rel.match(inView);
      if (!m) return false;
      return !/^[^/]+-view\.tsx$/.test(m[1]);
    })
    .map((rel) => ({ file: rel, line: 1, level, rule: "arquivo-solto-em-view", message: "em view/ fica só a view (*-view.tsx direto na pasta); peça de uma tela só vai para features/<f>/components/<nível>/ (§5)" }));
}

/** Varre as `roots` de uma stack. */
export function scan(dir, roots) {
  const rels = [];
  for (const root of roots) {
    for (const file of walk(join(dir, root), TS_OR_TSX)) rels.push(relative(dir, file).split(sep).join("/"));
  }
  return rels;
}

export function checkStructure(dir, { nest, next } = {}) {
  const findings = [];
  if (structureOn(nest)) {
    const cfg = { ...NEST_DEFAULTS, ...nest };
    for (const rel of scan(dir, cfg.roots)) findings.push(...checkNestFile(rel, readFileSync(join(dir, rel), "utf8"), cfg));
  }
  if (structureOn(next)) {
    const cfg = { ...NEXT_DEFAULTS, ...next };
    const rels = scan(dir, cfg.roots);
    for (const rel of rels) findings.push(...checkNextFile(rel, readFileSync(join(dir, rel), "utf8"), cfg));
    findings.push(...checkComponentLevels(rels, cfg), ...checkViewFiles(rels, cfg));
  }
  return { findings, ok: !findings.some((f) => f.level === "error") };
}

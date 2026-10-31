// Checagem determinística da estrutura do Nest e do Next (stack:nestjs e stack:nextjs → references/architecture.md §10).
// Cada regra vale off | warn | error: architecture.<stack>.rules.<regra> vence architecture.<stack>.mode.
import { readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { globToRegExp, walk } from "./layers.mjs";

export const NEST_DEFAULTS = { mode: "off", roots: ["src"], rules: {}, allow: [], supportServices: [] };
export const NEXT_DEFAULTS = { mode: "off", roots: ["."], rules: {}, allow: [] };

// Sinal, não violação certa: mesmo com mode "error" ficam em aviso, salvo regra explícita em `rules`.
const WARN_ONLY = new Set(["service-metodo-publico", "componentes-sem-niveis"]);

export const NEST_RULES = ["controller-um-handler", "controller-sem-docs", "service-metodo-publico", "service-importa-camada-dados", "repository-sem-builder"];
export const NEXT_RULES = ["view-importa-repository", "feature-importa-interno", "elemento-nativo", "layout-fora-do-template", "componentes-sem-niveis"];

const LEVELS = new Set(["atoms", "molecules", "organisms", "templates", "ui"]);
const LIFECYCLE = /^(on(Module|Application)|before(Application|Module))/;
const TS_OR_TSX = /\.[cm]?tsx?$/;

const levelOf = (rule, cfg) => cfg.rules[rule] ?? (cfg.mode === "error" && WARN_ONLY.has(rule) ? "warn" : cfg.mode);
const lineOf = (text, index) => text.slice(0, index).split("\n").length;
const allowed = (rel, cfg) => cfg.allow.some((g) => globToRegExp(g).test(rel));

/** Apaga comentários de bloco e de linha inteira, mantendo as posições. URL em string não é comentário. */
function stripComments(text) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  return text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/^\s*\/\/.*$/gm, blank);
}

/** `import`/`export ... from`, com `type` quando só traz tipos. */
function imports(text) {
  const out = [];
  const re = /(?:^|\n)\s*(import|export)\b([^'"]*?)from\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(text))) {
    const clause = m[2].trim();
    const named = clause.match(/^\{([\s\S]*)\}$/);
    const allTypes = named && named[1].split(",").map((s) => s.trim()).filter(Boolean).every((s) => s.startsWith("type "));
    out.push({ spec: m[3], line: lineOf(text, m.index + m[0].indexOf(m[3])), typeOnly: clause.startsWith("type ") || !!allTypes });
  }
  return out;
}

/** Métodos no primeiro nível de uma classe, fora de parênteses (parâmetros do construtor não contam). */
function classMethods(text) {
  const out = [];
  let braces = 0;
  let parens = 0;
  let inClass = false;
  let offset = 0;
  for (const line of text.split("\n")) {
    if (inClass && braces === 1 && parens === 0) {
      const m = line.match(/^\s*((?:(?:public|protected|private|static|abstract|override|async)\s+)*)([A-Za-z_$][\w$]*)\s*(?:<[^>\n]*>)?\(/);
      if (m && m[2] !== "constructor") out.push({ name: m[2], modifiers: m[1], index: offset });
    }
    if (!inClass && /\bclass\s+\w+/.test(line)) inClass = true;
    for (const c of line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "")) {
      if (c === "{") braces++;
      else if (c === "}") braces--;
      else if (c === "(") parens++;
      else if (c === ")") parens--;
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
    for (const { spec, line } of imports(text)) {
      if (/\.(select|sql)(\.[cm]?js)?$|-prisma\.builder(\.[cm]?js)?$/.test(spec)) at("service-importa-camada-dados", line, `importa ${spec}; select, builder e sql são internos da camada de dados`);
    }
  }

  if (/\.repository\.[cm]?ts$/.test(rel)) {
    for (const m of text.matchAll(/\.\.\.\(|\bwhere\.\w+\s*=(?!=)/g)) at("repository-sem-builder", lineOf(text, m.index), "where com regra no repository; monte em <entidade>-prisma.builder.ts");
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
  const own = featureOf(rel);

  for (const { spec, line, typeOnly } of imports(text)) {
    const target = resolveSpec(rel, spec);
    if (isViewOrComponent && !isUi && !typeOnly && /(^|\/)repository(\/|$)/.test(target)) {
      at("view-importa-repository", line, `importa valor de ${spec}; a view recebe tudo por props (import de tipo é permitido)`);
    }
    const other = target.match(/(?:^|\/)features\/([^/]+)\/(?:[^/]+\/)*(view|view-model)(\/|$)/);
    if (own && other && other[1] !== own) at("feature-importa-interno", line, `importa ${other[2]}/ da feature ${other[1]}; entre features só repository, domain, routes e components`);
  }

  if (/\.tsx$/.test(rel) && !isUi) {
    for (const m of text.matchAll(/<(button|select|textarea|table)[\s>]|type="(date|time|datetime-local|checkbox|radio)"/g)) {
      at("elemento-nativo", lineOf(text, m.index), `elemento nativo ${m[1] ? `<${m[1]}>` : `input ${m[2]}`} fora de components/ui; use o componente do shadcn`);
    }
    if (!/(^|\/)components\/templates\//.test(rel)) {
      for (const m of text.matchAll(/<main[\s>]|max-w-(?:screen|xs|sm|md|lg|[0-9]?xl|\[)/g)) {
        at("layout-fora-do-template", lineOf(text, m.index), `${m[0].trim()} fora de components/templates; página e largura vêm do template`);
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
    const m = rel.match(/^(.*?(?:^|\/)components)\/([^/]+)(\/|$)/) ?? rel.match(/^(components)\/([^/]+)(\/|$)/);
    if (m && !LEVELS.has(m[2]) && !hits.has(m[1])) hits.set(m[1], rel);
  }
  return [...hits].map(([dir, rel]) => ({ file: rel, line: 1, level, rule: "componentes-sem-niveis", message: `${dir}/ sem pastas de nível (atoms, molecules, organisms); variante "pastas por área" pede ADR e esta regra em off` }));
}

/** Varre as `roots` de uma stack. */
function scan(dir, roots) {
  const rels = [];
  for (const root of roots) {
    for (const file of walk(join(dir, root), TS_OR_TSX)) rels.push(relative(dir, file).split(sep).join("/"));
  }
  return rels;
}

export function checkStructure(dir, { nest, next } = {}) {
  const findings = [];
  if (nest && (nest.mode ?? "off") !== "off") {
    const cfg = { ...NEST_DEFAULTS, ...nest };
    for (const rel of scan(dir, cfg.roots)) findings.push(...checkNestFile(rel, readFileSync(join(dir, rel), "utf8"), cfg));
  }
  if (next && (next.mode ?? "off") !== "off") {
    const cfg = { ...NEXT_DEFAULTS, ...next };
    const rels = scan(dir, cfg.roots);
    for (const rel of rels) findings.push(...checkNextFile(rel, readFileSync(join(dir, rel), "utf8"), cfg));
    findings.push(...checkComponentLevels(rels, cfg));
  }
  return { findings, ok: !findings.some((f) => f.level === "error") };
}

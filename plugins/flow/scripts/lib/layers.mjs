// Checagem determinística das camadas de dados (stack:nestjs → references/architecture.md):
// só a camada de dados injeta o client do banco; imports seguem a direção select → interface → builder → repository.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const LAYER_DEFAULTS = {
  mode: "off", // error | warn | off
  client: ["PrismaService"], // classes ou tokens do client do banco (Drizzle: o token, ex.: "DB")
  allow: [], // globs de infra autorizada a injetar o client (ex.: "src/modules/health/**")
  roots: ["src"],
  layerDirs: ["repositories"],
};

// Builder de query do ORM (`<entidade>-prisma.builder`, `<entidade>-drizzle.builder`). Builder de outra coisa
// (mensagem, e-mail, relatório) não é da camada de dados.
export const ORM_BUILDER = /[.-](prisma|drizzle)\.builder(\.[cm]?js)?$/;
const TEST_FILE = /\.(spec|test|e2e-spec|stories)\.[cm]?tsx?$/;
const SKIP_DIRS = new Set(["node_modules", "dist", "build", ".next", "coverage", "testing", "__tests__", "test"]);

/** Converte glob simples (`**`, `*`, `?`) em RegExp sobre caminho com `/`. */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
      i += glob[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

export function* walk(dir, ext = /\.[cm]?ts$/) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    const full = join(dir, name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue; // symlink quebrado
    }
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(name) && !name.startsWith(".")) yield* walk(full, ext);
    } else if (ext.test(name) && !name.endsWith(".d.ts") && !TEST_FILE.test(name)) yield full;
  }
}

const lineOf = (text, index) => text.slice(0, index).split("\n").length;
const segments = (rel) => rel.split("/");

/** Arquivo da camada de dados: dentro de uma pasta `layerDirs` ou `*.repository.ts`. */
export function isDataLayer(rel, layerDirs) {
  return segments(rel).slice(0, -1).some((s) => layerDirs.includes(s)) || /\.repository\.[cm]?ts$/.test(rel);
}

const inDir = (rel, dir) => segments(rel).slice(0, -1).includes(dir);

function imports(text) {
  const out = [];
  const re = /(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(text))) out.push({ spec: m[1], line: lineOf(text, m.index + m[0].indexOf(m[1])) });
  return out;
}

/**
 * Analisa um arquivo. Devolve achados { file, line, level: "error"|"warn", rule, message }.
 * `error` só para client do banco fora da camada de dados; o resto é aviso.
 */
export function checkFile(rel, text, cfg) {
  const out = [];
  const add = (index, level, rule, message) => out.push({ file: rel, line: lineOf(text, index), level, rule, message });
  const dataLayer = isDataLayer(rel, cfg.layerDirs);
  const allowed = cfg.allow.some((g) => globToRegExp(g).test(rel));

  if (!dataLayer && !allowed) {
    for (const c of cfg.client) {
      const name = c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      // Injeção por tipo no construtor (`private readonly prisma: PrismaService`) ou por token (`@Inject(DB)`).
      const re = new RegExp(`@Inject\\(\\s*${name}\\s*\\)|\\b(?:private|protected|public|readonly)\\s+(?:readonly\\s+)?\\w+\\s*:\\s*${name}\\b`, "g");
      let m;
      while ((m = re.exec(text))) {
        add(m.index, "error", "client-fora-da-camada", `${c} injetado fora da camada de dados; dependa do repository (ou registre a infra em architecture.dataLayer.allow)`);
      }
    }
  }

  for (const { spec, line } of imports(text)) {
    const at = (level, rule, message) => out.push({ file: rel, line, level, rule, message });
    const isSelect = /\.select(\.[cm]?js)?$/.test(spec);
    const isBuilder = ORM_BUILDER.test(spec);
    if ((inDir(rel, "services") || inDir(rel, "mappers")) && (isSelect || isBuilder)) {
      at("warn", "service-importa-select-builder", `importa ${spec}; select e builder são internos da camada de dados`);
    }
    if (dataLayer && spec.startsWith(".") && /(^|\/)(services|dtos|mappers)\//.test(spec)) {
      at("warn", "repository-importa-camada-acima", `importa ${spec}; a camada de dados não depende de services, dtos ou mappers`);
    }
    if (/\.select\.[cm]?ts$/.test(rel) && (/\.repository(\.interface)?(\.[cm]?js)?$|(^|\/)services\//.test(spec) || ORM_BUILDER.test(spec))) {
      at("warn", "select-com-ciclo", `importa ${spec}; o select não importa repository, interface, builder nem services`);
    }
  }
  // Uma linha que casa dois padrões (`@Inject(X) private x: X`) vira um achado só.
  const seen = new Set();
  return out.filter((f) => {
    const k = `${f.line}|${f.rule}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

/** Varre `roots` a partir de `dir`. */
export function checkDataLayer(dir, config = {}) {
  const cfg = { ...LAYER_DEFAULTS, ...config };
  const findings = [];
  for (const root of cfg.roots) {
    for (const file of walk(join(dir, root))) {
      const rel = relative(dir, file).split(sep).join("/");
      findings.push(...checkFile(rel, readFileSync(file, "utf8"), cfg));
    }
  }
  const errors = cfg.mode === "error" ? findings.filter((f) => f.level === "error") : [];
  return { mode: cfg.mode, findings, ok: errors.length === 0 };
}

export const formatFinding = (f) => `${f.level === "error" ? "✗" : "!"} ${f.file}:${f.line} — ${f.message} [${f.rule}]`;

// Descobre os workspaces de um monorepo JS/TS: pnpm-workspace.yaml (packages e catálogos) ou o campo
// `workspaces` do package.json (npm, yarn, bun). Só a biblioteca padrão do Node.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const SKIP_DIRS = new Set(["node_modules", ".git", ".turbo", ".next", "dist", "build", "coverage", "out"]);
export const DEP_FIELDS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
export const SCAN_LIMIT = 5000;

const unquote = (s) => s.trim().replace(/^(['"])(.*)\1$/, "$2");
const stripComment = (line) => line.replace(/\s+#.*$/, "").replace(/^\s*#.*$/, "");

/** Mapa em linha do YAML (`{zod: ^4, "@types/node": ^22}`) → objeto. Sem aninhamento. */
export function parseFlowMap(text) {
  const inner = text.trim().replace(/^\{|\}$/g, "");
  const out = {};
  for (const part of inner.split(",")) {
    const kv = part.match(/^\s*(['"]?[^'":]+['"]?)\s*:\s*(.+?)\s*$/);
    if (kv) out[unquote(kv[1])] = unquote(kv[2]);
  }
  return out;
}

const isFlowMap = (v) => /^\{.*\}$/.test(v.trim());
const flowList = (v) => v.replace(/^\[|\]$/g, "").split(",").map(unquote).filter(Boolean);

/**
 * Lê o subconjunto do pnpm-workspace.yaml que interessa: `packages` (lista, com ou sem recuo, ou em
 * linha) e `catalog` / `catalogs.<nome>` (mapas pacote → versão, em bloco ou em linha). Ignora o resto.
 * Devolve { packages: string[], catalogs: { default?: {}, [nome]: {} } }.
 */
export function parsePnpmWorkspace(text) {
  const out = { packages: [], catalogs: {} };
  let section = null; // "packages" | "catalog" | "catalogs"
  let named = null; // nome do catálogo dentro de `catalogs:`
  let namedIndent = -1;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw);
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    const body = line.trim();
    // Item de lista na coluna 0 (`packages:\n- apps/*`) continua a seção atual.
    if (indent === 0 && body.startsWith("-") && section === "packages") {
      out.packages.push(unquote(body.replace(/^-\s*/, "")));
      continue;
    }
    if (indent === 0) {
      const key = body.match(/^([\w-]+):\s*(.*)$/);
      section = key && ["packages", "catalog", "catalogs"].includes(key[1]) ? key[1] : null;
      named = null;
      const value = key?.[2] ?? "";
      if (section === "packages" && value.startsWith("[")) {
        out.packages.push(...flowList(value));
        section = null;
      } else if (section === "catalog" && isFlowMap(value)) {
        out.catalogs.default = { ...out.catalogs.default, ...parseFlowMap(value) };
        section = null;
      }
      continue;
    }
    if (section === "packages") {
      const item = body.match(/^-\s*(.+)$/);
      if (item) out.packages.push(unquote(item[1]));
    } else if (section === "catalog") {
      const kv = body.match(/^(['"]?[^'":]+['"]?):\s*(.+)$/);
      if (kv) (out.catalogs.default ??= {})[unquote(kv[1])] = unquote(kv[2]);
    } else if (section === "catalogs") {
      const kv = body.match(/^(['"]?[^'":]+['"]?):\s*(.*)$/);
      if (!kv) continue;
      const [key, value] = [unquote(kv[1]), kv[2]];
      if (named === null || indent <= namedIndent) {
        // nome de catálogo: em bloco (`react18:`) ou em linha (`react18: {react: ^18}`)
        named = key;
        namedIndent = indent;
        out.catalogs[named] = { ...out.catalogs[named], ...(isFlowMap(value) ? parseFlowMap(value) : {}) };
      } else if (value) {
        out.catalogs[named][key] = unquote(value);
      }
    }
  }
  return out;
}

export function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Gerenciador do monorepo e se ele entende o protocolo `workspace:` (pnpm, yarn ≥ 2 e bun sim;
 * npm e yarn 1 não). Ordem: `packageManager` do package.json, depois o lockfile.
 */
export function detectManager(root, pkg = readJson(join(root, "package.json")) ?? {}) {
  const has = (f) => existsSync(join(root, f));
  let name = null;
  let version = null;
  const pm = typeof pkg.packageManager === "string" ? pkg.packageManager.match(/^(npm|pnpm|yarn|bun)@(\d+)/) : null;
  if (pm) [name, version] = [pm[1], Number(pm[2])];
  else if (has("pnpm-workspace.yaml") || has("pnpm-lock.yaml")) name = "pnpm";
  else if (has("bun.lock") || has("bun.lockb")) name = "bun";
  else if (has("yarn.lock")) [name, version] = ["yarn", has(".yarnrc.yml") ? 2 : 1];
  else if (has("package-lock.json")) name = "npm";
  const workspaceProtocol = name === "pnpm" || name === "bun" || (name === "yarn" && (version ?? 2) >= 2);
  return { name, version, workspaceProtocol };
}

/** Padrões de workspace, catálogos, origem e gerenciador. */
export function workspaceConfig(root) {
  const pkg = readJson(join(root, "package.json")) ?? {};
  const manager = detectManager(root, pkg);
  const yaml = join(root, "pnpm-workspace.yaml");
  if (existsSync(yaml)) return { source: "pnpm-workspace.yaml", manager, ...parsePnpmWorkspace(readFileSync(yaml, "utf8")) };
  const ws = pkg.workspaces;
  const packages = Array.isArray(ws) ? ws : (ws?.packages ?? []);
  // bun aceita catálogos em workspaces.catalog(s) e no nível de cima do package.json
  const catalogs = {};
  if (pkg.catalog) catalogs.default = { ...pkg.catalog };
  Object.assign(catalogs, pkg.catalogs ?? {});
  if (ws && !Array.isArray(ws)) {
    if (ws.catalog) catalogs.default = { ...catalogs.default, ...ws.catalog };
    Object.assign(catalogs, ws.catalogs ?? {});
  }
  return { source: ws ? "package.json" : null, manager, packages, catalogs };
}

const segmentRe = (seg) => new RegExp(`^${seg.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", "[^/]*").replaceAll("?", "[^/]")}$`);

/** Expande um padrão de workspace (`apps/*`, `packages/**`, `tools/cli`) em pastas relativas à raiz. */
export function expandPattern(root, pattern) {
  const parts = pattern.replace(/^\.\//, "").replace(/\/+$/, "").split("/").filter(Boolean);
  const found = [];
  const walk = (dir, i, depth) => {
    if (i === parts.length) {
      if (existsSync(join(root, dir, "package.json"))) found.push(dir);
      return;
    }
    const seg = parts[i];
    if (seg === "**") {
      walk(dir, i + 1, depth); // zero níveis
      if (depth >= 6) return;
      for (const e of subdirs(join(root, dir))) walk(join(dir, e), i, depth + 1);
      return;
    }
    if (!/[*?]/.test(seg)) {
      if (existsSync(join(root, dir, seg))) walk(join(dir, seg), i + 1, depth);
      return;
    }
    const re = segmentRe(seg);
    for (const e of subdirs(join(root, dir))) if (re.test(e)) walk(join(dir, e), i + 1, depth);
  };
  walk("", 0, 0);
  return [...new Set(found.map((d) => d.split(sep).join("/")))];
}

function subdirs(abs) {
  try {
    return readdirSync(abs, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith("."))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

/** Prefixo de pasta de app normalizado: `./apps`, `apps\\web` → `apps/`, `apps/web/`. */
export const normalizePrefix = (p) => `${p.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/+$/, "")}/`;

/**
 * Lista os workspaces: [{ dir, name, pkg, isApp }]. `appPrefixes` decide quem é app (folha do grafo:
 * ninguém depende dele), por padrão as pastas sob `apps/`. Padrões com `!` excluem.
 */
export function discoverWorkspaces(root, { appPrefixes = ["apps/"] } = {}) {
  const cfg = workspaceConfig(root);
  const prefixes = appPrefixes.map(normalizePrefix);
  const include = cfg.packages.filter((p) => !p.startsWith("!"));
  const exclude = cfg.packages.filter((p) => p.startsWith("!")).map((p) => p.slice(1));
  const dirs = new Set(include.flatMap((p) => expandPattern(root, p)));
  for (const p of exclude) for (const d of expandPattern(root, p)) dirs.delete(d);
  const workspaces = [...dirs].sort().map((dir) => {
    const pkg = readJson(join(root, dir, "package.json")) ?? {};
    return { dir, name: pkg.name ?? null, pkg, isApp: prefixes.some((pre) => `${dir}/`.startsWith(pre)) };
  });
  return { ...cfg, workspaces };
}

const SOURCE_EXT = /\.(?:[cm]?[jt]sx?)$/;

/**
 * Arquivos de código de um workspace (sem node_modules, saídas de build, pastas ocultas e os outros
 * workspaces aninhados em `workspaceDirs`). Devolve { files, truncated }.
 */
export function sourceFiles(root, dir, { workspaceDirs = new Set(), limit = SCAN_LIMIT } = {}) {
  const files = [];
  let truncated = false;
  const walk = (rel) => {
    if (files.length >= limit) return void (truncated = true);
    let entries;
    try {
      entries = readdirSync(join(root, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".") || SKIP_DIRS.has(e.name)) continue;
      const child = join(rel, e.name);
      const posix = child.split(sep).join("/");
      if (e.isDirectory()) {
        if (!workspaceDirs.has(posix)) walk(child);
      } else if (SOURCE_EXT.test(e.name) && !e.name.endsWith(".d.ts")) {
        let size;
        try {
          size = statSync(join(root, child)).size; // symlink quebrado: ignora
        } catch {
          continue;
        }
        if (size >= 1_000_000) continue;
        if (files.length >= limit) return void (truncated = true);
        files.push(posix);
      }
    }
  };
  walk(dir);
  return { files, truncated };
}

// Strings são mantidas (é nelas que está o especificador); comentários de linha e de bloco somem.
const COMMENTS_OR_STRINGS = /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const IMPORT_RE = /(?:^|[;\s}])(?:import|export)\b[^"'`;]*?\bfrom\s*["']([^"']+)["']|(?:^|[;\s])import\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|\brequire\s*\(\s*["']([^"']+)["']\s*\)/gm;

/** Especificadores importados por um arquivo (import, export … from, import(), require()), sem comentários. */
export function importsOf(text) {
  const code = text.replace(COMMENTS_OR_STRINGS, (m, str) => str ?? "");
  return [...code.matchAll(IMPORT_RE)].map((m) => m[1] ?? m[2] ?? m[3] ?? m[4]);
}

export const rel = (root, abs) => relative(root, abs).split(sep).join("/");

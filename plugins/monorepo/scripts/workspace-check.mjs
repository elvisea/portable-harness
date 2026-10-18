#!/usr/bin/env node
// workspace-check: confere a saúde de um monorepo JS/TS (pnpm, npm, yarn ou bun workspaces).
// Uso: workspace-check [--root <dir>] [--apps <prefixo>]… [--json] [--graph] [--no-imports] [--strict]
// Sai com 1 quando há erro (ou aviso, com --strict). Só lê arquivos: não instala nem altera nada.
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { discoverWorkspaces, normalizePrefix } from "./lib/discover.mjs";
import { checkWorkspaces, RULES } from "./lib/rules.mjs";

const HELP = `workspace-check — saúde de um monorepo (fronteiras, protocolo workspace:, catálogo, ciclos, imports)

  --root <dir>     raiz do monorepo (padrão: pasta atual)
  --apps <prefixo> pastas que são apps, folhas do grafo (padrão: apps/; repita para mais de um)
  --graph          mostra os workspaces e as dependências internas
  --json           saída em JSON ({ workspaces, findings })
  --no-imports     não varre o código (só os package.json)
  --strict         avisos também fazem sair com 1
  --rules          lista as regras`;

export function parseArgs(argv) {
  const o = { root: process.cwd(), apps: [], json: false, graph: false, imports: true, strict: false, rules: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--root") o.root = argv[++i];
    else if (a === "--apps") o.apps.push(normalizePrefix(argv[++i] ?? ""));
    else if (a === "--json") o.json = true;
    else if (a === "--graph") o.graph = true;
    else if (a === "--no-imports") o.imports = false;
    else if (a === "--strict") o.strict = true;
    else if (a === "--rules") o.rules = true;
    else if (a === "-h" || a === "--help") o.help = true;
    else throw new Error(`opção desconhecida: ${a}`);
  }
  if (!o.apps.length) o.apps = ["apps/"];
  o.root = resolve(o.root);
  return o;
}

export function run(o, log = console.log) {
  if (o.help) return log(HELP), 0;
  if (o.rules) {
    for (const [id, text] of Object.entries(RULES)) log(`${id.padEnd(26)} ${text}`);
    return 0;
  }
  const found = discoverWorkspaces(o.root, { appPrefixes: o.apps });
  if (!found.source) {
    log("Nenhum workspace: sem pnpm-workspace.yaml nem \"workspaces\" no package.json.");
    return 1;
  }
  if (!found.workspaces.length) {
    log(`✗ ${found.source} não lista nenhum workspace existente (padrões: ${found.packages.join(", ") || "nenhum"}). Confira o arquivo.`);
    return 1;
  }
  const findings = checkWorkspaces(o.root, found, { scanImports: o.imports });
  const errors = findings.filter((f) => f.level === "error");
  const warns = findings.filter((f) => f.level === "warn");

  if (o.json) {
    const workspaces = found.workspaces.map((w) => ({ dir: w.dir, name: w.name, app: w.isApp, internal: internalDeps(w, found.workspaces) }));
    log(JSON.stringify({ source: found.source, manager: found.manager, workspaces, findings }, null, 2));
  } else {
    const pm = found.manager.name ? `${found.manager.name}${found.manager.version ? ` ${found.manager.version}` : ""}` : "gerenciador não detectado";
    log(`${found.workspaces.length} workspaces (${found.source}, ${pm}); apps: ${o.apps.join(", ")}`);
    if (o.graph) {
      for (const w of found.workspaces) {
        const deps = internalDeps(w, found.workspaces);
        log(`  ${w.isApp ? "app" : "pkg"}  ${(w.name ?? "?").padEnd(28)} ${w.dir}${deps.length ? `  → ${deps.join(", ")}` : ""}`);
      }
    }
    for (const f of [...errors, ...warns]) log(`${f.level === "error" ? "✗" : "!"} [${f.rule}]${f.workspace ? ` ${f.workspace}:` : ""} ${f.message}`);
    log(errors.length || warns.length ? `${errors.length} erro(s), ${warns.length} aviso(s)` : "ok: nenhum problema");
  }
  return errors.length || (o.strict && warns.length) ? 1 : 0;
}

function internalDeps(ws, all) {
  const names = new Set(all.map((w) => w.name).filter(Boolean));
  const deps = { ...ws.pkg.dependencies, ...ws.pkg.devDependencies, ...ws.pkg.optionalDependencies };
  return Object.keys(deps).filter((d) => names.has(d)).sort();
}

// Executado direto (node workspace-check.mjs ou bin/workspace-check), não quando importado pelos testes.
const entry = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : "";
if (import.meta.url === entry) {
  try {
    process.exitCode = run(parseArgs(process.argv.slice(2)));
  } catch (e) {
    console.error(`workspace-check: ${e.message}`);
    process.exitCode = 2;
  }
}

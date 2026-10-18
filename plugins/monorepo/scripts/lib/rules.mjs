// Regras de saúde de um monorepo JS/TS. Cada achado: { rule, level: "error"|"warn", workspace, message }.
import { readFileSync } from "node:fs";
import { dirname, join, normalize, sep } from "node:path";
import { DEP_FIELDS, importsOf, SCAN_LIMIT, sourceFiles } from "./discover.mjs";

export const RULES = {
  "no-name": "workspace sem `name` no package.json",
  "duplicate-name": "dois workspaces com o mesmo `name`",
  "internal-protocol": "dependência interna sem o protocolo `workspace:` (pnpm, yarn ≥ 2, bun)",
  "app-as-dependency": "um workspace depende de um app (apps são folhas do grafo)",
  cycle: "ciclo de dependências entre workspaces",
  "catalog-missing": "`catalog:` aponta para entrada que não existe no catálogo",
  "undeclared-import": "código importa um workspace que não está nas dependências do package.json",
  "cross-workspace-relative": "import relativo que sai do workspace (../../packages/…)",
  "version-drift": "a mesma dependência externa com versões diferentes entre workspaces",
  "app-not-private": "app sem `\"private\": true`",
  "no-entry": "pacote interno sem `exports`, `main` nem `module`",
  "scan-limit": "workspace com arquivos demais: a varredura de imports parou no limite",
};

const depsOf = (pkg) => {
  const out = [];
  for (const field of DEP_FIELDS) for (const [name, spec] of Object.entries(pkg[field] ?? {})) out.push({ field, name, spec: String(spec) });
  return out;
};

/** Nome do pacote a partir de um especificador (`@a/b/sub` → `@a/b`, `x/y` → `x`). */
export function packageOf(spec) {
  if (spec.startsWith(".") || spec.startsWith("/") || spec.startsWith("node:")) return null;
  const parts = spec.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

export function checkWorkspaces(root, { workspaces, catalogs, manager = { workspaceProtocol: true } }, { scanImports = true } = {}) {
  const findings = [];
  const add = (rule, level, workspace, message) => findings.push({ rule, level, workspace, message });
  const byName = new Map();
  const valid = []; // workspaces com nome único: os duplicados ficam fora do grafo para não misturar arestas

  for (const ws of workspaces) {
    if (!ws.name) {
      add("no-name", "error", ws.dir, `${ws.dir}/package.json sem "name"`);
      continue;
    }
    if (byName.has(ws.name)) {
      add("duplicate-name", "error", ws.dir, `"${ws.name}" também em ${byName.get(ws.name).dir}; este fica fora das outras checagens`);
      continue;
    }
    byName.set(ws.name, ws);
    valid.push(ws);
  }

  // Dependências internas, protocolo e catálogo
  const graph = new Map(); // nome → Set(nomes internos de que depende)
  const external = new Map(); // dep externa → Map(spec → [workspaces])
  for (const ws of valid) {
    const edges = new Set();
    for (const { field, name, spec } of depsOf(ws.pkg)) {
      const target = byName.get(name);
      if (target) {
        if (field === "peerDependencies") continue;
        edges.add(name);
        if (manager.workspaceProtocol && !spec.startsWith("workspace:")) {
          add("internal-protocol", "error", ws.dir, `${field}.${name}: "${spec}" — use "workspace:*" para ligar ao pacote local`);
        }
        if (target.isApp) add("app-as-dependency", "error", ws.dir, `depende do app ${name} (${target.dir}); extraia o código comum para um pacote em packages/`);
        continue;
      }
      if (spec.startsWith("catalog:")) {
        const cat = spec.slice("catalog:".length) || "default";
        if (!catalogs[cat]?.[name]) add("catalog-missing", "error", ws.dir, `${field}.${name}: "${spec}" não existe no catálogo "${cat}"`);
        continue;
      }
      if (/^(workspace|link|file|portal|patch|npm|git\+|github|https?):/.test(spec) || field === "peerDependencies") continue;
      if (!external.has(name)) external.set(name, new Map());
      const specs = external.get(name);
      specs.set(spec, [...(specs.get(spec) ?? []), ws.dir]);
    }
    graph.set(ws.name, edges);

    if (ws.isApp && ws.pkg.private !== true) add("app-not-private", "warn", ws.dir, `adicione "private": true (app não se publica)`);
    if (!ws.isApp && !ws.pkg.exports && !ws.pkg.main && !ws.pkg.module) {
      add("no-entry", "warn", ws.dir, `defina "exports" (ou "main"/"types") para os outros workspaces importarem`);
    }
  }

  for (const [name, specs] of external) {
    if (specs.size < 2) continue;
    const list = [...specs].map(([spec, dirs]) => `${spec} (${dirs.join(", ")})`).join(" × ");
    add("version-drift", "warn", null, `${name}: ${list} — alinhe as versões ou mova para o catálogo (catalog:)`);
  }

  for (const members of findCycles(graph)) add("cycle", "error", null, `${members.join(", ")} dependem uns dos outros em ciclo`);

  if (scanImports) findings.push(...checkImports(root, valid, byName, workspaces, manager));
  return findings;
}

/**
 * Componentes fortemente conexos com mais de um workspace (ou com dependência de si mesmo), pelo
 * algoritmo de Tarjan: linear no tamanho do grafo. Cada ciclo sai uma vez, com os nomes ordenados.
 */
export function findCycles(graph) {
  let index = 0;
  const idx = new Map();
  const low = new Map();
  const stack = [];
  const onStack = new Set();
  const out = [];
  const strong = (v) => {
    idx.set(v, index);
    low.set(v, index++);
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!idx.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v), idx.get(w)));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1 || graph.get(v)?.has(v)) out.push(comp.sort());
    }
  };
  for (const v of [...graph.keys()].sort()) if (!idx.has(v)) strong(v);
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

function checkImports(root, workspaces, byName, all, manager) {
  const protocol = manager.workspaceProtocol ? "workspace:*" : "*";
  const findings = [];
  const seen = new Set();
  const rootAbs = normalize(root);
  const workspaceDirs = new Set(all.map((w) => w.dir));
  // Dono de um caminho = o workspace de prefixo mais longo (workspace aninhado vence o de fora).
  const owners = [...all].map((w) => ({ dir: w.dir, abs: normalize(join(root, w.dir)) })).sort((a, b) => b.abs.length - a.abs.length);
  const ownerOf = (abs) => owners.find((o) => abs === o.abs || abs.startsWith(o.abs + sep))?.dir ?? null;

  for (const ws of workspaces) {
    const declared = new Set(depsOf(ws.pkg).map((d) => d.name));
    const { files, truncated } = sourceFiles(root, ws.dir, { workspaceDirs });
    if (truncated) findings.push({ rule: "scan-limit", level: "warn", workspace: ws.dir, message: `mais de ${SCAN_LIMIT} arquivos de código: os imports foram conferidos só nos primeiros` });
    for (const file of files) {
      let text;
      try {
        text = readFileSync(join(root, file), "utf8");
      } catch {
        continue;
      }
      for (const spec of importsOf(text)) {
        if (spec.startsWith(".")) {
          const target = normalize(join(root, dirname(file), spec));
          if (!target.startsWith(rootAbs + sep) && target !== rootAbs) continue; // fora do repo: não é deste checador
          if (ownerOf(target) === ws.dir) continue;
          const key = `rel|${file}|${spec}`;
          if (seen.has(key)) continue;
          seen.add(key);
          findings.push({ rule: "cross-workspace-relative", level: "error", workspace: ws.dir, message: `${file}: "${spec}" sai do workspace; importe pelo nome do pacote` });
          continue;
        }
        const pkg = packageOf(spec);
        if (!pkg || pkg === ws.name || !byName.has(pkg) || declared.has(pkg)) continue;
        const key = `und|${ws.dir}|${pkg}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({ rule: "undeclared-import", level: "error", workspace: ws.dir, message: `${file} importa "${pkg}" sem declarar; adicione "${pkg}": "${protocol}"` });
      }
    }
  }
  return findings;
}

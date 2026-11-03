// Registro local de achados do harness (.harness/.findings.jsonl, fora do git): problemas cuja causa está no
// harness, contornados no meio de uma tarefa do projeto. O /flow:pr lista e, com OK, vira issue no harness.
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { randomBytes } from "node:crypto";

export const FINDINGS_FILE = join(".harness", ".findings.jsonl");

const readJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};

/**
 * Versões dos plugins instalados, pelos plugin.json. `pluginRoot` é a pasta do flow: no cache do Claude Code
 * (<marketplace>/<plugin>/<versão>/) os irmãos ficam em ../../<p>/<versão>; no repo do harness, em ../<p>.
 */
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?$/;

/** Compara versões semver (pré-release antes da versão final). */
export function cmpSemver(a, b) {
  const x = SEMVER.exec(a);
  const y = SEMVER.exec(b);
  if (!x || !y) return String(a).localeCompare(String(b));
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
  if (x[4] === y[4]) return 0;
  return x[4] ? (y[4] ? x[4].localeCompare(y[4]) : -1) : 1;
}

export function pluginVersions(pluginRoot) {
  const out = {};
  const add = (dir) => {
    const m = readJson(join(dir, ".claude-plugin", "plugin.json"));
    if (m?.name && typeof m.version === "string" && !out[m.name]) out[m.name] = m.version;
  };
  const ls = (d) => {
    try {
      return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(d, e.name));
    } catch {
      return [];
    }
  };
  add(pluginRoot);
  if (SEMVER.test(basename(pluginRoot))) {
    // Cache do Claude Code: a versão mais recente de cada plugin irmão.
    for (const p of ls(dirname(dirname(pluginRoot)))) {
      const versions = ls(p).filter((d) => SEMVER.test(basename(d))).sort((a, b) => cmpSemver(basename(b), basename(a)));
      if (versions.length) add(versions[0]);
    }
  } else {
    for (const sib of ls(dirname(pluginRoot))) add(sib); // repo do harness: plugins/<p>
  }
  return out;
}

/** { list, bad }: registros válidos e linhas ilegíveis (preservadas nas regravações). */
function readRaw(root) {
  const f = join(root, FINDINGS_FILE);
  const list = [];
  const bad = [];
  if (!existsSync(f)) return { list, bad };
  for (const l of readFileSync(f, "utf8").split("\n")) {
    if (!l.trim()) continue;
    try {
      list.push(JSON.parse(l));
    } catch {
      bad.push(l); // linha corrompida não derruba o registro
    }
  }
  return { list, bad };
}

export const readFindings = (root) => readRaw(root).list;

/** Acrescenta um achado; devolve o registro gravado (com id). */
export function addFinding(root, entry) {
  const f = join(root, FINDINGS_FILE);
  mkdirSync(dirname(f), { recursive: true });
  const rec = { id: randomBytes(3).toString("hex"), at: new Date().toISOString(), ...entry };
  appendFileSync(f, JSON.stringify(rec) + "\n");
  return rec;
}

/** Regrava o registro de uma vez (temporário + rename), mantendo as linhas ilegíveis. */
function writeAll(root, list, bad = []) {
  const f = join(root, FINDINGS_FILE);
  writeFileSync(`${f}.tmp`, [...list.map((x) => JSON.stringify(x)), ...bad].map((l) => l + "\n").join(""));
  renameSync(`${f}.tmp`, f);
}

/** Remove os achados de `ids` (todos, sem ids; aí as linhas ilegíveis também saem). Devolve quantos saíram. */
export function clearFindings(root, ids) {
  const { list, bad } = readRaw(root);
  if (!list.length && !bad.length) return 0;
  const keep = ids?.length ? list.filter((x) => !ids.includes(x.id)) : [];
  writeAll(root, keep, ids?.length ? bad : []);
  return list.length - keep.length;
}

/** Liga um achado à issue aberta no harness (`owner/repo#N`). */
export function linkFinding(root, id, ref) {
  const { list, bad } = readRaw(root);
  const hit = list.find((x) => x.id === id);
  if (!hit) return null;
  hit.issue = ref;
  writeAll(root, list, bad);
  return hit;
}

/** Caminho relativo à raiz se `f` fica dentro do projeto (fora de .git); senão null. Só léxico. */
export function projectPath(root, f) {
  const rel = relative(root, resolve(root, f));
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel) || rel.split(sep)[0] === ".git") return null;
  return rel;
}

/** Marcador provisório de um contorno, antes de a issue existir; o `link` troca por `owner/repo#N`. */
export const pendingMarker = (id) => `harness-workaround: pending:${id}`;

/**
 * Troca o marcador provisório pelo definitivo nos arquivos rastreados. Só arquivo comum dentro do projeto:
 * caminho que sai da raiz, symlink, pasta ou .git ficam de fora (o registro é editável). Devolve { changed, skipped }.
 */
export function fillMarkers(root, rec) {
  const changed = [];
  const skipped = [];
  let realRoot;
  try {
    realRoot = realpathSync(root);
  } catch {
    return { changed, skipped: [...(rec.trace ?? [])] };
  }
  for (const f of rec.trace ?? []) {
    const rel = projectPath(root, f);
    try {
      if (!rel) throw new Error("fora do projeto");
      const abs = join(root, rel);
      if (!existsSync(abs)) continue;
      const st = lstatSync(abs);
      if (st.isSymbolicLink() || !st.isFile()) throw new Error("não é arquivo comum");
      const real = realpathSync(abs);
      if (!real.startsWith(realRoot + sep)) throw new Error("fora do projeto");
      const cur = readFileSync(abs, "utf8");
      const next = cur.split(pendingMarker(rec.id)).join(`harness-workaround: ${rec.issue}`);
      if (next !== cur) {
        writeFileSync(abs, next);
        changed.push(rel);
      }
    } catch {
      skipped.push(f);
    }
  }
  return { changed, skipped };
}

/** Seção "Achados do harness (N)" para o corpo do PR. Vazio sem achados. */
export function findingsSection(list) {
  if (!list.length) return "";
  const versions = (v) => Object.entries(v ?? {}).map(([k, x]) => `${k} ${x}`).join(", ");
  const lines = [`## Achados do harness (${list.length})`, ""];
  for (const x of list) {
    lines.push(`- **${x.what}**${x.issue ? ` (${x.issue})` : ""}`);
    if (x.source) lines.push(`  - Origem: \`${x.source}\``);
    if (x.workaround) lines.push(`  - Contorno: ${x.workaround}`);
    if (x.versions && Object.keys(x.versions).length) lines.push(`  - Versões: ${versions(x.versions)}`);
  }
  return lines.join("\n") + "\n";
}

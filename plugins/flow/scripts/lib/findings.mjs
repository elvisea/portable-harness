// Registro local de achados do harness (.harness/.findings.jsonl, fora do git): problemas cuja causa está no
// harness, contornados no meio de uma tarefa do projeto. O /flow:pr lista e, com OK, vira issue no harness.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { randomBytes } from "node:crypto";

export const FINDINGS_FILE = join(".harness", ".findings.jsonl");

/** Marcador que acompanha um contorno no código do projeto: `harness-workaround: owner/repo#N`. */
export const WORKAROUND = /harness-workaround:\s*([\w.-]+\/[\w.-]+)#(\d+)/g;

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
export function pluginVersions(pluginRoot) {
  const out = {};
  const add = (dir) => {
    const m = readJson(join(dir, ".claude-plugin", "plugin.json"));
    if (m?.name && m.version && !out[m.name]) out[m.name] = m.version;
  };
  add(pluginRoot);
  const ls = (d) => {
    try {
      return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(d, e.name));
    } catch {
      return [];
    }
  };
  for (const sib of ls(dirname(pluginRoot))) add(sib);
  // Cache: a versão mais recente de cada plugin irmão.
  const byVersion = (a, b) => b.localeCompare(a, undefined, { numeric: true });
  for (const p of ls(dirname(dirname(pluginRoot)))) {
    const versions = ls(p).sort(byVersion);
    if (versions.length) add(versions[0]);
  }
  return out;
}

export function readFindings(root) {
  const f = join(root, FINDINGS_FILE);
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .flatMap((l) => {
      try {
        return [JSON.parse(l)];
      } catch {
        return []; // linha corrompida não derruba o registro
      }
    });
}

/** Acrescenta um achado; devolve o registro gravado (com id). */
export function addFinding(root, entry) {
  const f = join(root, FINDINGS_FILE);
  mkdirSync(dirname(f), { recursive: true });
  const rec = { id: randomBytes(3).toString("hex"), at: new Date().toISOString(), ...entry };
  appendFileSync(f, JSON.stringify(rec) + "\n");
  return rec;
}

function writeAll(root, list) {
  writeFileSync(join(root, FINDINGS_FILE), list.map((x) => JSON.stringify(x) + "\n").join(""));
}

/** Remove os achados de `ids` (todos, sem ids). Devolve quantos saíram. */
export function clearFindings(root, ids) {
  const all = readFindings(root);
  if (!all.length) return 0;
  const keep = ids?.length ? all.filter((x) => !ids.includes(x.id)) : [];
  writeAll(root, keep);
  return all.length - keep.length;
}

/** Liga um achado à issue aberta no harness (`owner/repo#N`). */
export function linkFinding(root, id, ref) {
  const all = readFindings(root);
  const hit = all.find((x) => x.id === id);
  if (!hit) return null;
  hit.issue = ref;
  writeAll(root, all);
  return hit;
}

/** Marcador provisório de um contorno, antes de a issue existir; o `link` troca por `owner/repo#N`. */
export const pendingMarker = (id) => `harness-workaround: pending:${id}`;

/** Troca o marcador provisório pelo definitivo nos arquivos rastreados; devolve os arquivos alterados. */
export function fillMarkers(root, rec) {
  const changed = [];
  for (const f of rec.trace ?? []) {
    const abs = resolve(root, f);
    // Só arquivos do projeto: caminho que sai da raiz fica de fora.
    if (relative(root, abs).startsWith("..") || !existsSync(abs)) continue;
    const cur = readFileSync(abs, "utf8");
    const next = cur.split(pendingMarker(rec.id)).join(`harness-workaround: ${rec.issue}`);
    if (next !== cur) {
      writeFileSync(abs, next);
      changed.push(f);
    }
  }
  return changed;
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

// Aviso do SessionStart: plugins atualizados desde a última sessão e contornos `harness-workaround:` cuja issue
// no harness já fechou. Barato e tolerante: sem git, rede ou forge, não avisa nada e não falha.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { run } from "./sh.mjs";

const DAY = 24 * 60 * 60 * 1000;
const MAX_ISSUES = 5;

/** Estado por repo (fora do projeto, para não sujar o git): versões vistas e estado das issues consultadas. */
export function stateFile(mainRoot) {
  const base = process.env.XDG_CACHE_HOME || join(homedir(), ".cache");
  return join(base, "agent-harness", `session-${createHash("sha1").update(mainRoot).digest("hex").slice(0, 16)}.json`);
}

const isMap = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

/** Estado lido e saneado: o que fugir do formato é descartado (o próximo write conserta o arquivo). */
export function readState(file) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (!isMap(raw)) return null;
  const versions = isMap(raw.versions) ? Object.fromEntries(Object.entries(raw.versions).filter(([, v]) => typeof v === "string")) : undefined;
  const issues = isMap(raw.issues)
    ? Object.fromEntries(Object.entries(raw.issues).filter(([, v]) => isMap(v) && ["open", "closed", null].includes(v.state) && Number.isFinite(v.at)))
    : {};
  return { versions, issues };
}

function writeState(file, st) {
  try {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify(st));
  } catch {
    // sem cache gravável: o próximo início repete a checagem (e um aviso já dado pode voltar)
  }
}

// owner e repo começam por letra, dígito ou _: o valor vai para o argv do forge e não pode virar flag.
const MARKER = /harness-workaround:\s*([A-Za-z0-9_][\w.-]*\/[A-Za-z0-9_][\w.-]*)#(\d+)/g;

/** Marcadores `harness-workaround: owner/repo#N` nos arquivos do repo (versionados e novos, sem os ignorados). */
export function findMarkers(root, { timeout = 3000 } = {}) {
  if (timeout <= 0) return [];
  const r = run("git", ["grep", "-n", "-I", "--untracked", "-E", "harness-workaround:[[:space:]]*[[:alnum:]_][[:alnum:]_.-]*/", "--", ".", ":(exclude,glob)**/node_modules/**"], { cwd: root, timeout });
  if (r.code !== 0) return [];
  const out = [];
  for (const line of r.stdout.split("\n")) {
    const m = line.match(/^(.+?):(\d+):(.*)$/);
    if (!m || /(^|\/)node_modules\//.test(m[1])) continue;
    for (const x of m[3].matchAll(MARKER)) out.push({ file: m[1], line: Number(m[2]), ref: `${x[1]}#${x[2]}` });
  }
  return out;
}

/** Diferenças de versão: [{ name, from, to }] (plugin novo não conta: não havia o que comparar). */
export function versionChanges(prev, cur) {
  if (!prev) return [];
  return Object.entries(cur).filter(([k, v]) => prev[k] && prev[k] !== v).map(([name, to]) => ({ name, from: prev[name], to }));
}

/**
 * Monta o aviso da sessão. `issueState(ref)` devolve "open" | "closed" | null (sem rede ou sem forge).
 * Consulta só com plugin atualizado ou com contorno sem checagem no último dia; issue fechada fica no cache.
 * Consulta que falha (sem rede, repo inexistente) também conta como checagem, para não pesar em toda sessão,
 * e encerra as consultas da sessão. Devolve as linhas do aviso (vazio = nada a dizer).
 */
export function sessionNotice({ root, mainRoot, versions, issueState, now = Date.now(), deadline = now + 8000 }) {
  const file = stateFile(mainRoot);
  const prev = readState(file) ?? { issues: {} };
  const changes = versionChanges(prev.versions, versions);
  const markers = findMarkers(root, { timeout: Math.min(3000, deadline - Date.now()) });
  const cache = { ...prev.issues };
  const refs = [...new Set(markers.map((m) => m.ref))];
  // Nunca consultados primeiro, depois os de checagem mais antiga: um ref que sempre falha não toma a fila.
  const due = refs
    .filter((r) => cache[r]?.state !== "closed" && (changes.length || !cache[r] || now - cache[r].at > DAY))
    .sort((a, b) => (cache[a]?.at ?? -1) - (cache[b]?.at ?? -1))
    .slice(0, MAX_ISSUES);
  for (const ref of due) {
    if (Date.now() > deadline) break;
    const state = issueState(ref);
    // Falha logo depois de um update: at 0 para reconsultar na próxima sessão, sem perder a checagem do update.
    cache[ref] = { state: state ?? null, at: state || !changes.length ? now : 0 };
    if (!state) break;
  }
  // Só os refs ainda marcados no repo ficam no cache.
  const issues = Object.fromEntries(refs.filter((r) => cache[r]).map((r) => [r, cache[r]]));
  writeState(file, { versions, issues });

  const lines = [];
  if (changes.length) lines.push(`agent-harness: plugins atualizados desde a última sessão: ${changes.map((c) => `${c.name} ${c.from} → ${c.to}`).join(", ")}.`);
  // Fechada e ainda avisada: na primeira vez que se soube, ou de novo quando o plugin muda.
  const fresh = (r) => issues[r]?.state === "closed" && (changes.length || prev.issues?.[r]?.state !== "closed");
  const closed = refs.filter(fresh);
  for (const ref of closed) {
    const where = markers.filter((m) => m.ref === ref).map((m) => `${m.file}:${m.line}`);
    lines.push(`agent-harness: ${ref} foi fechada no harness; ${where.length} contorno(s) talvez removível(is) em ${where.join(", ")}. Confira se a versão instalada (${Object.entries(versions).map(([k, v]) => `${k} ${v}`).join(", ")}) traz a correção e, se sim, abra uma tarefa para remover.`);
  }
  return lines;
}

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

export function readState(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function writeState(file, st) {
  try {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify(st));
  } catch {
    // sem cache gravável: o próximo início repete a checagem, sem aviso a mais
  }
}

/** Marcadores `harness-workaround: owner/repo#N` nos arquivos do repo (versionados e novos, sem os ignorados). */
export function findMarkers(root, { timeout = 3000 } = {}) {
  const r = run("git", ["grep", "-n", "-I", "--untracked", "-E", "harness-workaround:[[:space:]]*[[:alnum:]_.-]+/[[:alnum:]_.-]+#[0-9]+"], { cwd: root, timeout });
  if (r.code !== 0) return [];
  const out = [];
  for (const line of r.stdout.split("\n")) {
    const m = line.match(/^(.+?):(\d+):.*?harness-workaround:\s*([\w.-]+\/[\w.-]+)#(\d+)/);
    if (m && !/(^|\/)node_modules\//.test(m[1])) out.push({ file: m[1], line: Number(m[2]), ref: `${m[3]}#${m[4]}` });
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
 * Devolve as linhas do aviso (vazio = nada a dizer).
 */
export function sessionNotice({ root, mainRoot, versions, issueState, now = Date.now(), deadline = now + 8000 }) {
  const file = stateFile(mainRoot);
  const prev = readState(file) ?? {};
  const changes = versionChanges(prev.versions, versions);
  const markers = findMarkers(root);
  const cache = prev.issues ?? {};
  const refs = [...new Set(markers.map((m) => m.ref))];
  const due = refs.filter((r) => cache[r]?.state !== "closed" && (changes.length || !cache[r] || now - cache[r].at > DAY)).slice(0, MAX_ISSUES);
  for (const ref of due) {
    if (Date.now() > deadline) break;
    const state = issueState(ref);
    if (state) cache[ref] = { state, at: now };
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

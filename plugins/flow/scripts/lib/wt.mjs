// Utilidades de worktree: nomes, portas determinísticas, arquivo de env e estado por worktree.
import { existsSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { run } from "./sh.mjs";

export function slugify(s, max = 40) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, max);
}

/** Offset estável por branch (1..899): a mesma branch sempre tenta a mesma porta. */
export function portOffset(branch) {
  return (crc32(String(branch)) % 899) + 1;
}

export function isPortFree(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const srv = createServer();
    srv.once("error", () => resolve(false));
    srv.once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

/** Primeira porta livre a partir de base+offset, pulando as já reservadas. */
export async function allocatePort(base, branch, reserved = new Set()) {
  let p = base + portOffset(branch);
  for (let i = 0; i < 200; i++, p++) {
    if (p > 65535) p = base + 1;
    if (!reserved.has(p) && (await isPortFree(p))) return p;
  }
  throw new Error(`nenhuma porta livre perto de ${base + portOffset(branch)}`);
}

/** Lê KEY=valor de um .env (sem interpretar expansões). */
export function readEnv(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

/** Escreve/atualiza só as chaves informadas, preservando o resto do arquivo. */
export function upsertEnv(file, values, marker = "agent-harness wt") {
  let lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
  const pending = new Map(Object.entries(values));
  lines = lines.map((line) => {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (m && pending.has(m[1])) {
      const v = pending.get(m[1]);
      pending.delete(m[1]);
      return `${m[1]}=${v}`;
    }
    return line;
  });
  if (pending.size) {
    while (lines.length && lines.at(-1) === "") lines.pop();
    lines.push("", `# ${marker}`);
    for (const [k, v] of pending) lines.push(`${k}=${v}`);
  }
  writeFileSync(file, lines.join("\n").replace(/\n*$/, "\n"));
}

/**
 * Env que só o `wt` escreveu: cada linha é vazia, o marcador ou uma das chaves que ele gravou. Com
 * qualquer outra linha (um segredo colado à mão), o arquivo é da pessoa e o `wt rm` não o apaga.
 */
export function isWtOnlyEnv(content, keys, marker = "agent-harness wt") {
  const own = new Set(keys);
  return content.split("\n").every((line) => {
    const t = line.trim();
    return !t || t === `# ${marker}` || own.has(t.match(/^([A-Za-z_][A-Za-z0-9_]*)=/)?.[1]);
  });
}

export const COMPOSE_FILES = ["compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml"];
export const hasCompose = (dir) => COMPOSE_FILES.some((f) => existsSync(join(dir, f)));

/** Troca o nome do banco numa URL postgres://.../<db>?... */
export function withDbName(url, db) {
  const u = new URL(url);
  const old = decodeURIComponent(u.pathname.replace(/^\//, ""));
  u.pathname = `/${db}`;
  return { url: u.toString(), old };
}

/** Estado do worktree fica no git-dir dele (não versionado, some junto com o worktree). */
export function stateFile(path) {
  const r = run("git", ["rev-parse", "--path-format=absolute", "--git-dir"], { cwd: path });
  return r.code === 0 ? join(r.stdout.trim(), "harness-wt.json") : null;
}
export function readState(path) {
  const f = stateFile(path);
  return f && existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
}
export function writeState(path, state) {
  writeFileSync(stateFile(path), JSON.stringify(state, null, 2) + "\n");
}

/** Lista de worktrees a partir de `git worktree list --porcelain`. */
export function listWorktrees(cwd) {
  const r = run("git", ["worktree", "list", "--porcelain"], { cwd });
  const out = [];
  let cur = null;
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("worktree ")) out.push((cur = { path: line.slice(9) }));
    else if (!cur) continue;
    else if (line.startsWith("HEAD ")) cur.head = line.slice(5);
    else if (line.startsWith("branch ")) cur.branch = line.slice(7).replace("refs/heads/", "");
    else if (line === "detached") cur.detached = true;
    else if (line.startsWith("locked")) cur.locked = line.slice(7) || true;
    else if (line.startsWith("prunable")) cur.prunable = line.slice(9) || true;
  }
  return out;
}

/** Linhas do .worktreeinclude (sintaxe .gitignore simplificada: caminhos e globs, sem negação). */
export function readWorktreeInclude(root) {
  const f = join(root, ".worktreeinclude");
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#") && !l.startsWith("!"));
}

/** PIDs (Linux) cujo diretório atual está dentro de `dir`, exceto este processo e seus ancestrais (o agente). */
export function processesIn(dir) {
  if (!existsSync("/proc")) return [];
  const ancestors = new Set();
  for (let pid = process.pid; pid > 1; ) {
    ancestors.add(pid);
    try {
      pid = Number(readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ")[1]);
    } catch {
      break;
    }
  }
  const out = [];
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name) || ancestors.has(Number(name))) continue;
    try {
      const cwd = readlinkSync(`/proc/${name}/cwd`);
      if (cwd === dir || cwd.startsWith(dir + "/")) {
        const cmd = readFileSync(`/proc/${name}/cmdline`, "utf8").replaceAll("\0", " ").trim().slice(0, 100);
        out.push({ pid: Number(name), cmd });
      }
    } catch {
      // processo de outro usuário ou já encerrado
    }
  }
  return out;
}

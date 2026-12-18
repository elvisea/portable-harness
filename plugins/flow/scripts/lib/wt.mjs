// Utilidades de worktree: nomes, portas determinísticas, arquivo de env e estado por worktree.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, sep } from "node:path";
import { crc32 } from "node:zlib";
import { run } from "./sh.mjs";

/**
 * Env file que o `wt` criou e que o projeto não ignora: vai para o `info/exclude` do diretório comum do git, para
 * não aparecer como arquivo novo nem entrar num `git add -A`. O `info/exclude` por worktree não é lido pelo git, e o
 * comum vale para todos os checkouts (um env não versionado na raiz nunca deve ir para commit). Devolve se acrescentou.
 */
export function excludeEnvFile(worktree, rel) {
  const line = `/${rel.split(sep).join("/")}`;
  // Nome com caractere de padrão (`*`, `!`, `#`, espaço) viraria glob no exclude: fica de fora.
  if (!/^[\w./-]+$/.test(line)) return false;
  if (run("git", ["check-ignore", "-q", "--", rel], { cwd: worktree }).code !== 1) return false;
  const common = run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: worktree }).stdout.trim();
  if (!common) return false;
  const file = join(common, "info", "exclude");
  const cur = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (cur.split("\n").some((l) => l.trim() === line)) return false;
  mkdirSync(join(common, "info"), { recursive: true });
  appendFileSync(file, `${cur && !cur.endsWith("\n") ? "\n" : ""}# agent-harness: env gerado pelo wt\n${line}\n`);
  return true;
}

export function slugify(s, max = 40) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, max);
}

/** Tipos de Conventional Commits aceitos como tipo de branch (tabela do /flow:start). */
export const BRANCH_TYPES = ["feat", "fix", "refactor", "perf", "test", "docs", "chore", "ci"];

/** Tipo da branch a partir do título da issue (`fix(flow): …`, `docs!: …`); null se o título não começa por um tipo conhecido. */
export function typeFromTitle(title) {
  const m = String(title ?? "").trim().match(/^([a-z]+)(?:\([^)]*\))?!?:/);
  return m && BRANCH_TYPES.includes(m[1]) ? m[1] : null;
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

/** Formato do `docker volume ls` lido por `orphanVolumes`: nome, tab, projeto compose do volume. */
export const VOLUME_LS_FORMAT = '{{.Name}}\t{{.Label "com.docker.compose.project"}}';

/**
 * Volumes que sobraram de worktrees removidos. Recebe a saída de `docker volume ls --filter dangling=true`
 * (só volume sem contêiner) no VOLUME_LS_FORMAT. Órfão é o volume cujo projeto compose é `<repo>_<nº>` (o do
 * `wt new`) ou `<pasta>-<nº>` (o nome da pasta, worktree que nasceu sem o wt, #345) e não pertence a um worktree
 * existente. Só número de issue: `<repo>_api` pode ser outro repositório.
 */
export function orphanVolumes(lsOutput, repoSlug, liveProjects, dirProject = null) {
  const live = new Set(liveProjects);
  const prefixes = [`${repoSlug}_`, ...(dirProject ? [`${dirProject}-`] : [])];
  const out = [];
  for (const line of String(lsOutput).split("\n")) {
    const [name, project] = line.split("\t");
    if (!name || !project || live.has(project)) continue;
    if (prefixes.some((x) => project.startsWith(x) && /^\d+$/.test(project.slice(x.length)))) out.push({ name, project });
  }
  return out;
}

/** Formato do `docker ps -a` lido por `parseComposePs`: projeto compose, tab, pasta de onde ele subiu. */
export const COMPOSE_PS_FORMAT = '{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.project.working_dir"}}';

/**
 * Projetos compose dos contêineres (`docker ps -a` no COMPOSE_PS_FORMAT), um por projeto: [{ project, dirs }].
 * Guarda todas as pastas: o mesmo nome pode ter subido de dois lugares (env copiado de outro checkout).
 */
export function parseComposePs(psOutput) {
  const seen = new Map();
  for (const line of String(psOutput).split("\n")) {
    const [project, dir] = line.split("\t");
    if (!project || !dir) continue;
    if (!seen.has(project)) seen.set(project, { project, dirs: [] });
    if (!seen.get(project).dirs.includes(dir)) seen.get(project).dirs.push(dir);
  }
  return [...seen.values()];
}

const inside = (dir, root) => dir === root || dir.startsWith(`${root}/`);

/**
 * Projetos compose que subiram de dentro de `dir` (a raiz ou um pacote dela), qualquer que seja o nome:
 * o do `wt new` (`<repo>_<nº>`) ou o da pasta, quando o worktree nasceu sem o wt (#345).
 */
export function composeProjectsIn(projects, dir) {
  // Projeto com contêiner também fora do worktree (o do checkout principal, por exemplo) não é dele: fica.
  return projects.filter((p) => p.dirs.every((d) => inside(d, dir))).map((p) => p.project);
}

/**
 * Projetos compose de worktrees removidos: todas as pastas de onde subiram estão numa irmã `<repo>-<nº>` do
 * checkout principal que não existe mais e não é um worktree registrado (o prunable pode ser um disco desmontado
 * e voltar). Só número de issue, como em `orphanVolumes`: `<repo>-gateway` pode ser outro repositório.
 */
export function orphanComposeProjects(projects, mainRoot, liveDirs, exists) {
  const parent = mainRoot.slice(0, mainRoot.lastIndexOf("/"));
  const prefix = `${parent}/${mainRoot.slice(parent.length + 1)}-`;
  const orphanDir = (dir) => {
    if (!dir.startsWith(prefix)) return false;
    const id = dir.slice(prefix.length).split("/")[0];
    const top = prefix + id;
    return /^\d+$/.test(id) && !exists(top) && !liveDirs.some((d) => inside(top, d) || inside(d, top));
  };
  return projects.filter((p) => p.dirs.every(orphanDir));
}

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

/** Chaves de `worktree.ports` da config que o worktree ainda não tem (porta criada depois do `wt new`). */
export function missingPorts(configPorts = {}, statePorts = {}) {
  return Object.keys(configPorts).filter((k) => statePorts[k] === undefined);
}

/** Inodes dos sockets TCP em LISTEN nas portas dadas, lidos de /proc/net/tcp e tcp6 (Linux). */
export function listeningInodes(ports, procNet = "/proc/net") {
  const want = new Set(ports.map(Number));
  const inodes = new Set();
  for (const f of ["tcp", "tcp6"]) {
    const file = join(procNet, f);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n").slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length < 10 || cols[3] !== "0A") continue; // 0A = LISTEN
      const port = parseInt(cols[1].split(":")[1], 16);
      if (want.has(port)) inodes.add(cols[9]);
    }
  }
  return inodes;
}

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish", "ksh"]);
// A subida para nestes: sessão de agente, multiplexador, editor ou login, nunca parte do dev.
const BOUNDARIES = new Set(["claude", "tmux", "tmux: server", "screen", "SCREEN", "code", "cursor", "nvim", "vim", "sshd", "login", "systemd", "init"]);
const isBoundary = (p) => BOUNDARIES.has(p.comm) || /(^|\/)claude(\s|$)/.test(p.cmd) || (SHELLS.has(p.comm) && !/\s-[a-z]*c(\s|$)/.test(p.cmd));

/** Tabela de processos (Linux): pid → { ppid, comm, cwd, cmd, sockets }. */
export function processTable(proc = "/proc") {
  const table = new Map();
  if (!existsSync(proc)) return table;
  for (const name of readdirSync(proc)) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const stat = readFileSync(join(proc, name, "stat"), "utf8");
      const comm = stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      const cmd = readFileSync(join(proc, name, "cmdline"), "utf8").replaceAll("\0", " ").trim().slice(0, 400);
      let cwd = null;
      const sockets = [];
      try {
        cwd = readlinkSync(join(proc, name, "cwd")).replace(/ \(deleted\)$/, "");
        for (const fd of readdirSync(join(proc, name, "fd"))) {
          const m = readlinkSync(join(proc, name, "fd", fd)).match(/^socket:\[(\d+)\]$/);
          if (m) sockets.push(m[1]);
        }
      } catch {
        // processo de outro usuário: sem cwd nem fds
      }
      table.set(Number(name), { pid: Number(name), ppid, comm, cwd, cmd, sockets });
    } catch {
      // processo encerrado durante a leitura
    }
  }
  return table;
}

// Comando de servidor de desenvolvimento: acha o dev que ainda não abriu porta (ou abriu numa fora da config).
// Só no começo de um token e com fim de palavra: `vite build`, `pnpm dev:seed` e `turbo run dev-check` não casam.
const PM_FLAG = String.raw`(\s+(-{1,2}[\w=.:@/-]+(\s+[^\s-]\S*)?|workspace\s+\S+))*`;
export const DEV_COMMAND = new RegExp(
  String.raw`(^|[\s/])(turbo(\s+run)?\s+dev|next\s+dev|nest\s+start|vite(\s+(dev|serve))?(?=\s+-|$)|vite\s+(dev|serve)|tsx\s+watch|nodemon|astro\s+dev|nuxt\s+dev|(npm|pnpm|yarn|bun)${PM_FLAG}\s+(run\s+)?(dev|start:dev))(?=\s|$)`,
);
// O comando só conta em processo de runtime JS; `git commit -m "next dev"` e `rg "pnpm dev"` ficam de fora.
const JS_RUNTIME = /^(node|npm|pnpm|yarn|bun|deno|turbo|nodemon|tsx|vite|next-server.*|MainThread)$/;
export const isDevCommand = (p) => JS_RUNTIME.test(p.comm) && DEV_COMMAND.test(p.cmd);

/**
 * Árvores de processo do dev do worktree: a partir de cada processo em LISTEN numa das portas, ou cujo
 * comando é de dev (`DEV_COMMAND`), com o cwd dentro de `dir` (fora de `exclude`, os worktrees aninhados), sobe enquanto o pai
 * roda ali e não é fronteira (shell interativo, sessão de agente, tmux, editor) nem `protect` (o agente
 * e seus ancestrais). `sh -c` de script de pacote faz parte do dev. Devolve a raiz e os descendentes:
 * o `turbo run dev` sai inteiro e o dev de outro worktree, em outra porta, fica de pé.
 */
export function devTrees(table, inodes, dir, protect = new Set(), exclude = []) {
  const under = (cwd, d) => cwd === d || cwd.startsWith(d + "/");
  const inside = (p) => Boolean(p?.cwd) && under(p.cwd, dir) && !exclude.some((d) => under(p.cwd, d));
  const roots = new Set();
  for (const p of table.values()) {
    // Só processo rodando dentro do worktree: a mesma porta pode ser de outro projeto (ou do docker-proxy).
    if (protect.has(p.pid) || isBoundary(p) || !inside(p) || !(p.sockets.some((s) => inodes.has(s)) || isDevCommand(p))) continue;
    let top = p;
    for (let up = table.get(top.ppid); up && inside(up) && !isBoundary(up) && !protect.has(up.pid); up = table.get(up.ppid)) top = up;
    roots.add(top.pid);
  }
  const children = new Map();
  for (const p of table.values()) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p.pid]);
  const out = [];
  const seen = new Set();
  const walk = (pid) => {
    if (seen.has(pid) || protect.has(pid) || !table.has(pid)) return;
    seen.add(pid);
    out.push(table.get(pid));
    for (const c of children.get(pid) ?? []) walk(c);
  };
  for (const r of roots) walk(r);
  return out;
}

/** Este processo e seus ancestrais (o agente que chamou): nunca entram num kill. */
export function selfAndAncestors(proc = "/proc") {
  const out = new Set();
  for (let pid = process.pid; pid > 1; ) {
    out.add(pid);
    try {
      const stat = readFileSync(join(proc, String(pid), "stat"), "utf8");
      pid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
    } catch {
      break;
    }
  }
  return out;
}

/**
 * SIGTERM em cada PID e, quem continuar vivo depois de `graceMs`, SIGKILL (o `turbo run dev` às vezes ignora o
 * TERM). Devolve { stopped, killed, failed }. `sys` troca kill/alive/sleep nos testes.
 */
export function terminate(pids, { graceMs = 5000, sys = {} } = {}) {
  const kill = sys.kill ?? ((pid, sig) => process.kill(pid, sig));
  const alive = sys.alive ?? ((pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } });
  const sleep = sys.sleep ?? ((ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms));
  const stopped = [];
  const killed = [];
  const failed = [];
  const pending = [];
  for (const pid of pids) {
    try {
      kill(pid, "SIGTERM");
      pending.push(pid);
    } catch (e) {
      // ESRCH: já tinha saído (filho que morreu com o pai), conta como parado.
      (e.code === "ESRCH" ? stopped : failed).push(e.code === "ESRCH" ? pid : { pid, error: e.code });
    }
  }
  for (let waited = 0; pending.some(alive) && waited < graceMs; waited += 250) sleep(250);
  for (const pid of pending) {
    if (!alive(pid)) {
      stopped.push(pid);
      continue;
    }
    try {
      kill(pid, "SIGKILL");
      killed.push(pid);
    } catch (e) {
      (e.code === "ESRCH" ? stopped : failed).push(e.code === "ESRCH" ? pid : { pid, error: e.code });
    }
  }
  return { stopped, killed, failed };
}

/**
 * Processos com cwd dentro do worktree `dir` que ouvem numa porta base da config (as do checkout principal):
 * subiram sem o env do worktree (ex.: `pm exec turbo run dev` fora do `pm run dev`) e podem usar o banco errado.
 */
export function onBasePorts(table, baseInodes, dir) {
  return [...table.values()].filter((p) => p.cwd && (p.cwd === dir || p.cwd.startsWith(dir + "/")) && p.sockets.some((s) => baseInodes.has(s)));
}

/** Memória disponível em GiB (/proc/meminfo, MemAvailable), ou null fora do Linux. */
export function memAvailableGiB(meminfo = "/proc/meminfo") {
  try {
    const kb = Number(/^MemAvailable:\s+(\d+)\s+kB/m.exec(readFileSync(meminfo, "utf8"))?.[1]);
    return Number.isFinite(kb) && kb > 0 ? kb / 1024 / 1024 : null;
  } catch {
    return null;
  }
}

// Carrega o .harness/config.json do projeto, completa com valores detectados e expõe o contexto do repositório.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { run } from "./sh.mjs";
import { detectPm } from "./pm.mjs";

export const CONFIG_FILE = join(".harness", "config.json");

export const DEFAULTS = {
  forge: null, // github; null = detectar pelo host do remote
  remote: "origin",
  repo: null, // owner/nome; null = derivar do remote (e confirmar pela API)
  branches: { integration: "develop", production: "main", epicPrefix: "epic/", pattern: "{type}/{issue}" }, // integration null = só main
  assignee: null, // null = @me no GitHub
  board: null, // { "type": "github-project", "owner": "org", "number": 2 }
  packageManager: null, // null = detectar
  packageDir: ".",
  gates: {
    steps: null, // null = detectar pelos scripts do package.json
    fast: ["typecheck"],
    extra: [], // ex.: ["depcruise src", "madge --circular src", "knip"]
  },
  worktree: {
    deps: "install", // install | symlink
    envFile: null, // null = .env.local se for Next.js, senão .env
    ports: { PORT: 3000 },
    composeProject: true,
  },
  db: { perWorktree: false, urlKey: "DATABASE_URL", create: null, drop: null },
  app: { url: null },
  // all = todo merge pede OK do usuário (padrão); release-only = PR para a integração
  // com CI verde é mesclado sem perguntar (só release/hotfix para a produção pedem OK).
  merge: { approval: "all" },
  hooks: { guard: true, stopGates: true, allowEnvRead: false },
  // O guard aprova sozinho o que fica dentro do repo principal, dos worktrees e de `roots` (outros repos com
  // harness, relativos ao checkout principal, com os worktrees deles).
  autonomy: { enabled: true, roots: [] },
};

function deepMerge(base, over) {
  if (over === null || typeof over !== "object" || Array.isArray(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    out[k] = base && typeof base[k] === "object" && base[k] !== null && !Array.isArray(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

export function gitRoot(cwd = process.cwd()) {
  const r = run("git", ["rev-parse", "--show-toplevel"], { cwd });
  return r.code === 0 ? r.stdout.trim() : null;
}

/** Raiz do checkout principal (fora de qualquer worktree). */
export function mainRoot(cwd = process.cwd()) {
  const r = run("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd });
  if (r.code !== 0) return null;
  return dirname(r.stdout.trim());
}

export function currentBranch(cwd = process.cwd()) {
  const r = run("git", ["branch", "--show-current"], { cwd });
  return r.code === 0 ? r.stdout.trim() || null : null;
}

/** Interpreta URLs https://host/owner/repo(.git) e git@host:owner/repo(.git). */
export function parseRemoteUrl(url) {
  if (!url) return null;
  let m = url.match(/^[a-z+]+:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/i);
  if (!m) m = url.match(/^(?:[^@]+@)?([^:]+):(.+?)(?:\.git)?\/?$/);
  if (!m) return null;
  const parts = m[2].split("/");
  if (parts.length < 2) return null;
  return { host: m[1].toLowerCase(), owner: parts.slice(0, -1).join("/"), name: parts.at(-1) };
}

export function remoteUrl(cwd, remote = "origin") {
  const r = run("git", ["remote", "get-url", remote], { cwd });
  return r.code === 0 ? r.stdout.trim() : null;
}

/** "github" para github.com e *.ghe.com; null para qualquer outro host (o harness só suporta GitHub). */
export function detectForge(host) {
  if (!host) return null;
  if (host === "github.com" || host.endsWith(".ghe.com")) return "github";
  return null;
}

function isNext(dir) {
  return ["next.config.js", "next.config.mjs", "next.config.ts"].some((f) => existsSync(join(dir, f)));
}

/** Contexto completo: config mesclada + detecções. Funciona dentro de worktrees. */
export function loadContext(cwd = process.cwd()) {
  const root = gitRoot(cwd);
  if (!root) throw new Error("não é um repositório git (git rev-parse --show-toplevel falhou)");
  const main = mainRoot(cwd) ?? root;
  const file = [join(root, CONFIG_FILE), join(main, CONFIG_FILE)].find(existsSync);
  let user = {};
  if (file) {
    try {
      user = JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
      throw new Error(`${file} inválido: ${e.message}`);
    }
  }
  const cfg = deepMerge(DEFAULTS, user);
  const url = remoteUrl(root, cfg.remote);
  const parsed = parseRemoteUrl(url);
  const forge = cfg.forge ?? detectForge(parsed?.host);
  const repo = cfg.repo ?? (parsed ? `${parsed.owner}/${parsed.name}` : null);
  const pkgDir = resolve(root, cfg.packageDir);
  let pm = { name: null, version: null, source: "sem package.json", warnings: [] };
  try {
    pm = detectPm(pkgDir, cfg.packageManager);
  } catch (e) {
    pm.warnings.push(e.message);
  }
  const envFile = cfg.worktree.envFile ?? (isNext(pkgDir) ? ".env.local" : ".env");
  return {
    root,
    mainRoot: main,
    isWorktree: resolve(root) !== resolve(main),
    repoDirName: basename(main),
    configFile: file ?? null,
    config: { ...cfg, worktree: { ...cfg.worktree, envFile } },
    remote: { name: cfg.remote, url, host: parsed?.host ?? null },
    forge,
    repo,
    branch: currentBranch(root),
    pkgDir,
    pm,
  };
}

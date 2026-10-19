#!/usr/bin/env node
// wt — worktrees irmãos (../<repo>-<issue>) com dependências, portas, compose e banco próprios.
import { cpSync, existsSync, globSync, mkdirSync, readFileSync, symlinkSync, unlinkSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { loadContext } from "./lib/config.mjs";
import { cmdLine, execCmd, installCmd, resolveCmd } from "./lib/pm.mjs";
import { fail, parseArgs, print, run } from "./lib/sh.mjs";
import {
  allocatePort, devTrees, hasCompose, isWtOnlyEnv, listeningInodes, listWorktrees, missingPorts, processesIn, processTable, readEnv, readState, readWorktreeInclude,
  selfAndAncestors, slugify, upsertEnv, withDbName, writeState,
} from "./lib/wt.mjs";

const HELP = `wt — git worktrees para trabalho em paralelo

  wt new <issue|tipo/issue> [--type feat] [--slug texto] [--from origin/<base>] [--hotfix] [--no-install]
                                cria ../<repo>-<issue> a partir de origin/*, copia .worktreeinclude,
                                instala deps, aloca portas, COMPOSE_PROJECT_NAME e banco (se configurado)
  wt ls                         worktrees com branch, portas, banco e estado
  wt env                        recursos do worktree atual (para hooks e agentes); avisa porta da config que falta
  wt sync                       aloca no worktree atual as portas de worktree.ports que faltam e grava no env dele
  wt stop [--dry-run]           encerra o dev do worktree atual: processos nas portas dele ou com comando de dev
                                (turbo run dev, next dev, nest start, vite, <pm> run dev), e os filhos
  wt rm <issue|caminho> [--keep-db] [--kill] [--force]
                                para (com --kill), remove o banco criado pelo wt, a pasta e a branch local mesclada
  wt clean [--yes]              prune + apaga branches worktree-agent-* já mescladas (dry-run sem --yes)`;

const a = parseArgs(process.argv.slice(2));
const [verb, arg] = a._;
if (!verb || a.help) {
  print(HELP);
  process.exit(0);
}

let ctx;
try {
  ctx = loadContext();
} catch (e) {
  fail(e.message);
}
const cfg = ctx.config;
const git = (args, cwd = ctx.mainRoot) => run("git", args, { cwd });
const sq = (s) => `'${String(s).replaceAll("'", `'\\''`)}'`;
const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (_, k) => sq(vars[k] ?? ""));

function sh(cmd, cwd, env) {
  process.stderr.write(`$ ${cmd}\n`);
  return run("sh", ["-c", cmd], { cwd, inherit: true, env: { ...process.env, ...env } });
}

function resolveTarget(x) {
  const all = listWorktrees(ctx.mainRoot);
  if (!x) return all.find((w) => resolve(w.path) === resolve(ctx.root));
  const byPath = all.find((w) => resolve(w.path) === resolve(x));
  if (byPath) return byPath;
  return all.find((w) => w.path.endsWith(`-${x}`) || w.branch === x || w.branch?.endsWith(`/${x}`));
}

async function cmdNew() {
  if (!arg) fail("informe a issue (ex.: wt new 42) ou a branch (ex.: wt new fix/42)", 2);
  const explicit = arg.includes("/");
  const [type, id] = explicit ? arg.split("/", 2) : [a.type ?? "feat", arg];
  const branch = explicit ? arg : cfg.branches.pattern.replace("{type}", type).replace("{issue}", id).replace("{slug}", slugify(a.slug ?? "", 30).replaceAll("_", "-")).replace(/-$/, "");
  // Repo de branch única sem config: se a integração não existe no remoto, usa a produção.
  const hasRemote = (b) => b && git(["rev-parse", "--verify", "--quiet", `refs/remotes/${cfg.remote}/${b}`]).code === 0;
  const integration = hasRemote(cfg.branches.integration) ? cfg.branches.integration : null;
  const baseBranch = a.hotfix ? cfg.branches.production : (integration ?? cfg.branches.production);
  const from = a.from ?? `${cfg.remote}/${baseBranch}`;
  const path = resolve(dirname(ctx.mainRoot), `${ctx.repoDirName}-${slugify(id)}`);
  if (existsSync(path)) fail(`${path} já existe (wt ls)`);

  const fetchRef = from.startsWith(`${cfg.remote}/`) ? from.slice(cfg.remote.length + 1) : null;
  if (fetchRef) git(["fetch", cfg.remote, fetchRef]);
  const local = git(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]).code === 0;
  const remote = git(["rev-parse", "--verify", "--quiet", `refs/remotes/${cfg.remote}/${branch}`]).code === 0;
  const add = local
    ? ["worktree", "add", path, branch]
    : remote
      ? ["worktree", "add", "--track", "-b", branch, path, `${cfg.remote}/${branch}`]
      : ["worktree", "add", "--no-track", "-b", branch, path, from];
  const r = git(add);
  if (r.code !== 0) fail(r.stderr.trim());
  process.stderr.write(`worktree ${path} (${branch} ← ${local ? "branch local" : remote ? "branch remota" : from})\n`);

  // Arquivos ignorados que o trabalho precisa (.env etc.), na mesma lista que o Claude Code usa.
  const copied = [];
  for (const pattern of readWorktreeInclude(ctx.mainRoot)) {
    for (const rel of globSync(pattern, { cwd: ctx.mainRoot })) {
      const src = join(ctx.mainRoot, rel);
      const dst = join(path, rel);
      if (existsSync(dst)) continue;
      mkdirSync(dirname(dst), { recursive: true });
      cpSync(src, dst, { recursive: true });
      copied.push(rel);
    }
  }

  const pkgDir = join(path, relative(ctx.mainRoot, ctx.pkgDir));
  const envFile = join(pkgDir, cfg.worktree.envFile);
  const values = {};
  const state = { branch, createdAt: new Date().toISOString(), ports: {}, db: null, composeProject: null, envFile: relative(path, envFile) };

  Object.assign(values, await allocatePorts(branch, Object.keys(cfg.worktree.ports ?? {})));
  Object.assign(state.ports, values);
  // COMPOSE_PROJECT_NAME só serve com docker compose.
  if (cfg.worktree.composeProject && (hasCompose(pkgDir) || hasCompose(path))) {
    state.composeProject = `${slugify(ctx.repoDirName, 30)}_${slugify(id, 20)}`;
    values.COMPOSE_PROJECT_NAME = state.composeProject;
  }

  if (cfg.db.perWorktree) {
    const env = { ...readEnv(join(ctx.pkgDir, cfg.worktree.envFile)), ...readEnv(join(ctx.pkgDir, ".env")), ...readEnv(envFile) };
    const url = env[cfg.db.urlKey];
    if (!url) fail(`db.perWorktree ligado, mas ${cfg.db.urlKey} não está no env do checkout principal`);
    const { old } = withDbName(url, "x");
    const db = `${slugify(old, 30)}_${slugify(id, 20)}`;
    const next = withDbName(url, db).url;
    const adminUrl = withDbName(url, "postgres").url;
    const vars = { db, url: next, adminUrl };
    const create = cfg.db.create
      ? fill(cfg.db.create, vars)
      : `psql ${sq(adminUrl)} -v ON_ERROR_STOP=1 -c ${sq(`CREATE DATABASE "${db}"`)}`;
    if (sh(create, path).code !== 0) fail(`não consegui criar o banco ${db}; ajuste db.create no .harness/config.json`);
    values[cfg.db.urlKey] = next;
    state.db = { name: db, urlKey: cfg.db.urlKey, createdByWt: true };
  }

  if (Object.keys(values).length) {
    // Criado aqui (não veio pelo .worktreeinclude): o `wt rm` pode apagá-lo enquanto só tiver estas chaves.
    state.envCreatedByWt = !existsSync(envFile);
    state.envKeys = Object.keys(values);
    upsertEnv(envFile, values);
  }
  writeState(path, state);

  if (!a["no-install"] && ctx.pm.name) {
    if (cfg.worktree.deps === "symlink") {
      symlinkSync(join(ctx.pkgDir, "node_modules"), join(pkgDir, "node_modules"));
    } else {
      const cmd = resolveCmd(installCmd(ctx.pm));
      if (sh(cmd.join(" "), pkgDir).code !== 0) process.stderr.write("aviso: install falhou; rode `pm install` no worktree\n");
    }
  }
  if (state.db && existsSync(join(pkgDir, "prisma"))) {
    const env = { [cfg.db.urlKey]: values[cfg.db.urlKey] };
    sh(cmdLine(resolveCmd(execCmd(ctx.pm, "prisma", ["generate"]))), pkgDir, env);
    sh(cmdLine(resolveCmd(execCmd(ctx.pm, "prisma", ["migrate", "deploy"]))), pkgDir, env);
  }

  print({ path, branch, from, copied, envFile: state.envFile, ports: state.ports, composeProject: state.composeProject, db: state.db?.name ?? null, next: `cd ${path} && claude` }, true);
}

/** Portas novas para `keys`, sem repetir as de nenhum worktree. */
async function allocatePorts(branch, keys) {
  const reserved = new Set(listWorktrees(ctx.mainRoot).flatMap((w) => Object.values(readState(w.path)?.ports ?? {})));
  const out = {};
  for (const key of keys) {
    const port = await allocatePort(Number(cfg.worktree.ports[key]), `${ctx.repoDirName}:${branch}:${key}`, reserved);
    reserved.add(port);
    out[key] = port;
  }
  return out;
}

function cmdLs() {
  const rows = listWorktrees(ctx.mainRoot).map((w) => {
    const s = existsSync(w.path) ? readState(w.path) : null;
    const dirty = existsSync(w.path) ? run("git", ["status", "--porcelain"], { cwd: w.path }).stdout.trim().split("\n").filter(Boolean).length : null;
    return { path: w.path, branch: w.branch ?? (w.detached ? "(detached)" : null), dirty, locked: w.locked ?? false, prunable: w.prunable ?? false, ports: s?.ports ?? null, db: s?.db?.name ?? null };
  });
  if (a.json) return print(rows, true);
  print(rows.map((r) => `${r.path}  ${r.branch ?? ""}${r.dirty ? `  ✎${r.dirty}` : ""}${r.locked ? "  🔒" : ""}${r.prunable ? "  (prunável)" : ""}${r.ports ? `  portas ${JSON.stringify(r.ports)}` : ""}${r.db ? `  db ${r.db}` : ""}`).join("\n"));
}

function cmdEnv() {
  const s = readState(ctx.root);
  const missing = ctx.isWorktree ? missingPorts(cfg.worktree.ports, s?.ports) : [];
  if (missing.length) process.stderr.write(`aviso: portas da config sem valor neste worktree: ${missing.join(", ")}. Rode \`wt sync\` (não edite o env à mão)\n`);
  print({ root: ctx.root, isWorktree: ctx.isWorktree, branch: ctx.branch, ...(s ?? {}), ...(missing.length && { missingPorts: missing }) }, true);
}

async function cmdSync() {
  if (!ctx.isWorktree) fail("o checkout principal usa as portas base da config; `wt sync` é para worktree");
  const s = readState(ctx.root) ?? { branch: ctx.branch ?? basename(ctx.root), createdAt: new Date().toISOString(), ports: {}, db: null, composeProject: null };
  s.ports ??= {};
  const envFile = s.envFile ? join(ctx.root, s.envFile) : join(ctx.root, relative(ctx.root, ctx.pkgDir), cfg.worktree.envFile);
  // Porta que o env do worktree já define (worktree sem estado do wt, ou definida à mão) é adotada, não sobrescrita.
  const current = readEnv(envFile);
  const adopted = {};
  for (const k of missingPorts(cfg.worktree.ports, s.ports)) if (current[k]) adopted[k] = Number(current[k]);
  Object.assign(s.ports, adopted);
  const missing = missingPorts(cfg.worktree.ports, s.ports);
  if (!missing.length) {
    if (Object.keys(adopted).length) writeState(ctx.root, s);
    return print({ synced: [], adopted: Object.keys(adopted), ports: s.ports }, true);
  }
  const values = await allocatePorts(s.branch ?? basename(ctx.root), missing);
  s.envFile ??= relative(ctx.root, envFile);
  s.envCreatedByWt ??= !existsSync(envFile);
  s.envKeys = [...new Set([...(s.envKeys ?? []), ...Object.keys(values)])];
  upsertEnv(envFile, values);
  Object.assign(s.ports, values);
  writeState(ctx.root, s);
  print({ synced: Object.keys(values), adopted: Object.keys(adopted), ports: s.ports, envFile: s.envFile, next: "reinicie o dev para ler as portas novas" }, true);
}

function cmdStop() {
  // No checkout principal, o dev roda nas portas base da config.
  const ports = ctx.isWorktree ? Object.values(readState(ctx.root)?.ports ?? {}) : Object.values(cfg.worktree.ports ?? {}).map(Number);
  // No checkout principal, os worktrees aninhados (ex.: .claude/worktrees/*) não são dele.
  const nested = listWorktrees(ctx.mainRoot).map((w) => resolve(w.path)).filter((p) => p !== resolve(ctx.root));
  const procs = devTrees(processTable(), listeningInodes(ports), ctx.root, selfAndAncestors(), nested);
  const list = procs.map((p) => ({ pid: p.pid, cmd: p.cmd }));
  if (!procs.length) return print({ ports, processes: [], hint: "nada encontrado: nenhum processo nas portas do worktree nem com comando de dev rodando dentro dele" }, true);
  if (a["dry-run"]) return print({ ports, dryRun: true, processes: list }, true);
  const stopped = [];
  const failed = [];
  for (const p of list) {
    try {
      process.kill(p.pid, "SIGTERM");
      stopped.push(p);
    } catch (e) {
      // ESRCH: já tinha saído (filho que morreu com o pai), conta como parado.
      (e.code === "ESRCH" ? stopped : failed).push({ ...p, ...(e.code !== "ESRCH" && { error: e.code }) });
    }
  }
  print({ ports, stopped, ...(failed.length && { failed }) }, true);
  if (failed.length) process.exit(1);
}

function cmdRm() {
  const w = resolveTarget(arg);
  if (!w) fail(`worktree não encontrado: ${arg ?? "(atual)"} — veja wt ls`);
  if (resolve(w.path) === resolve(ctx.mainRoot)) fail("esse é o checkout principal; não se remove");
  if (resolve(w.path) === resolve(ctx.root)) fail(`rode a partir de outra pasta (ex.: cd ${ctx.mainRoot})`);
  if (w.locked && !a.force) fail(`${w.path} está travado (${w.locked}); provavelmente uma sessão do Claude Code está usando. Espere ela terminar.`);

  const s = readState(w.path);
  const ownEnv = s?.envCreatedByWt && s.envFile ? join(w.path, s.envFile) : null;
  const ownEnvOnly = ownEnv && existsSync(ownEnv) && isWtOnlyEnv(readFileSync(ownEnv, "utf8"), s.envKeys ?? []);
  // O .env que o próprio `wt new` criou não conta como mudança (nem bloqueia o `git worktree remove`).
  // -z e --untracked-files=all: um caminho cru por arquivo (sem aspas e sem colapsar a pasta nova).
  const entries = run("git", ["status", "--porcelain", "-z", "--untracked-files=all"], { cwd: w.path }).stdout.split("\0");
  const changes = [];
  for (let i = 0; i < entries.length; i++) {
    if (!entries[i]) continue;
    const [xy, file] = [entries[i].slice(0, 2), entries[i].slice(3)];
    if (/[RC]/.test(xy)) i++; // rename/cópia: o próximo item é o caminho antigo
    if (!(ownEnvOnly && xy === "??" && file === s.envFile)) changes.push(`${xy} ${file}`);
  }
  const dirty = changes.join("\n");
  if (dirty && !a.force) fail(`${w.path} tem mudanças não commitadas:\n${dirty}\nCommit/descarte antes, ou --force com OK do usuário`);

  const procs = processesIn(w.path);
  if (procs.length) {
    if (!a.kill) fail(`processos rodando dentro do worktree:\n${procs.map((p) => `  ${p.pid} ${p.cmd}`).join("\n")}\nUse --kill para encerrá-los`);
    for (const p of procs) {
      try {
        process.kill(p.pid, "SIGTERM");
      } catch {}
    }
  }

  if (s?.composeProject && hasCompose(w.path)) {
    run("docker", ["compose", "-p", s.composeProject, "down"], { cwd: w.path });
  }
  if (s?.db?.createdByWt && !a["keep-db"]) {
    const env = { ...readEnv(join(w.path, s.envFile)) };
    const url = env[s.db.urlKey];
    if (url) {
      const adminUrl = withDbName(url, "postgres").url;
      const drop = cfg.db.drop
        ? fill(cfg.db.drop, { db: s.db.name, url, adminUrl })
        : `psql ${sq(adminUrl)} -v ON_ERROR_STOP=1 -c ${sq(`DROP DATABASE IF EXISTS "${s.db.name}"`)}`;
      if (sh(drop, ctx.mainRoot).code !== 0) process.stderr.write(`aviso: não removi o banco ${s.db.name}\n`);
    }
  }

  // Antes do remove, que recusaria o arquivo não versionado. Se o remove falhar, só se perdeu o que o wt gerou.
  if (ownEnvOnly) unlinkSync(ownEnv);
  const r = git(["worktree", "remove", ...(a.force ? ["--force"] : []), w.path]);
  if (r.code !== 0) fail(r.stderr.trim());
  let branchMsg = "";
  if (w.branch) {
    const d = git(["branch", "-d", w.branch]);
    branchMsg = d.code === 0 ? `branch ${w.branch} apagada` : `branch ${w.branch} mantida (não mesclada: investigar antes de -D)`;
  }
  git(["worktree", "prune"]);
  print(`removido ${w.path}${branchMsg ? `; ${branchMsg}` : ""}`);
}

function cmdClean() {
  const base = cfg.branches.integration ?? cfg.branches.production;
  git(["fetch", cfg.remote, base]);
  const prunable = listWorktrees(ctx.mainRoot).filter((w) => w.prunable);
  const merged = git(["branch", "--merged", `${cfg.remote}/${base}`, "--format=%(refname:short)"]).stdout.split("\n").filter(Boolean);
  const inUse = new Set(listWorktrees(ctx.mainRoot).map((w) => w.branch));
  const agentBranches = merged.filter((b) => /^worktree-agent-/.test(b) && !inUse.has(b));
  const plan = { prunable: prunable.map((w) => w.path), branches: agentBranches };
  if (!a.yes) {
    print({ dryRun: true, ...plan, hint: "rode com --yes para aplicar" }, true);
    return;
  }
  git(["worktree", "prune", "-v"]);
  for (const b of agentBranches) git(["branch", "-d", b]);
  print({ applied: true, ...plan }, true);
}

const cmds = { new: cmdNew, ls: cmdLs, list: cmdLs, env: cmdEnv, sync: cmdSync, stop: cmdStop, rm: cmdRm, remove: cmdRm, clean: cmdClean };
if (!cmds[verb]) fail(`subcomando desconhecido: ${verb}\n\n${HELP}`, 2);
Promise.resolve(cmds[verb]()).catch((e) => fail(e.message));

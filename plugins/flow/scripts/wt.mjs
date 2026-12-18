#!/usr/bin/env node
// wt — worktrees irmãos (../<repo>-<issue>) com dependências, portas, compose e banco próprios.
import { cpSync, existsSync, globSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { loadContext } from "./lib/config.mjs";
import { carryFeatureSpec } from "./lib/feature-carry.mjs";
import { getForge } from "./lib/forge.mjs";
import { cmdLine, execCmd, installCmd, resolveCmd } from "./lib/pm.mjs";
import { fail, parseArgs, print, run } from "./lib/sh.mjs";
import {
  allocatePort, COMPOSE_PS_FORMAT, composeProjectsIn, devTrees, excludeEnvFile, hasCompose, isWtOnlyEnv, listeningInodes, listWorktrees, memAvailableGiB, missingPorts, onBasePorts, orphanComposeProjects, orphanVolumes, parseComposePs, processesIn, processTable, readEnv, readState,
  readWorktreeInclude, selfAndAncestors, slugify, terminate, typeFromTitle, upsertEnv, VOLUME_LS_FORMAT, withDbName, writeState,
} from "./lib/wt.mjs";

const HELP = `wt — git worktrees para trabalho em paralelo

  wt new <issue|tipo/issue> [--type feat] [--slug texto] [--from origin/<base>] [--hotfix] [--no-install]
                                cria ../<repo>-<issue> a partir de origin/*, copia .worktreeinclude,
                                copia a spec sem commit da feature ligada à issue (docs/features/progress.json),
                                sem --type, usa o tipo do título da issue (fix(x): … → fix/<issue>); sem título, feat
                                instala deps, aloca portas, COMPOSE_PROJECT_NAME e banco (se configurado)
  wt ls                         worktrees com branch, portas, banco e estado
  wt env                        recursos do worktree atual (para hooks e agentes); avisa porta da config que falta
  wt sync                       aloca no worktree atual as portas de worktree.ports que faltam e grava no env dele;
                                worktree sem o wt new (git worktree add): grava também o COMPOSE_PROJECT_NAME
  wt stop [<issue|caminho>] [--dry-run]
                                encerra o dev do worktree (o atual, ou outro a partir do checkout principal): processos
                                nas portas dele ou com comando de dev (turbo run dev, next dev, nest start, vite,
                                <pm> run dev) e os filhos; SIGTERM e, quem não sair em 5 s, SIGKILL
  wt rm <issue|caminho> [--keep-db] [--kill] [--force]
                                para (com --kill), derruba o compose do worktree com os volumes (o do estado e qualquer
                                outro que subiu de dentro da pasta), remove o banco criado pelo wt, a pasta e a branch
                                local mesclada; --keep-db preserva o banco e os volumes
  wt clean [--yes] [--volumes]  prune + apaga branches worktree-agent-* já mescladas (dry-run sem --yes); lista o compose
                                que ficou de pé de pastas ../<repo>-* apagadas (com --yes, derruba) e os volumes do Docker
                                que sobraram de worktrees removidos (<repo>_<nº>_* ou <repo>-<nº>_*, sem contêiner); com
                                --yes --volumes, apaga os volumes`;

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

/** Tipo da branch pelo título da issue (forge). Sem forge, sem rede ou título sem tipo: feat, com aviso. */
function issueType(id) {
  let title;
  const delays = process.env.FORGE_RETRY_DELAYS;
  process.env.FORGE_RETRY_DELAYS = ""; // sem rede, avisa logo em vez de esperar as novas tentativas
  try {
    if (/^\d+$/.test(id)) title = getForge(ctx).issueView(id)?.title;
  } catch {
    // forge ausente, sem rede ou issue inexistente: cai no padrão abaixo.
  } finally {
    if (delays === undefined) delete process.env.FORGE_RETRY_DELAYS;
    else process.env.FORGE_RETRY_DELAYS = delays;
  }
  const type = typeFromTitle(title);
  if (type) return type;
  const why = title === undefined ? "não consegui ler o título da issue" : `título sem tipo conhecido ("${title}")`;
  process.stderr.write(`aviso: ${why}; branch com tipo feat. Use --type <tipo> ou wt new <tipo>/${id}\n`);
  return "feat";
}

async function cmdNew() {
  if (!arg) fail("informe a issue (ex.: wt new 42) ou a branch (ex.: wt new fix/42)", 2);
  // Cada worktree com compose e dev no ar custa alguns GB; sem memória, o earlyoom derruba o dev dos outros.
  const mem = memAvailableGiB();
  if (mem !== null && mem < 4) process.stderr.write(`aviso: só ${mem.toFixed(1)} GiB de memória disponível; com mais um compose e dev no ar, o earlyoom ou o OOM podem derrubar o dev dos outros worktrees. Encerre os parados (wt stop <nº>) antes de subir este\n`);
  const explicit = arg.includes("/");
  const id = explicit ? arg.split("/", 2)[1] : arg;
  const path = resolve(dirname(ctx.mainRoot), `${ctx.repoDirName}-${slugify(id)}`);
  if (existsSync(path)) fail(`${path} já existe (wt ls)`);
  // Só depois de saber que a pasta é nova: a leitura do título passa pela rede.
  const type = explicit ? arg.split("/", 2)[0] : (a.type ?? issueType(arg));
  const branch = explicit ? arg : cfg.branches.pattern.replace("{type}", type).replace("{issue}", id).replace("{slug}", slugify(a.slug ?? "", 30).replaceAll("_", "-")).replace(/-$/, "");
  // Repo de branch única sem config: se a integração não existe no remoto, usa a produção.
  const hasRemote = (b) => b && git(["rev-parse", "--verify", "--quiet", `refs/remotes/${cfg.remote}/${b}`]).code === 0;
  const integration = hasRemote(cfg.branches.integration) ? cfg.branches.integration : null;
  const baseBranch = a.hotfix ? cfg.branches.production : (integration ?? cfg.branches.production);
  const from = a.from ?? `${cfg.remote}/${baseBranch}`;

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

  // Spec do sdd:spec ainda sem commit no checkout principal: vai junto, e a origem fica como está (#332).
  let spec = null;
  try {
    spec = carryFeatureSpec(ctx.mainRoot, path, id);
  } catch (e) {
    spec = { error: e.message };
    process.stderr.write(`aviso: não consegui levar a spec da issue ${id} ao worktree (${e.message}); copie à mão sem apagar a origem\n`);
  }
  if (spec && !spec.error) {
    const what = [spec.files.length ? `${spec.files.length} arquivo(s) de docs/features/` : null, spec.progress === "entry" ? `a entrada ${spec.feature} do progress.json` : spec.progress === "file" ? "o progress.json" : null].filter(Boolean);
    if (what.length) process.stderr.write(`spec de ${spec.feature}: copiei ${what.join(" e ")} do checkout principal; lá ficou tudo como estava (apague só depois de conferir o worktree)\n`);
    if (spec.conflicts.length) process.stderr.write(`aviso: ${spec.conflicts.join(", ")} já existe diferente no worktree; não sobrescrevi. Compare com o checkout principal\n`);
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
    if (state.envCreatedByWt) excludeEnvFile(path, state.envFile);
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

  print({ path, branch, from, copied, spec, envFile: state.envFile, ports: state.ports, composeProject: state.composeProject, db: state.db?.name ?? null, next: `cd ${path} && claude` }, true);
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
  const table = processTable();
  const rows = listWorktrees(ctx.mainRoot).map((w) => {
    const s = existsSync(w.path) ? readState(w.path) : null;
    const warning = existsSync(w.path) ? basePortWarning(table, w.path) : null;
    if (warning) process.stderr.write(`aviso: ${w.path}: ${warning}\n`);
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
  // Worktree que nasceu sem o `wt new` (git worktree add): sem COMPOSE_PROJECT_NAME, o compose usaria o nome da
  // pasta e o `wt rm` não o reconheceria pelo estado (#345). Um valor que o env já tenha não é adotado: costuma vir
  // do env copiado do checkout principal, e o `wt rm` derrubaria o stack dele. O nome do wt o substitui.
  const values = {};
  if (!s.composeProject && cfg.worktree.composeProject && (hasCompose(ctx.root) || hasCompose(dirname(envFile)))) {
    const dir = basename(ctx.root);
    const id = dir.startsWith(`${ctx.repoDirName}-`) ? dir.slice(ctx.repoDirName.length + 1) : dir;
    s.composeProject = values.COMPOSE_PROJECT_NAME = `${slugify(ctx.repoDirName, 30)}_${slugify(id, 20)}`;
    if (current.COMPOSE_PROJECT_NAME && current.COMPOSE_PROJECT_NAME !== s.composeProject) {
      process.stderr.write(`aviso: troquei o COMPOSE_PROJECT_NAME do env (${current.COMPOSE_PROJECT_NAME}) por ${s.composeProject}, próprio deste worktree\n`);
    }
  }
  if (!missing.length && !Object.keys(values).length) {
    if (Object.keys(adopted).length) writeState(ctx.root, s);
    return print({ synced: [], adopted: Object.keys(adopted), ports: s.ports, ...(s.composeProject && { composeProject: s.composeProject }) }, true);
  }
  Object.assign(values, await allocatePorts(s.branch ?? basename(ctx.root), missing));
  s.envFile ??= relative(ctx.root, envFile);
  s.envCreatedByWt ??= !existsSync(envFile);
  s.envKeys = [...new Set([...(s.envKeys ?? []), ...Object.keys(values)])];
  upsertEnv(envFile, values);
  if (s.envCreatedByWt) excludeEnvFile(ctx.root, s.envFile);
  const { COMPOSE_PROJECT_NAME: _, ...ports } = values;
  Object.assign(s.ports, ports);
  writeState(ctx.root, s);
  const next = values.COMPOSE_PROJECT_NAME ? "reinicie o dev e o compose (o que já subiu com o nome da pasta o wt rm também derruba)" : "reinicie o dev para ler as portas novas";
  print({ synced: Object.keys(values), adopted: Object.keys(adopted), ports: s.ports, envFile: s.envFile, ...(s.composeProject && { composeProject: s.composeProject }), next }, true);
}

/** Porta base (do checkout principal) usada por um dev dentro do worktree `dir`: aviso, ou null. */
function basePortWarning(table, dir) {
  if (resolve(dir) === resolve(ctx.mainRoot)) return null;
  const hits = onBasePorts(table, listeningInodes(Object.values(cfg.worktree.ports ?? {}).map(Number)), resolve(dir));
  return hits.length ? `dev do worktree ouvindo numa porta do checkout principal (${hits.map((p) => p.pid).join(", ")}): subiu sem o env do worktree? Use \`pm run dev\` na raiz dele` : null;
}

function cmdStop() {
  // Alvo: o worktree atual, ou outro (`wt stop 42`) a partir do checkout principal, sem kill por PID.
  const w = resolveTarget(arg);
  if (!w) fail(`worktree não encontrado: ${arg} — veja wt ls`);
  const dir = resolve(w.path);
  const isMain = dir === resolve(ctx.mainRoot);
  // No checkout principal, o dev roda nas portas base da config.
  const ports = isMain ? Object.values(cfg.worktree.ports ?? {}).map(Number) : Object.values(readState(dir)?.ports ?? {});
  // No checkout principal, os worktrees aninhados (ex.: .claude/worktrees/*) não são dele.
  const nested = listWorktrees(ctx.mainRoot).map((x) => resolve(x.path)).filter((p) => p !== dir);
  const table = processTable();
  const warning = basePortWarning(table, dir);
  if (warning) process.stderr.write(`aviso: ${warning}\n`);
  const procs = devTrees(table, listeningInodes(ports), dir, selfAndAncestors(), nested);
  const list = procs.map((p) => ({ pid: p.pid, cmd: p.cmd }));
  if (!procs.length) return print({ worktree: dir, ports, processes: [], hint: "nada encontrado: nenhum processo nas portas do worktree nem com comando de dev rodando dentro dele" }, true);
  if (a["dry-run"]) return print({ worktree: dir, ports, dryRun: true, processes: list }, true);
  const r = terminate(list.map((p) => p.pid));
  const byPid = (pids) => list.filter((p) => pids.includes(p.pid));
  print({ worktree: dir, ports, stopped: byPid(r.stopped), ...(r.killed.length && { killed: byPid(r.killed) }), ...(r.failed.length && { failed: r.failed }) }, true);
  if (r.failed.length) process.exit(1);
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
  // O env gerado pelo wt vai para o info/exclude (comum a todos os worktrees) e some do status. Fora do caso "só as
  // chaves do wt", ele conta como mudança, senão o `git worktree remove` o apagaria com o que a pessoa colou nele.
  // Só não vale para o env copiado pelo .worktreeinclude (envCreatedByWt: false); estado antigo, sem a flag, entra.
  if (s?.envFile && s.envCreatedByWt !== false && !ownEnvOnly && existsSync(join(w.path, s.envFile)) && !changes.some((c) => c.slice(3) === s.envFile)) {
    const why = run("git", ["check-ignore", "-v", "--", s.envFile], { cwd: w.path }).stdout;
    if (/info\/exclude:/.test(why.split("\t")[0])) changes.push(`?? ${s.envFile}`);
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

  // O que não deu para limpar vai também na última linha: quem lê só ela (`wt rm … | tail -1`) não perde o aviso.
  const left = [];
  // Os volumes são do projeto compose do worktree (dados de dev descartáveis). O compose só apaga volume com o
  // label desse projeto: volume `external` ou com `name:` fixo criado pelo checkout principal fica intacto.
  if (s?.composeProject && hasCompose(w.path)) {
    const keep = Boolean(a["keep-db"]);
    const down = run("docker", ["compose", "-p", s.composeProject, "down", "--remove-orphans", ...(keep ? [] : ["--volumes"])], { cwd: w.path });
    if (down.code !== 0) {
      process.stderr.write(`aviso: não derrubei o compose ${s.composeProject}${keep ? "" : " nem os volumes dele"}: ${down.stderr.trim().split("\n").pop()}\n`);
      left.push(`compose ${s.composeProject} não derrubado${keep ? "" : " (os volumes ficaram: veja wt clean)"}`);
    }
  }
  // Compose que subiu de dentro do worktree com outro nome (worktree sem o `wt new`: o nome da pasta) (#345).
  // Sem Docker, nada a fazer; só avisa quando o worktree tem compose e o estado não dizia o projeto.
  const ps = run("docker", ["ps", "-a", "--format", COMPOSE_PS_FORMAT], { timeout: 15000 });
  if (ps.code !== 0) {
    // 127: sem Docker na máquina, não há compose de pé.
    if (ps.code !== 127 && !s?.composeProject && hasCompose(w.path)) left.push("não listei os contêineres do Docker: confira com docker ps se o compose do worktree ficou no ar");
  } else {
    for (const project of composeProjectsIn(parseComposePs(ps.stdout), realDir(w.path)).filter((p) => p !== s?.composeProject)) {
      const keep = Boolean(a["keep-db"]);
      const down = run("docker", ["compose", "-p", project, "down", "--remove-orphans", ...(keep ? [] : ["--volumes"])], { cwd: w.path });
      if (down.code !== 0) {
        process.stderr.write(`aviso: não derrubei o compose ${project}: ${down.stderr.trim().split("\n").pop()}\n`);
        left.push(`compose ${project} não derrubado`);
      }
    }
  }
  if (s?.db?.createdByWt && !a["keep-db"]) {
    const env = { ...readEnv(join(w.path, s.envFile)) };
    const url = env[s.db.urlKey];
    if (url) {
      const adminUrl = withDbName(url, "postgres").url;
      const drop = cfg.db.drop
        ? fill(cfg.db.drop, { db: s.db.name, url, adminUrl })
        : `psql ${sq(adminUrl)} -v ON_ERROR_STOP=1 -c ${sq(`DROP DATABASE IF EXISTS "${s.db.name}"`)}`;
      if (sh(drop, ctx.mainRoot).code !== 0) {
        process.stderr.write(`aviso: não removi o banco ${s.db.name}\n`);
        left.push(`banco ${s.db.name} não removido`);
      }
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
  print(`removido ${w.path}${branchMsg ? `; ${branchMsg}` : ""}${left.length ? `; AVISO: ${left.join("; ")}` : ""}`);
}

function cmdClean() {
  const base = cfg.branches.integration ?? cfg.branches.production;
  git(["fetch", cfg.remote, base]);
  const prunable = listWorktrees(ctx.mainRoot).filter((w) => w.prunable);
  const merged = git(["branch", "--merged", `${cfg.remote}/${base}`, "--format=%(refname:short)"]).stdout.split("\n").filter(Boolean);
  const inUse = new Set(listWorktrees(ctx.mainRoot).map((w) => w.branch));
  const agentBranches = merged.filter((b) => /^worktree-agent-/.test(b) && !inUse.has(b));
  // Só a flag pura: `--volumes=false` não pode apagar (o parseArgs guarda a string, que é truthy).
  if (a.volumes !== undefined && a.volumes !== true) fail("--volumes não recebe valor (use: wt clean --yes --volumes)", 2);
  const volumes = findOrphanVolumes();
  const compose = findOrphanCompose();
  const plan = { prunable: prunable.map((w) => w.path), branches: agentBranches, compose: compose.map((c) => c.project), volumes: volumes.map((v) => v.name) };
  const volumesHint = volumes.length || compose.length ? "volumes de worktrees já removidos: confira a lista e apague com wt clean --yes --volumes" : null;
  if (!a.yes) {
    print({ dryRun: true, ...plan, hint: `rode com --yes para aplicar${volumesHint ? `; ${volumesHint}` : ""}` }, true);
    return;
  }
  git(["worktree", "prune", "-v"]);
  for (const b of agentBranches) git(["branch", "-d", b]);
  // Compose de worktree removido: contêineres e rede saem com --yes; os volumes, só com --volumes (#345).
  const composeDown = [];
  const composeFailed = [];
  for (const c of compose) {
    const r = run("docker", ["compose", "-p", c.project, "down", "--remove-orphans", ...(a.volumes ? ["--volumes"] : [])]);
    if (r.code === 0) composeDown.push(c.project);
    else composeFailed.push({ name: c.project, error: r.stderr.trim().split("\n").pop() });
  }
  if (!a.volumes) {
    print({ applied: true, ...plan, compose: composeDown, volumes: [], ...(composeFailed.length && { composeFailed }), ...(volumes.length && { volumesKept: plan.volumes }), ...(volumesHint && { hint: volumesHint }) }, true);
    if (composeFailed.length) process.exit(1);
    return;
  }
  // Um por vez: o Docker recusa volume que voltou a ter contêiner, e o resto segue.
  const removed = [];
  const failed = [];
  for (const v of volumes) {
    const r = run("docker", ["volume", "rm", v.name]);
    if (r.code === 0) removed.push(v.name);
    else failed.push({ name: v.name, error: r.stderr.trim().split("\n").pop() });
  }
  print({ applied: true, ...plan, compose: composeDown, volumes: removed, ...(composeFailed.length && { composeFailed }), ...(failed.length && { volumesFailed: failed }) }, true);
  if (failed.length || composeFailed.length) process.exit(1);
}

/** Volumes órfãos deste repo (lib/wt.mjs → orphanVolumes). Sem Docker, lista vazia; com --volumes, avisa. */
function findOrphanVolumes() {
  const ls = run("docker", ["volume", "ls", "--filter", "dangling=true", "--format", VOLUME_LS_FORMAT], { timeout: 15000 });
  if (ls.code !== 0) {
    if (a.volumes) process.stderr.write(`aviso: não listei os volumes do Docker: ${ls.stderr.trim().split("\n").pop() || "docker não respondeu"}\n`);
    return [];
  }
  const repoSlug = slugify(ctx.repoDirName, 30);
  // Projeto de cada worktree registrado: o do estado e o derivado da pasta (estado ausente ou de um wt antigo).
  // O prunable entra pela pasta: pode ser um disco desmontado, e o worktree volta.
  const live = [];
  for (const w of listWorktrees(ctx.mainRoot)) {
    const project = w.prunable ? null : readState(w.path)?.composeProject;
    if (project) live.push(project);
    const dir = basename(w.path);
    if (dir.startsWith(`${ctx.repoDirName}-`)) live.push(`${repoSlug}_${slugify(dir.slice(ctx.repoDirName.length + 1), 20)}`);
    live.push(composeDirName(dir));
  }
  // O slug perde informação (`my-app` e `my_app`; pasta `site_2024` ao lado do repo `site`): projeto que bate com
  // uma pasta irmã existente pode ser de outro repositório, ou de um worktree dele, e não é tratado como órfão.
  try {
    for (const d of readdirSync(dirname(ctx.mainRoot), { withFileTypes: true })) if (d.isDirectory()) live.push(slugify(d.name, 51), composeDirName(d.name));
  } catch {
    // pasta pai ilegível: segue só com os worktrees registrados
  }
  return orphanVolumes(ls.stdout, repoSlug, live, composeDirName(ctx.repoDirName));
}

/** Nome que o compose dá ao projeto pela pasta (minúsculas, só [a-z0-9_-]). */
const composeDirName = (dir) => dir.toLowerCase().replace(/[^a-z0-9_-]/g, "");

/** Projetos compose (com contêiner) de pastas irmãs `<repo>-*` já apagadas (lib/wt.mjs → orphanComposeProjects). */
function findOrphanCompose() {
  const ps = run("docker", ["ps", "-a", "--format", COMPOSE_PS_FORMAT], { timeout: 15000 });
  if (ps.code !== 0) return [];
  const liveDirs = listWorktrees(ctx.mainRoot).map((w) => realDir(w.path));
  return orphanComposeProjects(parseComposePs(ps.stdout), realDir(ctx.mainRoot), liveDirs, existsSync);
}

/** Caminho real (o Docker grava o working_dir pelo caminho real; o git pode devolver um com symlink). */
function realDir(p) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

const cmds = { new: cmdNew, ls: cmdLs, list: cmdLs, env: cmdEnv, sync: cmdSync, stop: cmdStop, rm: cmdRm, remove: cmdRm, clean: cmdClean };
if (!cmds[verb]) fail(`subcomando desconhecido: ${verb}\n\n${HELP}`, 2);
Promise.resolve(cmds[verb]()).catch((e) => fail(e.message));

// Sequências mecânicas do fluxo, que os commands descreviam em prosa: start, pré-checagem do PR e finish.
// A skill fica com o julgamento e a confirmação; aqui ficam a sequência, a verificação e a recusa (ADR 0006).
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { closingRefs } from "./forge.mjs";
import { gatesStatus, headState, readGatesState } from "./gates.mjs";
import { TYPES, checkCommitMsg, parseScopes } from "./githooks.mjs";
import { issueFromBranch } from "./resume.mjs";
import { run } from "./sh.mjs";
import { listWorktrees } from "./wt.mjs";

const WT = join(dirname(fileURLToPath(import.meta.url)), "..", "wt.mjs");

const git = (root, ...a) => run("git", a, { cwd: root });
const must = (root, ...a) => {
  const r = git(root, ...a);
  if (r.code !== 0) throw new Error(`git ${a.join(" ")}: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout.trim();
};
/** Pasta do worktree que está na `branch`, ou null. */
export const worktreeOf = (root, branch) => listWorktrees(root).find((w) => w.branch === branch)?.path ?? null;
const sleepSync = (s) => s > 0 && Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, s * 1000);
const hasRemote = (ctx, b) => git(ctx.root, "rev-parse", "--verify", "--quiet", `refs/remotes/${ctx.config.remote}/${b}`).code === 0;

/** Nome da branch pelo `branches.pattern` (sem slug, como o `wt new` sem --slug). */
export function branchName(pattern = "{type}/{issue}", { type, issue }) {
  return pattern.replace("{type}", type).replace("{issue}", String(issue)).replace("{slug}", "").replace(/-$/, "");
}

/** Base da branch de trabalho: épico, hotfix (produção) ou a integração (produção, se não houver integração no remoto). */
export function startBase(ctx, { hotfix = false, epic = null } = {}) {
  const b = ctx.config.branches;
  if (epic) return `${b.epicPrefix ?? "epic/"}${epic}`;
  if (hotfix || !b.integration) return b.production;
  return hasRemote(ctx, b.integration) ? b.integration : b.production;
}

/**
 * forge start: confere a issue, busca a base no remoto, cria a branch (na pasta ou num worktree irmão),
 * liga à issue e publica. Devolve { branch, base, worktree, steps }.
 */
export function start(ctx, f, { issue, type, worktree = false, hotfix = false, epic = null }) {
  if (!/^[1-9]\d*$/.test(String(issue))) throw new Error(`número de issue inválido: ${issue}`);
  if (!TYPES.includes(type)) throw new Error(`tipo "${type}" desconhecido; use um de: ${TYPES.join(", ")}`);
  const i = f.issueView(issue);
  if (i.isPr) throw new Error(`#${issue} é um PR, não uma issue`);
  if (i.state !== "open") throw new Error(`issue #${issue} está ${i.state}`);
  const branch = branchName(ctx.config.branches.pattern, { type, issue });
  if (!/^[a-z0-9/-]+$/.test(branch)) throw new Error(`nome de branch inválido: ${branch} (só [a-z0-9/-])`);
  const { remote } = ctx.config;
  const base = startBase(ctx, { hotfix, epic });
  const steps = [];
  must(ctx.root, "fetch", "--quiet", remote, base);
  steps.push(`fetch ${remote}/${base}`);
  if (!hasRemote(ctx, base)) throw new Error(`${remote}/${base} não existe`);
  if (ctx.branch === branch) throw new Error(`já está na branch ${branch}`);
  if (git(ctx.root, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`).code === 0) throw new Error(`a branch ${branch} já existe localmente: git switch ${branch}`);
  if (!worktree && headState(ctx.root).dirty) throw new Error("há mudanças sem commit: commite, guarde (git stash) ou use --worktree");
  // Branch que já existe no remoto (outra máquina, outro agente, "Create branch" do GitHub): continua dela.
  const fetchBranch = () => must(ctx.root, "fetch", "--quiet", remote, `+${branch}:refs/remotes/${remote}/${branch}`);
  // ls-remote sai com 2 quando a branch não existe; outro código é rede ou permissão, e aí nada foi criado.
  const probe = git(ctx.root, "ls-remote", "--exit-code", "--heads", remote, `refs/heads/${branch}`);
  if (probe.code !== 0 && probe.code !== 2) throw new Error(`não consegui consultar ${remote}: ${probe.stderr.trim()}`);
  let existing = probe.code === 0;
  // Sem branch remota, o `gh issue develop` cria e liga (ele só liga criando). Depois, a branch local parte
  // da remota que ele criou: se a base andou entre o fetch e o develop, não há push recusado.
  if (!existing) {
    const link = f.branchFromIssue(issue, branch, base);
    steps.push(link.ok ? `branch criada e ligada à #${issue}` : `aviso: branch não ligada à #${issue} (${link.hint})`);
    // Ligou: a branch remota existe de verdade, e um erro aqui precisa aparecer, não virar push recusado.
    if (link.ok) {
      fetchBranch();
      existing = true;
    }
  } else {
    fetchBranch();
    steps.push(`aviso: ${remote}/${branch} já existia: continua dela. Se ela não estiver ligada à #${issue}, ligue pelo GitHub (o gh só liga criando)`);
  }

  let dir = ctx.root;
  if (worktree) {
    // O wt new usa a branch remota quando ela existe.
    const r = run(process.execPath, [WT, "new", String(issue), "--type", type, "--from", `${remote}/${base}`, ...(hotfix ? ["--hotfix"] : [])], { cwd: ctx.root });
    if (r.code !== 0) throw new Error(`wt new falhou: ${(r.stderr || r.stdout).trim()}`);
    dir = worktreeOf(ctx.root, branch);
    if (!dir) throw new Error(`wt new terminou, mas não achei o worktree da ${branch}`);
    steps.push(`wt new → ${dir}`);
  } else {
    if (existing) must(ctx.root, "switch", "--quiet", "-c", branch, "--track", `${remote}/${branch}`);
    else must(ctx.root, "switch", "--quiet", "-c", branch, `${remote}/${base}`);
    steps.push(existing ? `switch -c ${branch} --track ${remote}/${branch}` : `switch -c ${branch} ${remote}/${base}`);
  }
  must(dir, "push", "--quiet", "-u", remote, `${branch}:${branch}`);
  steps.push(`push -u ${remote} ${branch}`);
  return { branch, base, worktree: worktree ? dir : null, steps };
}

/**
 * Pré-checagem do `forge pr create` para a branch atual. Devolve a lista de motivos (vazia = ok):
 * gates verde no SHA, branch publicada e em dia com a base, título Conventional e `Closes #<issue>`.
 */
export function prChecks(ctx, { title, base, body = "" }) {
  const problems = [];
  const { remote } = ctx.config;
  const head = headState(ctx.root);
  const gs = gatesStatus(readGatesState(ctx.root), head.sha);
  if (gs.status !== "green") problems.push(`gates ${gs.status} no HEAD: ${gs.detail}. Rode gates`);
  // Um fetch só para base e branch; se falhar, descobre qual das duas não existe.
  const both = git(ctx.root, "fetch", "--quiet", remote, base, ctx.branch).code === 0;
  const baseOk = both || git(ctx.root, "fetch", "--quiet", remote, base).code === 0;
  const onRemote = both || git(ctx.root, "fetch", "--quiet", remote, ctx.branch).code === 0;
  const remoteSha = git(ctx.root, "rev-parse", "--verify", "--quiet", `refs/remotes/${remote}/${ctx.branch}`).stdout.trim();
  if (!onRemote || !remoteSha) problems.push(`a branch ${ctx.branch} não está no remoto: git push -u ${remote} ${ctx.branch}`);
  else if (remoteSha !== head.sha) problems.push(`o HEAD local não é o que está em ${remote}/${ctx.branch}: git push`);
  const behind = baseOk ? Number(git(ctx.root, "rev-list", "--count", `HEAD..${remote}/${base}`).stdout.trim() || 0) : 0;
  if (!baseOk) problems.push(`a base ${base} não existe em ${remote}`);
  else if (behind > 0) problems.push(`a branch está ${behind} commit(s) atrás de ${remote}/${base}: git merge ${remote}/${base} (ou rebase), gates e push`);
  const scopesFile = [ctx.root, ctx.mainRoot].map((d) => join(d, ".harness", "scopes.md")).find(existsSync);
  const bad = checkCommitMsg(title, parseScopes(scopesFile ? readFileSync(scopesFile, "utf8") : null));
  if (bad) problems.push(`título: ${bad}`);
  const issue = issueFromBranch(ctx.branch, ctx.config.branches.pattern);
  // O mesmo parser do `forge pr refs` e do finish: linha própria, fora de bloco de código.
  if (issue && !closingRefs({ body }).some((r) => r.number === issue)) problems.push(`a descrição não tem a linha "Closes #${issue}"`);
  return problems;
}

/** Workflow de release: `--workflow`, senão o `release.yml` gerado pelo `harness release`, se existir. */
export function releaseWorkflow(ctx, workflow) {
  if (workflow && workflow !== true) return String(workflow);
  return existsSync(join(ctx.root, ".github", "workflows", "release.yml")) ? "release.yml" : null;
}

/** Commit cujo release se acompanha: o pedido ou o topo da produção no remoto (o merge recém-feito). */
export function releaseSha(ctx, sha) {
  const { remote, branches } = ctx.config;
  must(ctx.root, "fetch", "--quiet", remote, branches.production);
  return sha && sha !== true ? must(ctx.root, "rev-parse", String(sha)) : must(ctx.root, "rev-parse", `${remote}/${branches.production}`);
}

/** Última tag alcançável pela produção, depois de buscar as tags. */
export function latestTag(ctx) {
  const { remote, branches } = ctx.config;
  git(ctx.root, "fetch", "--quiet", "--tags", remote);
  const r = git(ctx.root, "describe", "--tags", "--abbrev=0", `${remote}/${branches.production}`);
  return r.code === 0 ? r.stdout.trim() : null;
}

/**
 * forge release sync: compara integração e produção depois da release. `left` = commits só da integração,
 * `right` = só da produção. `0 N` = só atrás (PR de sincronização direto); `1 0` = sincronizada pelo merge.
 */
export function syncState(ctx, f) {
  const { remote, branches } = ctx.config;
  if (!branches.integration) throw new Error("repo de branch única (branches.integration: null): não há o que sincronizar");
  must(ctx.root, "fetch", "--quiet", remote, branches.integration, branches.production);
  const [left, right] = must(ctx.root, "rev-list", "--left-right", "--count", `${remote}/${branches.integration}...${remote}/${branches.production}`).split(/\s+/).map(Number);
  const pr = f.prList({ base: branches.integration, state: "open", limit: 20 }).find((p) => p.head === branches.production) ?? null;
  const state = right === 0 ? "in-sync" : left === 0 ? "behind" : "diverged";
  const hint = {
    "in-sync": `${branches.integration} já tem tudo da ${branches.production}`,
    behind: `${branches.integration} só está atrás: ${pr ? `PR #${pr.number}` : "abra o PR de sincronização"} (${branches.production} → ${branches.integration})`,
    diverged: `${branches.integration} tem commits próprios: o PR de sincronização leva um merge normal e precisa de CI ou validação`,
  }[state];
  return { integration: branches.integration, production: branches.production, left, right, state, hint, pr };
}

/** Linha acrescentada à descrição quando a pré-checagem é pulada: o motivo fica registrado no PR. */
export const skipNote = (reason, problems) => `\n\n> Pré-checagem do \`forge pr create\` pulada: ${reason}\n${problems.map((p) => `> - ${p}`).join("\n")}\n`;

/**
 * forge pr finish: depois do merge, volta à base, remove worktree e branch locais, fecha as issues pelas
 * regras de `source` e atualiza o PR de release aberto. Issues do corpo fora da branch padrão só com closeBody.
 */
export function finish(ctx, f, n, { closeBody = false, defaultBranch } = {}) {
  const pr = f.prView(n);
  if (pr.state !== "merged") throw new Error(`PR #${n} está ${pr.state}, não mesclado`);
  const { remote, branches } = ctx.config;
  if (ctx.isWorktree && ctx.branch === pr.head) throw new Error(`rode do checkout principal (${ctx.mainRoot}): este worktree é o da ${pr.head}`);
  const root = ctx.mainRoot;
  const steps = [];
  const current = git(root, "branch", "--show-current").stdout.trim();
  must(root, "fetch", "--quiet", "--prune", remote);
  // Falha local (base divergente, base em outro worktree) só avisa: issues e release seguem, e o finish pode ser repetido.
  const soft = (label, ...a) => {
    const r = git(root, ...a);
    steps.push(r.code === 0 ? label : `aviso: ${label} falhou (${(r.stderr || r.stdout).trim().split("\n")[0]})`);
  };
  if (current === pr.head) {
    if (headState(root).dirty) throw new Error(`há mudanças sem commit na ${pr.head}: resolva antes de voltar à ${pr.base}`);
    soft(`switch ${pr.base}`, "switch", "--quiet", pr.base);
  }
  if (git(root, "branch", "--show-current").stdout.trim() === pr.base) soft(`pull --ff-only ${remote} ${pr.base}`, "pull", "--quiet", "--ff-only", remote, pr.base);
  const wtPath = worktreeOf(root, pr.head);
  if (wtPath && wtPath !== root) {
    const r = run(process.execPath, [WT, "rm", wtPath], { cwd: root });
    steps.push(r.code === 0 ? `wt rm ${wtPath}` : `aviso: wt rm ${wtPath} falhou: ${(r.stderr || r.stdout).trim().split("\n")[0]}`);
  }
  const protectedBranches = [branches.production, branches.integration].filter(Boolean);
  if (!protectedBranches.includes(pr.head) && git(root, "rev-parse", "--verify", "--quiet", `refs/heads/${pr.head}`).code === 0) {
    const r = git(root, "branch", "-d", pr.head);
    steps.push(r.code === 0 ? `branch -d ${pr.head}` : `aviso: branch ${pr.head} não apagada (${r.stderr.trim().split("\n")[0]}); confira e use git branch -D`);
  }

  const closed = [];
  const pending = [];
  const autoClosed = pr.base === defaultBranch;
  for (const ref of closingRefs(pr)) {
    let i;
    try {
      i = f.issueView(ref.number);
      // Na base padrão o GitHub fecha as do corpo logo depois do merge, mas não na hora: confere de novo.
      if (autoClosed && ref.source === "body" && !closeBody && !i.isPr && i.state === "open") {
        sleepSync(Number(process.env.FORGE_AUTOCLOSE_WAIT ?? 5));
        i = f.issueView(ref.number);
      }
    } catch {
      pending.push({ ...ref, reason: "não consegui ler a issue" });
      continue;
    }
    if (i.isPr || i.state !== "open") continue;
    const toBase = autoClosed ? `Concluída no PR #${n}.` : `Concluída no PR #${n}, mesclado na ${pr.base}. Chega à ${branches.production} com a próxima release.`;
    if (ref.source === "branch" || closeBody) {
      f.issueClose(ref.number, { comment: toBase });
      closed.push(ref.number);
    } else if (!autoClosed) pending.push({ ...ref, reason: "veio do corpo do PR: confirme com o usuário e rode forge pr finish --close-body" });
    else pending.push({ ...ref, reason: "base padrão, mas o GitHub não fechou: confira e, com OK, forge pr finish --close-body" });
  }

  let release = null;
  if (branches.integration && pr.base === branches.integration) {
    const rel = f.prList({ base: branches.production, state: "open" }).find((p) => p.head === branches.integration);
    if (rel) {
      const full = f.prView(rel.number);
      const have = new Set((full.body ?? "").split("\n").map((l) => l.trim()));
      const lines = [`- #${n} ${pr.title}`, ...closingRefs(pr).map((r) => `Closes #${r.number}`)].filter((l) => !have.has(l));
      if (lines.length) {
        f.prEditBody(rel.number, `${(full.body ?? "").trimEnd()}\n${lines.join("\n")}\n`);
        release = rel.number;
      }
    }
  }
  return { pr: n, base: pr.base, head: pr.head, steps, closed, pending, release };
}

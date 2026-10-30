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

const WT = join(dirname(fileURLToPath(import.meta.url)), "..", "wt.mjs");

const git = (root, ...a) => run("git", a, { cwd: root });
const must = (root, ...a) => {
  const r = git(root, ...a);
  if (r.code !== 0) throw new Error(`git ${a.join(" ")}: ${(r.stderr || r.stdout).trim()}`);
  return r.stdout.trim();
};
/** Pasta do worktree que está na `branch`, ou null. */
export function worktreeOf(root, branch) {
  const block = git(root, "worktree", "list", "--porcelain").stdout.split("\n\n").find((b) => b.split("\n").includes(`branch refs/heads/${branch}`));
  return block?.match(/^worktree (.+)$/m)?.[1] ?? null;
}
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

  let dir = ctx.root;
  if (worktree) {
    const r = run(process.execPath, [WT, "new", String(issue), "--type", type, "--from", `${remote}/${base}`, ...(hotfix ? ["--hotfix"] : [])], { cwd: ctx.root });
    if (r.code !== 0) throw new Error(`wt new falhou: ${(r.stderr || r.stdout).trim()}`);
    dir = worktreeOf(ctx.root, branch);
    if (!dir) throw new Error(`wt new terminou, mas não achei o worktree da ${branch}`);
    steps.push(`wt new → ${dir}`);
  } else {
    if (headState(ctx.root).dirty) throw new Error("há mudanças sem commit: commite, guarde (git stash) ou use --worktree");
    must(ctx.root, "switch", "--quiet", "-c", branch, `${remote}/${base}`);
    steps.push(`switch -c ${branch} ${remote}/${base}`);
  }
  const link = f.branchFromIssue(issue, branch, base);
  steps.push(link.ok ? `branch ligada à #${issue}` : `aviso: branch não ligada à #${issue} (${link.hint})`);
  must(dir, "push", "--quiet", "-u", remote, `${branch}:${branch}`);
  steps.push(`push -u ${remote} ${branch}`);
  return { branch, base, worktree: worktree ? dir : null, steps };
}

const CLOSES = (n) => new RegExp(`^\\s*(?:[-*]\\s+)?(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\\s+#${n}\\b`, "im");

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
  git(ctx.root, "fetch", "--quiet", remote, base);
  const onRemote = git(ctx.root, "fetch", "--quiet", remote, ctx.branch).code === 0;
  const remoteSha = git(ctx.root, "rev-parse", "--verify", "--quiet", `refs/remotes/${remote}/${ctx.branch}`).stdout.trim();
  if (!onRemote || !remoteSha) problems.push(`a branch ${ctx.branch} não está no remoto: git push -u ${remote} ${ctx.branch}`);
  else if (remoteSha !== head.sha) problems.push(`o HEAD local não é o que está em ${remote}/${ctx.branch}: git push`);
  const behind = Number(git(ctx.root, "rev-list", "--count", `HEAD..${remote}/${base}`).stdout.trim() || 0);
  if (behind > 0) problems.push(`a branch está ${behind} commit(s) atrás de ${remote}/${base}: git merge ${remote}/${base} (ou rebase), gates e push`);
  const scopesFile = [ctx.root, ctx.mainRoot].map((d) => join(d, ".harness", "scopes.md")).find(existsSync);
  const bad = checkCommitMsg(title, parseScopes(scopesFile ? readFileSync(scopesFile, "utf8") : null));
  if (bad) problems.push(`título: ${bad}`);
  const issue = issueFromBranch(ctx.branch, ctx.config.branches.pattern);
  if (issue && !CLOSES(issue).test(body)) problems.push(`a descrição não tem a linha "Closes #${issue}"`);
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
  const pr = f.prList({ base: branches.integration, state: "all", limit: 20 }).find((p) => p.head === branches.production) ?? null;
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
  if (current === pr.head) {
    if (headState(root).dirty) throw new Error(`há mudanças sem commit na ${pr.head}: resolva antes de voltar à ${pr.base}`);
    must(root, "switch", "--quiet", pr.base);
    steps.push(`switch ${pr.base}`);
  }
  if (git(root, "branch", "--show-current").stdout.trim() === pr.base) {
    must(root, "pull", "--quiet", "--ff-only", remote, pr.base);
    steps.push(`pull --ff-only ${remote} ${pr.base}`);
  }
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
  }

  let release = null;
  if (branches.integration && pr.base === branches.integration) {
    const rel = f.prList({ base: branches.production, state: "open" }).find((p) => p.head === branches.integration);
    if (rel) {
      const full = f.prView(rel.number);
      const lines = [`- #${n} ${pr.title}`, ...closingRefs(pr).map((r) => `Closes #${r.number}`)].filter((l) => !full.body?.includes(l));
      if (lines.length) {
        f.prEditBody(rel.number, `${(full.body ?? "").trimEnd()}\n${lines.join("\n")}\n`);
        release = rel.number;
      }
    }
  }
  return { pr: n, base: pr.base, head: pr.head, steps, closed, pending, release };
}

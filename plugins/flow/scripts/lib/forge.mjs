// Seleciona o driver de forge a partir do contexto do repositório. O harness só suporta GitHub.
import { githubDriver } from "./forge-github.mjs";

/** Mensagem de erro para remote fora do GitHub (host desconhecido ou forge da config diferente de "github"). */
export function unsupportedForgeMessage(ctx) {
  const host = ctx.remote?.host ?? ctx.forge ?? "desconhecido";
  return `forge não suportado: ${host}; o harness só suporta GitHub`;
}

export function getForge(ctx) {
  if (!ctx.repo) throw new Error(`remote '${ctx.remote.name}' ausente ou ilegível; defina "repo" no .harness/config.json`);
  if (ctx.forge === "github") return githubDriver(ctx);
  throw new Error(unsupportedForgeMessage(ctx));
}

/** Falhas que não são da branch (`cause` de um check): o que dizer ao usuário. */
export const CAUSES = {
  billing: "cota ou limite de gasto do Actions: o job nem começou (libere a cobrança ou use um runner self-hosted)",
  startup_failure: "workflow não iniciou (startup_failure): YAML inválido ou reusable workflow inacessível (repo privado chamado de repo público)",
};

/** Resume uma lista de checks em { state, counts } — state: none | pending | success | failure. */
export function summarize(checks) {
  const counts = {};
  for (const c of checks) counts[c.status] = (counts[c.status] ?? 0) + 1;
  let state = "success";
  if (!checks.length) state = "none";
  else if (counts.pending) state = "pending";
  else if (counts.failure || counts.cancelled) state = "failure";
  return { state, counts };
}

/**
 * Decide o fim do `forge ci wait`. Só checks com runId são workflows da CI (Actions); os demais são
 * apps externos (ex.: GitGuardian), que rodam até em PR com paths-ignore ou [skip ci] e costumam
 * terminar antes de os workflows aparecerem. Sem workflow, espera até o prazo de aparecer; depois,
 * sai com 3 (sem CI) listando os externos. Devolve null para continuar esperando.
 */
export function waitOutcome(checks, { appearExpired }) {
  const s = summarize(checks);
  if (s.state === "pending") return null;
  if (s.state === "failure") {
    // Todas as falhas são de infraestrutura (cota, workflow que não iniciou): exit 4, nada a corrigir na branch.
    // Cancelado não decide (job irmão derrubado pela falha); só cancelado, sem falha, segue exit 1.
    const failed = checks.filter((c) => c.status === "failure");
    return failed.length && failed.every((c) => c.cause) ? { exit: 4, state: "failure", infra: true } : { exit: 1, state: "failure" };
  }
  if (!checks.some((c) => c.runId)) {
    if (!appearExpired) return null;
    return { exit: 3, state: "none", external: checks.map((c) => c.name) };
  }
  return { exit: 0, state: "success" };
}

/**
 * Issues que um PR resolve: o sufixo numérico da branch (fix/39 → 39) e as linhas próprias
 * "Closes/Fixes/Resolves #N" do corpo, fora de blocos de código. Menção no meio de frase não conta.
 */
export function closingRefs(pr) {
  const refs = new Map();
  const fromBranch = String(pr.head ?? "").match(/(?:^|\/)(\d+)(?:-[a-z0-9-]*)?$/);
  if (fromBranch) refs.set(Number(fromBranch[1]), { number: Number(fromBranch[1]), source: "branch" });
  let code = false;
  for (const line of String(pr.body ?? "").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      code = !code;
      continue;
    }
    if (code) continue;
    const m = line.match(/^\s*(?:[-*]\s+)?(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)[.,;]?\s*$/i);
    if (m && !refs.has(Number(m[1]))) refs.set(Number(m[1]), { number: Number(m[1]), source: "body" });
  }
  return [...refs.values()];
}

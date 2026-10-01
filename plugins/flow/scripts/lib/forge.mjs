// Seleciona o driver de forge (GitHub ou Gitea) a partir do contexto do repositório.
import { githubDriver } from "./forge-github.mjs";
import { giteaDriver } from "./forge-gitea.mjs";

export function getForge(ctx) {
  if (!ctx.repo) throw new Error(`remote '${ctx.remote.name}' ausente ou ilegível; defina "repo" no .harness/config.json`);
  if (ctx.forge === "github") return githubDriver(ctx);
  if (ctx.forge === "gitea") return giteaDriver(ctx);
  throw new Error(`forge desconhecido: ${ctx.forge}`);
}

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

// Modelo de branches do projeto: git flow (integração → produção) ou branch única, conferido contra o remoto.

/**
 * `branches.integration` para o `harness init`. Devolve { integration, note } (note: aviso para o plano).
 * - Config sem `branches`: a integração do perfil (padrão develop) se existe no remoto; senão branch única,
 *   com aviso, ou criada com `create` (o chamador faz o push).
 * - Config com `integration: null` (vindo de template) e origin/develop existente: reavalia para develop.
 */
export function decideIntegration({ existing = {}, profileBranches = {}, hasRemote, create = false }) {
  if (existing.branches) {
    if (existing.branches.integration === null && hasRemote("develop")) {
      return { integration: "develop", note: "o config dizia branch única (integration: null), mas origin/develop existe: usando develop" };
    }
    return { integration: existing.branches.integration ?? null, note: null };
  }
  if ("integration" in profileBranches && profileBranches.integration === null) return { integration: null, note: null };
  const wanted = profileBranches.integration ?? "develop";
  if (hasRemote(wanted)) return { integration: wanted, note: null };
  if (create) return { integration: wanted, create: wanted, note: `cria origin/${wanted} a partir da produção (git flow)` };
  return {
    integration: null,
    note: `origin/${wanted} não existe: branch única (integration: null). Para git flow, rode harness init --create-develop --yes`,
  };
}

/** Linhas do `harness doctor`: { name, pass, detail }. */
export function branchReport({ integration, production }, hasRemote) {
  const out = [];
  if (!hasRemote(production)) out.push({ name: "branch de produção", pass: false, detail: `${production} não existe no remoto` });
  if (integration) {
    const exists = hasRemote(integration);
    out.push({
      name: "modelo de branches",
      pass: exists,
      detail: exists
        ? `git flow: ${integration} → ${production}`
        : `o config pede a integração ${integration}, que não existe no remoto: crie (git push origin ${production}:${integration}) ou use integration: null`,
    });
  } else {
    const develop = hasRemote("develop");
    out.push({
      name: "modelo de branches",
      pass: !develop,
      detail: develop ? "o config é de branch única (integration: null), mas origin/develop existe: ajuste branches.integration" : `branch única: ${production}`,
    });
  }
  return out;
}

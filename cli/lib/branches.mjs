// Modelo de branches do projeto: git flow (integração → produção) ou branch única, conferido contra o remoto.
import { run } from "../../plugins/flow/scripts/lib/sh.mjs";

/**
 * `branches.integration` para o `harness init`. Devolve { integration, create?, note? }; `keep: true` quando o
 * config já tem `branches` e nada muda (o chamador não mexe no objeto).
 * - Config com `branches`: vale o que está lá. `integration: null` com origin/develop existente só gera aviso
 *   (pode ser escolha deliberada); `create` (`--create-develop`) é a escolha explícita pelo git flow.
 * - Sem `branches`: a integração do perfil (padrão develop) se existe no remoto. Perfil com `integration: null`
 *   explícito é branch única sem aviso. Senão, branch única com aviso, ou criada com `create`.
 */
export function decideIntegration({ existing = {}, profileBranches = {}, hasRemote, create = false }) {
  const eb = existing.branches;
  const wanted = (eb ? null : profileBranches.integration) || "develop";
  const make = () => (hasRemote(wanted) ? { integration: wanted, note: null } : { integration: wanted, create: wanted, note: `cria origin/${wanted} a partir da produção (git flow)` });
  if (eb) {
    if (eb.integration !== null) return { keep: true, note: null };
    if (create) return make();
    return {
      keep: true,
      note: hasRemote("develop") ? "o config diz branch única (integration: null), mas origin/develop existe: para git flow, rode harness init --create-develop --yes" : null,
    };
  }
  if (create) return make();
  if ("integration" in profileBranches && profileBranches.integration === null) return { integration: null, note: null };
  if (hasRemote(wanted)) return { integration: wanted, note: null };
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
        : `o config pede a integração ${integration}, que não existe no remoto: crie (harness init --create-develop --yes) ou use integration: null`,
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

/**
 * Linhas "aviso: proteção" do doctor para a integração e a produção. `protection(b)` = forge.branchProtection.
 * Sempre aviso (não reprova o doctor): sem proteção no servidor, o merge só depende do hook guard.
 */
export function protectionReport({ integration, production }, protection) {
  const DOC = "docs/github-rulesets.md do harness";
  return [integration, production].filter(Boolean).map((b) => {
    const p = protection(b);
    const detail = {
      protected: `PR obrigatório no servidor (${p.rules.join(", ") || "proteção clássica"})`,
      unprotected: `sem ruleset nem proteção: push e merge direto só são barrados pelo hook guard (${DOC})`,
      unavailable: `repo privado em conta Free: o GitHub não protege branches sem o Pro (${DOC})`,
    }[p.state];
    return { name: `aviso: proteção de ${b} no GitHub`, pass: p.state === "protected", detail };
  });
}

/**
 * Linha do doctor sobre "Automatically delete head branches" (`delete_branch_on_merge`). Ligada, o GitHub apaga a
 * branch do PR no servidor, o que funciona também onde o cliente não consegue apagar (sessões na nuvem). Com git flow,
 * a integração é a branch do PR de release (`integração → produção`) e a produção é a do PR de sincronização
 * (`produção → integração`): sem proteção contra exclusão, a opção pode apagá-las. Por isso só recomenda ligar com
 * branch única ou com as duas protegidas (Restrict deletions). `deleteOnMerge` null (sem permissão de admin): nada.
 */
export function autoDeleteReport({ integration, production }, deleteOnMerge, protection) {
  if (typeof deleteOnMerge !== "boolean") return [];
  const name = "aviso: apagar a branch no merge (delete_branch_on_merge)";
  const DOC = "docs/github-rulesets.md do harness, § 3.4";
  const where = "Settings → General → Pull Requests → Automatically delete head branches";
  const exposed = (integration ? [integration, production] : []).filter((b) => !protection(b).blocksDeletion);
  const free = exposed.some((b) => protection(b).state === "unavailable");
  const list = exposed.join(" e ");
  if (exposed.length && deleteOnMerge) {
    const fix = free ? "desligue a opção (o plano não protege branches)" : `proteja ${list} com Restrict deletions ou desligue a opção`;
    return [{ name, pass: false, detail: `ligada, e ${list} sem proteção contra exclusão: o merge do PR de release ou de sincronização pode apagá-la(s). ${fix} (${DOC})` }];
  }
  if (exposed.length) return [{ name, pass: true, detail: `desligada; com ${list} sem proteção contra exclusão, mantenha assim e apague as branches mescladas à mão (${DOC})` }];
  if (deleteOnMerge) return [{ name, pass: true, detail: "ligada: o GitHub apaga a branch do PR no merge" }];
  return [{ name, pass: false, detail: `desligada: branch mesclada fica no remoto quando o cliente não consegue apagá-la (sessões na nuvem). Ligue em ${where} (${DOC})` }];
}

/** Cria `name` no remoto a partir de `<remote>/<from>` (a branch local pode estar atrasada). */
export function createRemoteBranch(root, { remote, from, name }) {
  return run("git", ["push", remote, `refs/remotes/${remote}/${from}:refs/heads/${name}`], { cwd: root }).code === 0;
}

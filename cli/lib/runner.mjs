// Runner self-hosted em repo público: o código de um PR de fora rodaria na máquina do dono.
import { run } from "../../plugins/flow/scripts/lib/sh.mjs";

const VARS = ["CI_RUNNER", "AGENT_RUNNER"];

/**
 * Para o doctor. Avisa quando o repo é público e uma das variáveis de runner aponta para outro que não o hospedado.
 * Trocar o `runs-on` no workflow não protege: no `pull_request`, vale o workflow do próprio PR. O que protege é o
 * repo público não ter runner self-hosted. null = nada a dizer (repo privado, sem gh ou sem permissão para ler).
 */
export function publicRunnerCheck(repo, api = (path) => run("gh", ["api", path], { timeout: 10_000 })) {
  const read = (path) => {
    try {
      const r = api(path);
      return r.code === 0 ? JSON.parse(r.stdout) : null;
    } catch {
      return null;
    }
  };
  if (!repo || read(`repos/${repo}`)?.private !== false) return null;
  const found = ["variables", "organization-variables"].flatMap((k) => read(`repos/${repo}/actions/${k}?per_page=30`)?.variables ?? []);
  const used = found.filter((v) => VARS.includes(v.name) && !/^(ubuntu|windows|macos)-/.test(v.value));
  const online = read(`repos/${repo}/actions/runners`)?.total_count ?? 0;
  if (!used.length && !online) return { name: "repo público sem runner self-hosted", ok: true, detail: "" };
  const why = [...used.map((v) => `variável ${v.name}`), ...(online ? [`${online} runner(s) registrado(s)`] : [])].join(" e ");
  return { name: "aviso: repo público com runner self-hosted", ok: false, detail: `${why}: um PR de fora roda código nessa máquina. Remova o runner do repo ou torne o repo privado (docs/security.md)` };
}

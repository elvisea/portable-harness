// Peças do `harness init`/`sync` que geram arquivos de configuração: formatação e .claude/settings.json.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { run } from "../../plugins/flow/scripts/lib/sh.mjs";

const uniq = (xs) => [...new Set(xs)];

/**
 * Formata com o Prettier do projeto (se instalado), para o arquivo gerado já nascer no estilo do
 * repo e o sync não brigar com o formatter. Sem Prettier, devolve o conteúdo intacto.
 */
export function formatter(root) {
  const bin = join(root, "node_modules/.bin/prettier");
  if (!existsSync(bin)) return (_, c) => c;
  return (rel, content) => {
    if (!/\.(md|mdc|json|ya?ml)$/.test(rel)) return content;
    const r = run(bin, ["--stdin-filepath", rel], { cwd: root, input: content });
    return r.code === 0 ? r.stdout : content;
  };
}

export function describeSource(s) {
  if (!s) return "?";
  if (s.source === "github") return `github.com/${s.repo}`;
  return s.url ?? s.path ?? JSON.stringify(s);
}

export function mergeSettings(cur, profile) {
  const s = structuredClone(cur ?? {});
  s.$schema ??= "https://json.schemastore.org/claude-code-settings.json";
  s.extraKnownMarketplaces = { ...(s.extraKnownMarketplaces ?? {}) };
  for (const [name, source] of Object.entries(profile.marketplaces)) s.extraKnownMarketplaces[name] = { source };
  s.enabledPlugins = { ...(s.enabledPlugins ?? {}) };
  for (const p of profile.plugins) s.enabledPlugins[p.includes("@") ? p : `${p}@${Object.keys(profile.marketplaces)[0]}`] = true;
  s.worktree = { baseRef: "head", ...(s.worktree ?? {}) };
  s.permissions = s.permissions ?? {};
  s.permissions.allow = uniq([...(s.permissions.allow ?? []), "Bash(forge:*)", "Bash(pm:*)", "Bash(gates:*)", "Bash(wt:*)", "Bash(harness doctor:*)"]);
  s.permissions.deny = uniq([...(s.permissions.deny ?? []), "Bash(git push --force:*)", "Bash(git push -f:*)", "Bash(git commit --no-verify:*)"]);
  return s;
}

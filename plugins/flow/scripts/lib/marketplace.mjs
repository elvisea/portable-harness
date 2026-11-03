// Repo do harness a partir do marketplace declarado no projeto (.claude/settings.json), nunca fixo no código.
// Um overlay ou fork que publica o plugin por outro marketplace muda o destino sem mudar o harness.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseRemoteUrl } from "./config.mjs";

const readJson = (f) => {
  if (!existsSync(f)) return {};
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return {};
  }
};

/** owner/repo de uma fonte de marketplace ({ source: "github", repo } ou { source: "git"|"url", url }); senão null. */
export function repoFromSource(src) {
  if (!src || typeof src !== "object") return null;
  if (src.source === "github" && /^[\w.-]+\/[\w.-]+$/.test(String(src.repo ?? ""))) return String(src.repo);
  const p = parseRemoteUrl(String(src.url ?? ""));
  if (p && (p.host === "github.com" || p.host.endsWith(".ghe.com"))) return `${p.owner}/${p.name}`;
  return null;
}

/**
 * Resolve o repo que publica o plugin `plugin` (padrão: flow), lendo `enabledPlugins` (`<plugin>@<marketplace>`)
 * e `extraKnownMarketplaces` do .claude/settings.json (o settings.local.json sobrepõe). Sem o plugin declarado,
 * vale o único marketplace declarado. Devolve { repo, marketplace } ou lança com a correção.
 */
export function harnessRepo(root, { plugin = "flow" } = {}) {
  const shared = readJson(join(root, ".claude", "settings.json"));
  const local = readJson(join(root, ".claude", "settings.local.json"));
  const markets = { ...(shared.extraKnownMarketplaces ?? {}), ...(local.extraKnownMarketplaces ?? {}) };
  const enabled = { ...(shared.enabledPlugins ?? {}), ...(local.enabledPlugins ?? {}) };
  const names = Object.keys(markets);
  if (!names.length) throw new Error("nenhum marketplace declarado em .claude/settings.json (extraKnownMarketplaces): rode `harness sync` ou declare o marketplace do harness");
  const fromPlugin = Object.keys(enabled)
    .filter((id) => enabled[id] !== false && id.split("@")[0] === plugin)
    .map((id) => id.split("@")[1])
    .find((m) => m && markets[m]);
  const marketplace = fromPlugin ?? (names.length === 1 ? names[0] : null);
  if (!marketplace) throw new Error(`plugin ${plugin} não está em enabledPlugins e há ${names.length} marketplaces declarados (${names.join(", ")}): use --plugin`);
  const repo = repoFromSource(markets[marketplace]?.source);
  if (!repo) throw new Error(`o marketplace ${marketplace} não aponta para um repo do GitHub (source.repo ou source.url)`);
  return { repo, marketplace };
}

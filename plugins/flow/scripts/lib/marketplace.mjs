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

/** { repo: owner/repo, host } de uma fonte de marketplace ({ source: "github", repo } ou { url }); senão null. */
export function repoFromSource(src) {
  if (!src || typeof src !== "object") return null;
  if (src.source === "github" && /^[\w.-]+\/[\w.-]+$/.test(String(src.repo ?? ""))) return { repo: String(src.repo), host: "github.com" };
  const p = parseRemoteUrl(String(src.url ?? ""));
  if (p && (p.host === "github.com" || p.host.endsWith(".ghe.com"))) return { repo: `${p.owner}/${p.name}`, host: p.host };
  return null;
}

/** Modo sync: a origem fica no .harness/manifest.json. Só vale para plugin que está na cópia do repo. */
function syncedRepo(root, plugin) {
  const { source } = readJson(join(root, ".harness", "manifest.json"));
  if (!/^[\w.-]+\/[\w.-]+$/.test(String(source ?? "")) || !existsSync(join(root, ".harness", "plugins", plugin))) return null;
  return { repo: source, host: "github.com", marketplace: "harness sync" };
}

/**
 * Resolve o repo que publica o plugin `plugin` (padrão: flow), lendo `enabledPlugins` (`<plugin>@<marketplace>`)
 * e `extraKnownMarketplaces` do .claude/settings.json (o settings.local.json sobrepõe). Sem o plugin declarado,
 * vale o repo de origem gravado pelo `harness sync` no manifesto (modo sync, sem marketplace) e, por fim, o único
 * marketplace declarado. Devolve { repo, host, marketplace } ou lança com a correção.
 */
export function harnessRepo(root, { plugin = "flow" } = {}) {
  const shared = readJson(join(root, ".claude", "settings.json"));
  const local = readJson(join(root, ".claude", "settings.local.json"));
  const markets = { ...(shared.extraKnownMarketplaces ?? {}), ...(local.extraKnownMarketplaces ?? {}) };
  const enabled = { ...(shared.enabledPlugins ?? {}), ...(local.enabledPlugins ?? {}) };
  const names = Object.keys(markets);
  const synced = syncedRepo(root, plugin);
  if (!names.length && !synced) throw new Error("nenhum marketplace declarado em .claude/settings.json (extraKnownMarketplaces): rode `harness sync` ou declare o marketplace do harness");
  const fromPlugin = Object.keys(enabled)
    .filter((id) => enabled[id] !== false && id.split("@")[0] === plugin)
    .map((id) => id.split("@")[1])
    .find((m) => m && markets[m]);
  if (!fromPlugin && synced) return synced;
  const marketplace = fromPlugin ?? (names.length === 1 ? names[0] : null);
  if (!marketplace) throw new Error(`plugin ${plugin} não está em enabledPlugins e há ${names.length} marketplaces declarados (${names.join(", ")}): use --plugin`);
  const src = repoFromSource(markets[marketplace]?.source);
  if (!src) throw new Error(`o marketplace ${marketplace} não aponta para um repo do GitHub (source.repo ou source.url)`);
  return { ...src, marketplace };
}

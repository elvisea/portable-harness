// Estado dos plugins declarados no .claude/settings.json do projeto × instalados no Claude Code.
// O Claude Code só oferece instalar quando o marketplace é desconhecido na máquina; se ele já é
// conhecido (outro projeto o registrou), os plugins declarados podem ficar sem instalar, em silêncio.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { run } from "../../plugins/flow/scripts/lib/sh.mjs";

const PLUGINS_DIR = join(homedir(), ".claude/plugins");

const readJson = (f) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};

/** Compara versões x.y.z; devolve <0, 0 ou >0. */
export function cmpVersion(a, b) {
  const pa = String(a ?? "0").split(".").map(Number);
  const pb = String(b ?? "0").split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/**
 * Classifica cada plugin declarado: ok | missing | outdated | disabled.
 * Funções puras sobre os dados; `pluginStatus` junta as fontes reais.
 */
export function classify({ declared, installed, known, published, roots }) {
  const out = [];
  for (const [id, wanted] of Object.entries(declared)) {
    if (wanted === false) continue;
    const [name, market] = id.split("@");
    const forHere = installed.filter(
      (p) => p.id === id && (p.scope === "user" || (p.projectPath && roots.includes(resolve(p.projectPath)))),
    );
    const best = forHere.sort((x, y) => cmpVersion(y.version, x.version))[0];
    const latest = published?.[market]?.[name] ?? null;
    let state = "ok";
    if (!known.includes(market)) state = "no-marketplace";
    else if (!best) state = "missing";
    else if (best.enabled === false) state = "disabled";
    else if (latest && cmpVersion(best.version, latest) < 0) state = "outdated";
    out.push({ id, name, market, state, installed: best?.version ?? null, latest });
  }
  return out;
}

export function pluginStatus(root, mainRoot) {
  const settings = readJson(join(root, ".claude/settings.json")) ?? {};
  const declared = settings.enabledPlugins ?? {};
  const marketplaces = settings.extraKnownMarketplaces ?? {};
  const knownFile = readJson(join(PLUGINS_DIR, "known_marketplaces.json")) ?? {};
  const known = Object.keys(knownFile);
  const published = {};
  for (const [name, m] of Object.entries(knownFile)) {
    const mk = readJson(join(m.installLocation ?? join(PLUGINS_DIR, "marketplaces", name), ".claude-plugin/marketplace.json"));
    published[name] = Object.fromEntries((mk?.plugins ?? []).map((p) => [p.name, p.version]));
  }
  const r = run("claude", ["plugin", "list", "--json"], { cwd: root, timeout: 60_000 });
  if (r.code === 127) return { available: false, reason: "CLI `claude` não encontrado no PATH", items: [], marketplaces };
  let installed = [];
  try {
    installed = JSON.parse(r.stdout);
  } catch {
    return { available: false, reason: "não consegui ler `claude plugin list --json`", items: [], marketplaces };
  }
  const roots = [resolve(root), resolve(mainRoot ?? root)];
  return { available: true, items: classify({ declared, installed, known, published, roots }), marketplaces };
}

/** Comandos que resolvem cada pendência (escopo project: grava no .claude/settings.json versionado). */
export function fixCommands(status) {
  const cmds = [];
  const addedMk = new Set();
  for (const i of status.items) {
    if (i.state === "no-marketplace" && !addedMk.has(i.market)) {
      const src = status.marketplaces[i.market]?.source;
      const where = src?.source === "github" ? src.repo : (src?.url ?? i.market);
      cmds.push(["claude", "plugin", "marketplace", "add", where, "--scope", "project"]);
      addedMk.add(i.market);
    }
    if (i.state === "outdated" && !addedMk.has(`update:${i.market}`)) {
      cmds.push(["claude", "plugin", "marketplace", "update", i.market]);
      addedMk.add(`update:${i.market}`);
    }
  }
  for (const i of status.items) {
    if (i.state === "no-marketplace" || i.state === "missing") cmds.push(["claude", "plugin", "install", i.id, "--scope", "project"]);
    if (i.state === "outdated") cmds.push(["claude", "plugin", "update", i.id, "--scope", "project"]);
    if (i.state === "disabled") cmds.push(["claude", "plugin", "enable", i.id, "--scope", "project"]);
  }
  return cmds;
}

export function describe(i) {
  return {
    ok: `${i.installed}`,
    missing: "declarado no .claude/settings.json, mas não instalado",
    "no-marketplace": `marketplace ${i.market} desconhecido nesta máquina`,
    outdated: `${i.installed} instalado; ${i.latest} publicado`,
    disabled: "instalado, mas desabilitado",
  }[i.state];
}

export const pluginsDirExists = () => existsSync(PLUGINS_DIR);

/**
 * Versões no cache que nenhuma instalação usa: `cache/<marketplace>/<plugin>/<versão>`, exceto as que
 * algum projeto ou o escopo user referencia em installed_plugins.json e a mais nova de cada plugin.
 * Só nos marketplaces pedidos (os declarados no projeto). Função pura sobre a listagem.
 */
export function pruneCandidates(cache, installedPaths, markets, cacheRoot = join(PLUGINS_DIR, "cache")) {
  const keep = new Set([...installedPaths].map((p) => resolve(p)));
  const out = [];
  for (const market of markets) {
    for (const [plugin, versions] of Object.entries(cache[market] ?? {})) {
      const sorted = [...versions].sort(cmpVersion);
      const newest = sorted.at(-1);
      for (const v of sorted) {
        const path = resolve(cacheRoot, market, plugin, v);
        if (v !== newest && !keep.has(path)) out.push({ market, plugin, version: v, path });
      }
    }
  }
  return out;
}

/** Lê o cache e o installed_plugins.json reais para o `pruneCandidates`. */
export function pruneScan(markets) {
  const cacheDir = join(PLUGINS_DIR, "cache");
  const ls = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []);
  const cache = Object.fromEntries(markets.map((m) => [m, Object.fromEntries(ls(join(cacheDir, m)).map((p) => [p, ls(join(cacheDir, m, p))]))]));
  const installed = readJson(join(PLUGINS_DIR, "installed_plugins.json"))?.plugins ?? {};
  const paths = Object.values(installed).flat().map((i) => i.installPath).filter(Boolean);
  return pruneCandidates(cache, paths, markets);
}

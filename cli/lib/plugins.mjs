// Estado dos plugins declarados no .claude/settings.json do projeto × instalados no Claude Code.
// O Claude Code só oferece instalar quando o marketplace é desconhecido na máquina; se ele já é
// conhecido (outro projeto o registrou), os plugins declarados podem ficar sem instalar, em silêncio.
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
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

/**
 * Plugins habilitados no settings sem instalação que valha para `roots` (escopo user ou project com o
 * `projectPath` de uma das pastas). Pura: recebe o `installed_plugins.json` já lido. Arquivo ausente ou
 * de formato desconhecido: null (não dá para afirmar nada).
 */
export function notInstalledHere(declared, installedFile, roots) {
  const plugins = installedFile?.plugins;
  if (!plugins || typeof plugins !== "object" || Array.isArray(plugins)) return null;
  const here = roots.map((r) => resolve(r));
  return Object.entries(declared ?? {})
    .filter(([, on]) => on !== false)
    .map(([id]) => id)
    .filter((id) => !(Array.isArray(plugins[id]) ? plugins[id] : []).some((p) => p?.scope === "user" || (p?.projectPath && here.includes(resolve(p.projectPath)))));
}

/**
 * `notInstalledHere` com o `.claude/settings.json` do projeto e o `installed_plugins.json` desta máquina.
 * Mais simples que o `pluginStatus` do doctor (sem o CLI `claude`, sem `enabled` nem versão): serve ao `sync`,
 * que só precisa saber se falta instalação para a pasta. Devolve o aviso pronto, ou null.
 */
export function installGapsNotice(root, mainRoot) {
  const declared = readJson(join(root, ".claude/settings.json"))?.enabledPlugins ?? {};
  const gaps = notInstalledHere(declared, readJson(join(PLUGINS_DIR, "installed_plugins.json")), [root, mainRoot ?? root]);
  if (!gaps?.length) return null;
  return `\naviso: plugin(s) declarado(s) no .claude/settings.json sem instalação para esta pasta: ${gaps.join(", ")}.\nRode harness plugins --install e reinicie a sessão (pasta movida ou renomeada: docs/adoption.md, "Mover ou renomear o projeto").`;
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

const SEMVER = /^\d+\.\d+\.\d+$/;
// Nome de marketplace vem do settings.json do repo: nada de `..`, `/` ou `\` que leve o rm para fora do cache.
export const safeName = (n) => /^[A-Za-z0-9._-]+$/.test(n) && n !== "." && n !== "..";

const realOr = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
};

/**
 * Versões no cache que nenhuma instalação usa: `cache/<marketplace>/<plugin>/<versão>`, exceto as que
 * algum projeto ou o escopo user referencia em installed_plugins.json e a mais nova de cada plugin.
 * Só nos marketplaces pedidos (os declarados no projeto). Plugin com alguma pasta fora de x.y.z
 * (hash do git, pré-release) fica inteiro: sem ordem confiável, não se sabe qual é a mais nova.
 */
export function pruneCandidates(cache, installedPaths, markets, cacheRoot = join(PLUGINS_DIR, "cache"), real = realOr) {
  const keep = new Set(installedPaths.map(real));
  const root = real(cacheRoot);
  const out = [];
  for (const market of markets.filter(safeName)) {
    for (const [plugin, versions] of Object.entries(cache[market] ?? {})) {
      if (!safeName(plugin) || !versions.every((v) => SEMVER.test(v))) continue;
      const sorted = [...versions].sort(cmpVersion);
      const newest = sorted.at(-1);
      for (const v of sorted) {
        const path = resolve(cacheRoot, market, plugin, v);
        const rel = relative(root, real(path));
        if (v === newest || keep.has(real(path)) || rel.startsWith("..") || isAbsolute(rel)) continue;
        out.push({ market, plugin, version: v, path });
      }
    }
  }
  return out;
}

/** Lê o cache e o installed_plugins.json reais para o `pruneCandidates`. Sem ler o arquivo, não poda nada. */
export function pruneScan(markets) {
  const cacheDir = join(PLUGINS_DIR, "cache");
  const file = join(PLUGINS_DIR, "installed_plugins.json");
  const data = readJson(file);
  if (!data || typeof data.plugins !== "object" || data.plugins === null || Array.isArray(data.plugins)) {
    throw new Error(`não consegui ler ${file} (ausente, inválido ou formato desconhecido): nada foi apagado`);
  }
  const entries = Object.values(data.plugins).flat();
  if (entries.some((i) => typeof i?.installPath !== "string")) throw new Error(`${file} tem entrada sem installPath: nada foi apagado`);
  const ls = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []);
  const safe = markets.filter(safeName);
  const cache = Object.fromEntries(safe.map((m) => [m, Object.fromEntries(ls(join(cacheDir, m)).map((p) => [p, ls(join(cacheDir, m, p))]))]));
  return pruneCandidates(cache, entries.map((i) => i.installPath), safe, cacheDir);
}

const PRUNE_WARN = "Sessão do Claude Code aberta antes de uma atualização pode estar numa dessas versões: reinicie as sessões antes.";

/** `harness plugins --prune`: lista (dry-run) ou apaga com `yes`. Devolve o resumo e quantas falharam. */
export function prune(markets, { yes = false, log = () => {} } = {}) {
  const list = pruneScan(markets);
  if (!list.length) return { summary: "nada a limpar: o cache só tem versões em uso e a mais nova de cada plugin", failed: 0 };
  if (!yes) {
    for (const c of list) log(`removível ${c.market}/${c.plugin} ${c.version}`);
    return { summary: `\n${list.length} ${list.length === 1 ? "versão" : "versões"} sem uso. ${PRUNE_WARN} Depois, rode com --yes.`, failed: 0 };
  }
  log(`aviso: ${PRUNE_WARN}`);
  let failed = 0;
  for (const c of list) {
    try {
      rmSync(c.path, { recursive: true });
      log(`removido ${c.market}/${c.plugin} ${c.version}`);
    } catch (e) {
      failed++;
      log(`falhou ${c.market}/${c.plugin} ${c.version}: ${e.code ?? e.message}`);
    }
  }
  return { summary: `\n${list.length - failed} removidas${failed ? `, ${failed} com falha` : ""}.`, failed };
}

/** Plugin oficial da Anthropic que revisa as edições de código (perfis de app). Id no settings. */
export const SECURITY_GUIDANCE = "security-guidance@claude-plugins-official";

/**
 * Linha do `harness doctor`: projeto de app (com package.json) sem o security-guidance. Só aviso;
 * `conventions.ignore: ["security-guidance"]` cala (opt-out deliberado).
 */
export function securityGuidanceCheck(settings, { hasPackage, ignore = [] }) {
  if (!hasPackage || [ignore].flat().includes("security-guidance")) return [];
  if (settings?.enabledPlugins?.[SECURITY_GUIDANCE]) return [{ name: "security-guidance ativo", pass: true, detail: SECURITY_GUIDANCE }];
  return [{
    name: "aviso: security-guidance desligado",
    pass: false,
    detail: `ative o plugin oficial que revisa as edições (docs/security.md do harness): "enabledPlugins": { "${SECURITY_GUIDANCE}": true } no .claude/settings.json; opt-out: conventions.ignore ["security-guidance"]`,
  }];
}

/**
 * Listas do bloco do AGENTS.md: `plugins` (do marketplace padrão `mk`, sem o sufixo) e `otherPlugins` (frase
 * por marketplace, ex.: " Do marketplace `claude-plugins-official`: `security-guidance`.").
 */
export function pluginLists(ids, mk) {
  const own = (p) => !p.includes("@") || p.endsWith(`@${mk}`);
  const others = Object.groupBy(ids.filter((p) => !own(p)), (p) => p.split("@")[1]);
  return {
    plugins: ids.filter(own).map((p) => p.replace(`@${mk}`, "")).join(", "),
    otherPlugins: Object.entries(others).map(([m, list]) => ` Do marketplace \`${m}\`: ${list.map((p) => `\`${p.split("@")[0]}\``).join(", ")}.`).join(""),
  };
}

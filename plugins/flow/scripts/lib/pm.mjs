// Detecção do gerenciador de pacotes e tradução dos comandos comuns entre npm, pnpm, yarn e bun.
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

export const LOCKFILES = [
  ["bun", "bun.lock"],
  ["bun", "bun.lockb"],
  ["pnpm", "pnpm-lock.yaml"],
  ["yarn", "yarn.lock"],
  ["npm", "package-lock.json"],
  ["npm", "npm-shrinkwrap.json"],
];

export function readPackageJson(dir) {
  const p = join(dir, "package.json");
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    throw new Error(`package.json inválido em ${dir}: ${e.message}`);
  }
}

// peerDependencies não são instaladas na raiz e bundleDependencies só valem junto com dependencies.
const DEP_FIELDS = ["dependencies", "devDependencies", "optionalDependencies"];
const hasInstallables = (pkg) => {
  const ws = pkg.workspaces;
  const workspaces = Array.isArray(ws) ? ws.length : (ws?.packages?.length ?? 0);
  return workspaces > 0 || DEP_FIELDS.some((f) => Object.keys(pkg[f] ?? {}).length);
};

/**
 * Detecta o gerenciador. Ordem: override da config → campo packageManager → lockfile.
 * Devolve { name, version, source, warnings }.
 */
export function detectPm(dir, override) {
  const warnings = [];
  const pkg = readPackageJson(dir);
  const locks = LOCKFILES.filter(([, f]) => existsSync(join(dir, f)));
  const lockNames = [...new Set(locks.map(([n]) => n))];
  if (lockNames.length > 1) {
    warnings.push(
      `mais de um lockfile (${locks.map(([, f]) => f).join(", ")}): remova o que não é usado; ` +
        `vale o campo packageManager do package.json, ou o primeiro na ordem bun > pnpm > yarn > npm`,
    );
  }
  let name, version, source;
  if (override) {
    [name, version] = String(override).split("@");
    source = ".harness/config.json";
  } else if (pkg?.packageManager) {
    [name, version] = pkg.packageManager.split("+")[0].split("@");
    source = "package.json#packageManager";
  } else if (locks.length) {
    name = locks[0][0];
    source = locks[0][1];
  } else if (pkg) {
    name = "npm";
    source = "padrão (sem lockfile)";
    // Sem nada para instalar (ex.: CLI só com a biblioteca padrão), não há lockfile a versionar.
    if (hasInstallables(pkg)) warnings.push("sem lockfile: rode o install para gerar um e versione-o");
  } else {
    return { name: null, version: null, source: "sem package.json", warnings };
  }
  if (!["npm", "pnpm", "yarn", "bun"].includes(name)) throw new Error(`gerenciador desconhecido: ${name}`);
  if (pkg?.packageManager && lockNames.length && !lockNames.includes(name)) {
    warnings.push(`packageManager diz ${name}, mas o lockfile é de ${lockNames.join("/")}`);
  }
  return { name, version: version ?? null, source, warnings };
}

const yarnBerry = (version) => version && Number(version.split(".")[0]) >= 2;

/** Comando (array) para instalar dependências; frozen = respeitar o lockfile, como na CI. */
export function installCmd(pm, { frozen = true } = {}) {
  switch (pm.name) {
    case "npm":
      return frozen ? ["npm", "ci"] : ["npm", "install"];
    case "pnpm":
      return frozen ? ["pnpm", "install", "--frozen-lockfile"] : ["pnpm", "install"];
    case "yarn":
      if (!frozen) return ["yarn", "install"];
      return yarnBerry(pm.version) ? ["yarn", "install", "--immutable"] : ["yarn", "install", "--frozen-lockfile"];
    case "bun":
      return frozen ? ["bun", "install", "--frozen-lockfile"] : ["bun", "install"];
  }
  throw new Error(`gerenciador sem suporte: ${pm.name}`);
}

/** Comando para rodar um script do package.json. `filter`: pacotes do workspace (nome; no npm e no pnpm, também caminho). */
export function runCmd(pm, script, args = [], { filter = [] } = {}) {
  const extra = args.length ? (pm.name === "npm" ? ["--", ...args] : args) : [];
  if (filter.length) {
    switch (pm.name) {
      case "npm":
        return ["npm", "run", script, ...filter.flatMap((f) => ["--workspace", f]), ...extra];
      case "pnpm":
        return ["pnpm", ...pnpmFilter(filter), "run", script, ...extra];
      case "yarn":
        return ["yarn", "workspace", oneFilter(pm, filter), "run", script, ...extra];
      case "bun":
        return ["bun", "--bun", "run", ...filter.flatMap((f) => ["--filter", f]), script, ...extra];
    }
  }
  switch (pm.name) {
    case "npm":
      return ["npm", "run", script, ...extra];
    case "pnpm":
      return ["pnpm", "run", script, ...extra];
    case "yarn":
      return ["yarn", "run", script, ...extra];
    case "bun":
      // --bun força o runtime do Bun mesmo quando o script chama um binário com shebang node.
      return ["bun", "--bun", "run", script, ...extra];
  }
  throw new Error(`gerenciador sem suporte: ${pm.name}`);
}

/** Comando para executar um binário das dependências (equivalente a npx). `filter`: como em runCmd. */
export function execCmd(pm, bin, args = [], { filter = [] } = {}) {
  if (filter.length) {
    switch (pm.name) {
      case "npm":
        return ["npm", "exec", "--no", ...filter.flatMap((f) => ["--workspace", f]), "--", bin, ...args];
      case "pnpm":
        return ["pnpm", ...pnpmFilter(filter), "exec", bin, ...args];
      case "yarn":
        return ["yarn", "workspace", oneFilter(pm, filter), yarnBerry(pm.version) ? "exec" : "run", bin, ...args];
      case "bun":
        throw new Error("o bunx não tem --filter: rode `pm exec` de dentro da pasta do pacote");
    }
  }
  switch (pm.name) {
    case "npm":
      return ["npx", "--no-install", bin, ...args];
    case "pnpm":
      return ["pnpm", "exec", bin, ...args];
    case "yarn":
      return yarnBerry(pm.version) ? ["yarn", "exec", bin, ...args] : ["yarn", "run", bin, ...args];
    case "bun":
      return ["bunx", "--bun", bin, ...args];
  }
  throw new Error(`gerenciador sem suporte: ${pm.name}`);
}

/**
 * Comando para baixar e rodar uma ferramenta sem instalar (npx --yes). O Yarn clássico (1.x) não tem `dlx`:
 * cai no `npx --yes`, que vem com o Node.
 */
export function dlxCmd(pm, bin, args = []) {
  switch (pm.name) {
    case "npm":
      return ["npx", "--yes", bin, ...args];
    case "pnpm":
      return ["pnpm", "dlx", bin, ...args];
    case "yarn":
      return yarnBerry(pm.version) ? ["yarn", "dlx", bin, ...args] : ["npx", "--yes", bin, ...args];
    case "bun":
      return ["bunx", bin, ...args];
  }
  throw new Error(`gerenciador sem suporte: ${pm.name}`);
}

/**
 * Comando para adicionar dependências ao package.json da pasta, com o lockfile do gerenciador do projeto.
 * `workspaceRoot`: a pasta é a raiz de um workspace. O pnpm recusa o add ali sem `-w` (ERR_PNPM_ADDING_TO_ROOT),
 * e o Yarn 1 sem `-W`; npm, bun e Yarn ≥ 2 aceitam sem flag.
 */
export function addCmd(pm, pkgs, { dev = false, exact = false, workspaceRoot = false, yarnClassic = !yarnBerry(pm.version) } = {}) {
  if (!pkgs.length) throw new Error("pm add: falta o pacote");
  switch (pm.name) {
    case "npm":
      return ["npm", "install", ...(dev ? ["--save-dev"] : []), ...(exact ? ["--save-exact"] : []), ...pkgs];
    case "pnpm":
      return ["pnpm", "add", ...(dev ? ["-D"] : []), ...(exact ? ["--save-exact"] : []), ...(workspaceRoot ? ["-w"] : []), ...pkgs];
    case "yarn":
      return ["yarn", "add", ...(dev ? ["-D"] : []), ...(exact ? ["-E"] : []), ...(workspaceRoot && yarnClassic ? ["-W"] : []), ...pkgs];
    case "bun":
      return ["bun", "add", ...(dev ? ["-d"] : []), ...(exact ? ["--exact"] : []), ...pkgs];
  }
  throw new Error(`gerenciador sem suporte: ${pm.name}`);
}

/** A pasta é a raiz de um workspace: pnpm-workspace.yaml ao lado, ou `workspaces` não vazio no package.json. */
export function isWorkspaceRoot(dir) {
  if (existsSync(join(dir, "pnpm-workspace.yaml"))) return true;
  const ws = readPackageJson(dir)?.workspaces;
  return Boolean((Array.isArray(ws) ? ws : ws?.packages)?.length);
}

/**
 * O yarn do projeto é o 1.x? Sem versão (yarn.lock sem `packageManager`), o `.yarnrc.yml` na raiz indica o berry,
 * que não conhece o `-W` do add na raiz do workspace.
 */
export function yarnClassicAt(pm, root) {
  if (pm.version) return !yarnBerry(pm.version);
  return !existsSync(join(root, ".yarnrc.yml"));
}

// Sem --fail-if-no-match, filtro com erro de digitação sai com exit 0 sem rodar nada.
const pnpmFilter = (filter) => [...filter.flatMap((f) => ["--filter", f]), "--fail-if-no-match"];

function oneFilter(pm, filter) {
  if (filter.length > 1) throw new Error(`o ${pm.name} roda um workspace por vez: passe um --filter só`);
  return filter[0];
}

/**
 * Pacote em que `run`, `exec` e `has` agem: o package.json mais próximo de `cwd`, subindo até `root`
 * (a pasta do projeto). Fora de `root`, vale `root`. Como o npm e o pnpm fazem de dentro de um workspace.
 */
export function packageDirFor(cwd, root) {
  const rel = relative(root, cwd);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return root;
  for (let d = cwd; ; d = dirname(d)) {
    if (d === root || existsSync(join(d, "package.json"))) return d;
  }
}

/**
 * Comando para auditoria de dependências (alta ou crítica). Padrão: só as de produção, que são as que vão
 * para a imagem; as de dev ficam com o Dependabot. `prod: false` audita tudo. O bun não tem filtro e audita tudo.
 * `json: true` pede o relatório em JSON (NDJSON no yarn), para o filtro de deps.auditIgnore (lib/audit.mjs): quem
 * decide a falha é o filtro, não o exit code.
 */
export function auditCmd(pm, { prod = true, json = false } = {}) {
  const j = json ? ["--json"] : [];
  switch (pm.name) {
    case "npm":
      return ["npm", "audit", "--audit-level=high", ...(prod ? ["--omit=dev"] : []), ...j];
    case "pnpm":
      return ["pnpm", "audit", "--audit-level", "high", ...(prod ? ["--prod"] : []), ...j];
    case "yarn":
      // berry: sem --all --recursive, só as dependências diretas do workspace atual.
      if (yarnBerry(pm.version)) return ["yarn", "npm", "audit", "--all", "--recursive", "--severity", "high", ...(prod ? ["--environment", "production"] : []), ...j];
      if (json) return ["yarn", "audit", ...(prod ? ["--groups", "dependencies"] : []), "--json"];
      // yarn 1: --level só filtra a tabela; a saída é a máscara de todas as severidades (8 alta, 16 crítica).
      return ["sh", "-c", `yarn audit --level high${prod ? " --groups dependencies" : ""} || [ $(( $? & 24 )) -eq 0 ]`];
    case "bun":
      return ["bun", "audit", "--audit-level=high", ...j];
  }
  throw new Error(`gerenciador sem suporte: ${pm.name}`);
}

/**
 * Metadados de um pacote no registro, sem instalar nem tocar o lockfile: npm view | pnpm view |
 * yarn npm info --fields (yarn ≥ 2) | yarn info (yarn 1, um campo só) | bun pm view.
 * O yarn 1 com mais de um campo cai para o npm view (viewFallback diz o motivo).
 */
export function viewCmd(pm, pkg, fields = [], { json = false } = {}) {
  const j = json ? ["--json"] : [];
  if (viewFallback(pm, fields)) return ["npm", "view", pkg, ...fields, ...j];
  switch (pm.name) {
    case "npm":
      return ["npm", "view", pkg, ...fields, ...j];
    case "pnpm":
      return ["pnpm", "view", pkg, ...fields, ...j];
    case "yarn":
      if (yarnBerry(pm.version)) return ["yarn", "npm", "info", pkg, ...(fields.length ? ["--fields", fields.join(",")] : []), ...j];
      return ["yarn", "info", pkg, ...fields, ...j];
    case "bun":
      return ["bun", "pm", "view", pkg, ...fields, ...j];
  }
  throw new Error(`gerenciador sem suporte: ${pm.name}`);
}

/** Motivo para o `pm view` usar o npm view em vez do gerenciador do projeto; null quando não precisa. */
export function viewFallback(pm, fields = []) {
  if (pm.name === "yarn" && !yarnBerry(pm.version) && fields.length > 1) return "o yarn 1 mostra um campo por vez no yarn info: usando npm view (só lê o registro)";
  return null;
}

export function hasScript(dir, script) {
  return Boolean(readPackageJson(dir)?.scripts?.[script]);
}

/**
 * Ajusta o comando para a máquina atual: pnpm/yarn sem binário no PATH rodam via corepack
 * (que respeita a versão do campo packageManager). Aplicar só na hora de executar.
 */
export function resolveCmd(cmd, hasBin = defaultHasBin) {
  const viaCorepack = (bin) => (bin === "pnpm" || bin === "yarn") && !hasBin(bin) && hasBin("corepack");
  // Linha de shell (audit do yarn 1): premissa de que ela começa pelo binário do gerenciador.
  if (isShell(cmd)) return viaCorepack(cmd[2].split(" ")[0]) ? ["sh", "-c", `corepack ${cmd[2]}`] : cmd;
  return viaCorepack(cmd[0]) ? ["corepack", ...cmd] : cmd;
}

const isShell = (cmd) => cmd[0] === "sh" && cmd[1] === "-c";

/** Linha para exibir ou pôr no `run:` do CI: `sh -c "<linha>"` vira a própria linha. */
export const cmdLine = (cmd) => (isShell(cmd) ? cmd[2] : cmd.join(" "));

function defaultHasBin(bin) {
  return (process.env.PATH ?? "").split(":").some((d) => d && existsSync(join(d, bin)));
}

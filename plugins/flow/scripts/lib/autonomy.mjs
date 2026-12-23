// Autonomia do hook guard: decide se um comando ou arquivo fica inteiro dentro do workspace (checkout
// principal + worktrees + temporários + autonomy.roots), para o guard aprovar sem prompt. Na dúvida, não.
// Importa do guard.mjs só funções (usadas em tempo de execução), então o ciclo de import é seguro.
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expandVars, gitSub, isSecretEnv } from "./guard.mjs";

export const isInside = (base, abs) => {
  if (!base || !abs) return false;
  const rel = relative(resolve(base), abs);
  return !rel.startsWith("..") && !isAbsolute(rel);
};

/** Caminho real (symlinks resolvidos) do maior prefixo que existe, mais o resto. */
function realish(abs) {
  let head = abs;
  const rest = [];
  while (head !== dirname(head) && !existsSync(head)) {
    rest.unshift(basename(head));
    head = dirname(head);
  }
  try {
    return join(realpathSync(head), ...rest);
  } catch {
    return abs;
  }
}

/** Raízes do workspace: o checkout principal e todos os worktrees do repo de `dir` (git worktree list). */
export function workspaceRoots(dir, list = gitWorktrees) {
  const roots = list(dir);
  return roots.length ? roots : dir ? [resolve(dir)] : [];
}

function gitWorktrees(dir) {
  if (!dir || !existsSync(dir)) return [];
  const r = spawnSync("git", ["worktree", "list", "--porcelain"], { cwd: dir, encoding: "utf8", timeout: 5000 });
  if (r.status !== 0) return [];
  return r.stdout.split("\n").filter((l) => l.startsWith("worktree ")).map((l) => resolve(l.slice(9)));
}

/**
 * Repos de `autonomy.roots` que valem: pastas relativas ao checkout principal (ou absolutas, ou com `~`)
 * que são a raiz de um checkout git com `.harness/config.json`. É a config de lá que dá as branches
 * protegidas e o OK de merge; pasta qualquer não abre autonomia.
 */
export function siblingRepos(main, list = []) {
  if (!main || !Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const r = resolve(main, raw.trim().replace(/^~(?=\/|$)/, homedir()));
    if (r === "/" || isInside(r, resolve(homedir()))) continue; // raiz ampla (o home ou um ancestral) não vale
    if (r === resolve(main) || !existsSync(join(r, ".git")) || !existsSync(join(r, ".harness/config.json"))) continue;
    if (!out.includes(r)) out.push(r);
  }
  return out;
}

/**
 * O repo roda o guard de infra nas sessões abertas nele? Sim com a seção `infra.guard` (sem `enabled: false`),
 * com a cópia do plugin no repo (modo sync)
 * ou com o plugin `infra` habilitado no `.claude/settings.json` ou no `settings.local.json`. Arquivo ilegível conta como sim (o lado seguro).
 */
export function hasInfraGuard(root) {
  try {
    const g = JSON.parse(readFileSync(join(root, ".harness/config.json"), "utf8")).infra?.guard;
    if (g !== undefined && g !== null) return g.enabled !== false;
    if (existsSync(join(root, ".harness/plugins/infra/scripts/hooks.mjs"))) return true;
    return ["settings.json", "settings.local.json"].some((f) => {
      const settings = join(root, ".claude", f);
      if (!existsSync(settings)) return false;
      const enabled = JSON.parse(readFileSync(settings, "utf8")).enabledPlugins ?? {};
      return Object.entries(enabled).some(([id, on]) => /^infra@/.test(id) && on !== false);
    });
  } catch {
    return true;
  }
}

/** owner/nome do remoto `origin` de um repo, em minúsculas (null sem remoto reconhecível). */
export function repoSlug(dir) {
  const r = spawnSync("git", ["remote", "get-url", "origin"], { cwd: dir, encoding: "utf8", timeout: 5000 });
  const m = r.status === 0 ? r.stdout.trim().match(/[:/]([\w.-]+\/[\w.-]+?)(\.git)?\/?$/) : null;
  return m ? m[1].toLowerCase() : null;
}

/**
 * O que `autonomy.roots` acrescenta à sessão: `workspace` = as raízes válidas e os worktrees delas, menos as
 * que têm guard de infra (o hook de infra lê a config do projeto da sessão, não a da raiz; aprovar sozinho
 * lá pularia o guard daquele repo); `repos` = owner/nome de cada raiz válida, para `forge issue … --repo`.
 */
export function autonomyRoots(main, list, { worktrees = workspaceRoots, infraGuard = hasInfraGuard, slug = repoSlug } = {}) {
  const siblings = siblingRepos(main, list);
  return {
    workspace: siblings.filter((r) => !infraGuard(r)).flatMap((r) => worktrees(r)),
    repos: () => siblings.map((r) => slug(r)).filter(Boolean),
  };
}

// Instalação do harness, quatro níveis acima de lib/: o cache do marketplace (<mkt>/<plugin>/<versão>/scripts)
// ou o clone (<repo>/plugins/<plugin>/scripts). O código dela já roda nos hooks. `node <script>` daqui é só
// execução; a pasta não vira raiz de escrita. Raiz que é `/`, o home ou um ancestral dele não vale.
const HARNESS_CODE = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
/** Script de um plugin do harness: `<plugin>/<versão>/scripts/x.mjs` (cache) ou `plugins/<plugin>/scripts/x.mjs` (clone). */
export function isHarnessScript(abs, root = HARNESS_CODE) {
  if (!root || root === "/" || isInside(root, resolve(homedir())) || !isInside(root, abs)) return false;
  return /^(plugins\/[\w-]+|[\w-]+\/\d+\.\d+\.\d+[\w.-]*)\/scripts\/[\w-]+\.mjs$/.test(relative(root, abs));
}
const UID = typeof process.getuid === "function" ? process.getuid() : "\\d+";
const SCRATCHPAD = new RegExp(`^claude-${UID}/[^/]+/[^/]+/scratchpad(/[^*?[]*)?$`);
const TEMP_ROOTS = () => [...new Set([tmpdir(), "/tmp", "/var/tmp"].map((t) => resolve(t)))];

/**
 * Teste "está dentro do workspace". Raiz que é `/`, o home ou um ancestral dele é descartada (um worktree
 * ou `autonomy.roots` mal posto não abre o disco). Nos temporários vale só o que fica numa subpasta.
 */
export function workspaceMatcher(roots) {
  const home = resolve(homedir());
  const ok = roots.filter(Boolean).map((r) => resolve(r)).filter((r) => r !== "/" && !isInside(r, home));
  const bases = [...new Set([...ok, ...ok.map(realish)])];
  const temps = TEMP_ROOTS();
  // Nos temporários, pastas de sistema e de outras sessões (sockets, estado do Claude) ficam de fora.
  const SYSTEM_TMP = /^(claude-|\.X11|\.ICE|\.XIM|\.font|\.Test|tmux-|ssh-|systemd-|snap|pulse-|gnome|\.s\.PGSQL|\.com\.google|com\.google)/;
  const tempOk = (abs) =>
    temps.some((t) => {
      if (!isInside(t, abs) || abs === t) return false;
      const rel = relative(t, abs);
      const first = rel.split("/")[0];
      // Scratchpad do Claude Code (claude-<uid>/<projeto>/<sessão>/scratchpad): descartável por definição.
      // O resto de claude-* (tasks com transcripts de subagentes, estado de outras sessões) continua fora.
      if (SCRATCHPAD.test(rel)) return true;
      return !SYSTEM_TMP.test(first) && !/[*?[]/.test(first);
    });
  const one = (abs) => bases.some((b) => isInside(b, abs)) || tempOk(abs);
  const test = (abs) => Boolean(abs) && one(abs) && one(realish(abs));
  test.roots = ok;
  return test;
}

// O próprio guard e as permissões das ferramentas (Claude Code, OpenCode e Codex). O diário e o estado do gates
// (.harness/journal, .harness/state) ficam de fora: o agente escreve neles o tempo todo.
export const GUARD_FILE = /(^|\/)(\.opencode(\/|$)|\.codex(\/|$)|opencode\.jsonc?$|\.harness\/(plugins(\/|$)|manifest\.json$|config\.json$)|\.claude\/settings[\w.-]*\.json$)/;
export const GUARD_PATH_IN_TEXT = /(^|[\s'"=/(])(\.opencode|\.codex|opencode\.jsonc?|\.harness(?!\/(journal|state)\b)|\.claude\/settings[\w.-]*\.json)(?=$|[\s'"/);&|])/;

// Arquivos que mudam permissões ou executam código depois (config do harness, settings, hooks de git, direnv).
// O conteúdo de `.claude/skills/` e `.claude/rules/` é instrução, não permissão: fica de fora, como arquivo
// comum do workspace. As pastas `skills/` e `rules/` em si continuam controle (apagar ou mover a pasta pede OK).
export const CONTROL_FILE = /(^|\/)(\.harness\/config\.json$|\.harness\/manifest\.json$|\.harness\/plugins(\/|$)|\.opencode(\/|$)|\.codex(\/|$)|opencode\.jsonc?$|\.claude(\/(?!(skills|rules)\/)|$)|\.git(\/|$)|\.husky(\/|$)|\.mcp\.json$|\.envrc$|\.npmrc$|\.yarnrc(\.yml)?$)/;
/** Arquivo de controle pelo caminho escrito ou pelo real: um symlink dentro de `.claude/skills/` não leva aos settings. */
export const isControl = (abs) => CONTROL_FILE.test(abs) || CONTROL_FILE.test(realish(abs));
// O SKILL.md pode conceder ferramentas e executar comandos ao carregar (frontmatter `allowed-tools` e `hooks`,
// e a injeção !`cmd`). Pelo Bash o guard não vê o conteúdo: o arquivo segue o prompt normal, e trazer arquivos
// de fora para skills/ (mv, cp, ln…) também. Pelo Edit/Write, o texto novo é conferido (skillGrants).
export const SKILL_FILE = /(^|\/)\.claude\/skills\/(.*\/)?SKILL\.md$/i;
const SKILL_TREE = /(^|\/)\.claude\/skills\//;
const BRINGS_FILES = new Set(["mv", "cp", "ln", "install", "rsync", "tar", "unzip", "git mv"]);
/** O texto novo de um SKILL.md concede ferramenta ou executa comando? */
export const skillGrants = (text) => /(^|\n)\s*(allowed-tools|hooks)\s*:|!`/.test(String(text ?? ""));
// Prefixos de ambiente que mudam o que o comando carrega ou executa.
export const RISKY_ENV = /(?:^|[\s;&|(])(LD_\w+|DYLD_\w+|PATH|NODE_OPTIONS|BASH_ENV|ENV|PYTHON\w*|PERL5\w*|RUBYOPT|GIT_\w+)=/;
const LOCAL_HOST = /^([a-z][\w+.-]*:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])([:/?#]|$)/i;
const DEVICES = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "/dev/stdin", "/dev/tty"]);

/**
 * Pedaços de um token que podem ser caminhos: o token inteiro e o que vem depois de `=`, `<`, `>`, `@`,
 * `:`, vírgula e espaço, e o valor colado a uma flag curta (`-o/etc/x`). `text` = argumento que é texto
 * (script do sed, padrão do grep, mensagem): só o que vem depois de um redirecionamento conta.
 */
function pathCandidates(tok, text) {
  const out = new Set(text ? [] : [tok]);
  for (const m of tok.matchAll(text ? /[<>]+&?/g : /[=<>@:,\s]+&?/g)) out.add(tok.slice(m.index + m[0].length));
  const flag = !text && tok.match(/^-[A-Za-z](.+)$/);
  if (flag) out.add(flag[1]);
  return [...out].filter(Boolean);
}

/** false se algum pedaço do token sai do workspace, é segredo, controle ou não dá para resolver. */
function tokenContained(tok, dir, vars, inWs, text = false, bin = "") {
  const x = expandVars(tok, vars).replace(/\$\{?PWD\}?|\$\(pwd\)/g, dir).replace(/\$\?/g, "0");
  if (/[$`]|\\$/.test(x)) return false; // variável sem valor, $(…), barra no fim (continuação de linha)
  if (!text) {
    if (/(^|[\s=:])~[^/\s]/.test(x)) return false; // ~usuario
    if (/\{[^}]*(,|\.\.)[^}]*\}/.test(x)) return false; // brace expansion: o shell expande antes
    if (/(^|\/)\.[^/]*[*?[]/.test(x) || /[*?[][^/]*$/.test(x) && /(^|\/)\.env/.test(x)) return false; // glob que casa dotfile (.e*, .*)
    if (/:\/\//.test(x)) return LOCAL_HOST.test(x.replace(/^[^=]*=/, "")); // URL: só local
  }
  for (let c of pathCandidates(x, text)) {
    c = c.replace(/^~(?=\/|$)/, homedir());
    const abs = resolve(dir, c);
    if (isSecretEnv(c) || isSecretEnv(abs) || CONTROL_FILE.test(c) || isControl(abs)) return false;
    if (!text && (SKILL_FILE.test(abs) || SKILL_FILE.test(realish(abs)) || (BRINGS_FILES.has(bin) && SKILL_TREE.test(realish(abs) + "/")))) return false;
    if (DEVICES.has(abs)) continue;
    if (isAbsolute(c) || /(^|\/)\.\.(\/|$)/.test(c) || existsSync(abs)) {
      if (!inWs(abs)) return false; // inclui symlink relativo que aponta para fora (inWs resolve o real)
    }
  }
  return true;
}

// Allowlist: só estes comandos são aprovados sozinhos, e só com tudo contido. O resto segue o prompt normal.
const FILE_TOOLS = new Set([
  "ls", "cat", "head", "tail", "wc", "sort", "uniq", "cut", "tr", "diff", "cmp", "file", "stat", "du", "tree",
  "grep", "egrep", "fgrep", "rg", "jq", "yq", "echo", "printf", "true", "false", "test", "[", "pwd", "mkdir",
  "rmdir", "touch", "cp", "mv", "rm", "ln", "chmod", "basename", "dirname", "realpath", "readlink", "date",
  "sleep", "which", "tee", "tar", "zip", "unzip", "gzip", "gunzip", "column", "nl", "comm", "paste", "fold",
  "sed", "awk", "find", "xxd", "sha256sum", "md5sum", "seq", "type", "command",
]);
const DEV_TOOLS = new Set([
  "forge", "pm", "gates", "wt", "harness", "workspace-check", "contract-check", "turbo", "tsc", "vitest", "jest", "eslint",
  "prettier", "biome", "prisma", "next", "nest", "playwright", "knip", "madge", "depcruise", "make",
]);
const PMS = new Set(["npm", "pnpm", "yarn", "bun"]);
const PM_BLOCKED = new Set(["publish", "unpublish", "dlx", "x", "login", "logout", "adduser", "token", "owner", "deprecate", "dist-tag", "access", "config", "set"]);
/** Verbo do `pm`, pulando --filter/-F e o pacote que vem depois deles (`pm -F web dlx x` → dlx). */
const pmVerb = (args) => args.find((x, i) => !x.startsWith("-") && !["--filter", "-F"].includes(args[i - 1]));
export const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);
const SCRIPT_RUNNERS = new Set(["node", "tsx", "ts-node", "python", "python3", "bash", "sh", "zsh"]);
const INLINE_CODE = /^(-e|-c|-p|-r|-E|--eval|--print|--import|--require|--loader|--experimental-loader|-m)$/;
const GIT_OK = new Set([
  "status", "diff", "log", "show", "add", "commit", "switch", "checkout", "branch", "fetch", "pull", "push",
  "merge", "rebase", "stash", "restore", "reset", "rm", "mv", "tag", "rev-parse", "ls-files", "worktree",
  "cherry-pick", "revert", "blame", "describe", "shortlog", "clean", "reflog", "show-ref", "for-each-ref",
  "merge-base", "rev-list", "cat-file", "ls-tree", "grep", "remote", "config", "init", "apply", "am", "format-patch", "range-diff",
]);
const GIT_RISKY_OPT = /^(--exec-path|--ext-diff|--open-files-in-pager|-O|--exec|-x|--upload-pack|--receive-pack|-u|--config-env)(=|$)/;
const DOCKER_OK = new Set(["compose", "ps", "logs", "exec", "images", "inspect", "build", "version", "info"]);
const COMPOSE_OK = new Set(["up", "down", "ps", "logs", "exec", "run", "build", "config", "restart", "stop", "start", "pull", "top", "port", "images", "ls"]);
const CURL_VALUE = /^(-[a-zA-Z]*[XHdowuAebcFTmOPU]|--(request|header|data(-raw|-binary|-urlencode)?|json|output|write-out|user|user-agent|referer|cookie(-jar)?|form|upload-file|max-time|connect-timeout|retry|output-document|directory-prefix|post-data|post-file|header))$/;
const CURL_BLOCKED = /^(-[a-zA-Z]*[xK]|--(proxy|socks\w*|config|connect-to|resolve|preproxy|doh-url|unix-socket|abstract-unix-socket))(=|$)/;

/** Argumentos que são texto, não caminho (script do sed/awk, padrão do grep, filtro do jq, mensagem de commit). */
function textArgs(t, bin) {
  const idx = new Set();
  const firstPositional = () => t.findIndex((x, i) => i > 0 && !x.startsWith("-"));
  if (["sed", "awk", "gawk", "grep", "egrep", "fgrep", "rg", "jq", "yq"].includes(bin)) {
    t.forEach((x, i) => { if (["-e", "--expression", "--regexp"].includes(t[i - 1])) idx.add(i); });
    if (!idx.size && firstPositional() > 0) idx.add(firstPositional());
    if (bin === "jq") t.forEach((x, i) => { if (["--arg", "--argjson"].includes(t[i - 2])) idx.add(i); });
  }
  if (["echo", "printf"].includes(bin)) t.forEach((_, i) => i > 0 && idx.add(i));
  if (bin === "git" || PMS.has(bin) || bin === "forge") t.forEach((x, i) => { if (["-m", "--message", "--title", "--body"].includes(t[i - 1])) idx.add(i); });
  if (bin === "find") t.forEach((x, i) => { if (["-name", "-iname", "-path", "-ipath", "-regex"].includes(t[i - 1])) idx.add(i); });
  return idx;
}

/** O comando do segmento está na allowlist, com subcomandos e opções seguros? */
function commandAllowed(t, bin, vars) {
  const args = t.slice(1);
  if (FILE_TOOLS.has(bin)) {
    if (bin === "sed") {
      const scripts = [...textArgs(t, bin)].map((i) => t[i]);
      // Só substituição, impressão e deleção; `e` e `w` executam ou escrevem fora.
      return scripts.every((sc) => sc.split(/;|\n/).every((c) => /^\s*([\d,$]*|\/[^/]*\/)\s*([pdq=]|s(.).*\3.*\3[gIip\d]*|y(.).*\4.*\4)?\s*$/.test(c) && !/s(.).*\1.*\1[gIip\d]*[ew]/.test(c)));
    }
    if (["awk", "gawk"].includes(bin)) return !args.some((x) => /system\s*\(|getline|[|>]|ENVIRON/.test(x));
    if (bin === "find") return !args.some((x) => /^-(exec|execdir|ok|okdir|fprint\w*|fls)$/.test(x));
    if (["grep", "egrep", "fgrep"].includes(bin)) return !args.some((x) => /^(-[a-zA-Z]*[rR]|--recursive|--dereference-recursive)$/.test(x)) || args.some((x) => /^--exclude=\.env/.test(x));
    if (bin === "rg") return !args.some((x) => /^(--hidden|-[a-zA-Z]*[u.]|--no-ignore\S*)$/.test(x));
    if (bin === "command") return args[0] === "-v" || args[0] === "-V"; // só consulta; `command x` executa x
    return true;
  }
  if (DEV_TOOLS.has(bin)) {
    if (bin === "make") return !args.some((x, i) => (x === "-f" || x === "--file") && args[i + 1] === "-");
    if (bin === "pm" && args[0] === "exec") return commandAllowed(args.slice(1), (args[1] ?? "").split("/").pop(), vars);
    // Baixa e roda código de fora das dependências: pergunta, como `npm dlx`/`npx --yes`.
    if (bin === "pm" && pmVerb(args) === "dlx") return false;
    return true;
  }
  if (PMS.has(bin)) {
    const sub = args.find((x) => !x.startsWith("-"));
    if (!sub || PM_BLOCKED.has(sub)) return Boolean(!sub && bin !== "bun");
    if (sub === "exec") {
      const rest = args.slice(args.indexOf("exec") + 1).filter((x) => x !== "--");
      return commandAllowed(rest, (rest[0] ?? "").split("/").pop(), vars);
    }
    return true;
  }
  if (SCRIPT_RUNNERS.has(bin)) {
    // Precisa de um arquivo de script: sem ele o código vem do stdin ou da linha (-e, -c), invisível aqui.
    if (args.some((x) => INLINE_CODE.test(x))) return false;
    const file = args.find((x) => !x.startsWith("-") && !/^\d?[<>]/.test(x)); // heredoc e <(…) não são arquivo
    return Boolean(file) && file !== "-" && !args.some((x) => /^\d?<</.test(x));
  }
  if (bin === "git") {
    const { sub, args: gargs } = gitSub(t);
    const opts = t.slice(1, t.indexOf(sub));
    if (opts.includes("-c") || opts.some((x) => GIT_RISKY_OPT.test(x)) || !GIT_OK.has(sub)) return false;
    if (gargs.some((x) => GIT_RISKY_OPT.test(x) && !(sub === "push" && x === "-u") && !(sub === "add" && x === "-u") && !(sub === "commit" && x === "-u"))) return false;
    if (sub === "config") return gargs.some((x) => /^--(get|list|get-all|get-regexp)$|^-l$/.test(x));
    if (sub === "remote") return gargs.length === 0 || ["-v", "show", "get-url"].includes(gargs[0]);
    if (sub === "worktree") return ["list", "add", "remove", "prune", "lock", "unlock"].includes(gargs[0]);
    if (sub === "push") return !gargs.some((x) => /:\/\/|^[^/-][^/:]*:/.test(x)); // só remotos nomeados
    return true;
  }
  if (bin === "docker") {
    const sub = args.find((x) => !x.startsWith("-"));
    if (!DOCKER_OK.has(sub)) return false;
    if (sub === "compose") {
      const csub = args.slice(args.indexOf("compose") + 1).find((x, i, a) => !x.startsWith("-") && !["-f", "--file", "-p", "--project-name", "--profile", "--env-file"].includes(a[i - 1]));
      return COMPOSE_OK.has(csub);
    }
    return !args.some((x) => /^(-v|--volume|--mount|--privileged|--pid|--network=host|--net=host)$/.test(x));
  }
  if (bin === "curl" || bin === "wget") {
    if (args.some((x) => CURL_BLOCKED.test(x))) return false;
    // Todo argumento posicional (o que não é valor de opção) é um endereço local.
    return args.every((x, i) => x.startsWith("-") || CURL_VALUE.test(args[i - 1] ?? "") || LOCAL_HOST.test(expandVars(x, vars)));
  }
  if (bin === "kill") return args.every((x) => /^-(TERM|INT|HUP|KILL|9|15|2|1)$|^-s$|^(TERM|INT|KILL)$/.test(x) || /^[1-9]\d{2,}$/.test(x)) && args.some((x) => /^[1-9]\d{2,}$/.test(x));
  return false;
}

/** O segmento fica inteiro dentro do workspace? (comando na allowlist, pasta efetiva e caminhos citados) */
export function segmentContained(t, dir, vars, inWs) {
  if (!dir || !inWs(dir) || isControl(dir + "/")) return false;
  const bin = t[0].split("/").pop();
  // Binário com caminho: o do sistema, ou um script dentro do workspace (vale como `bash script`).
  if (t[0].includes("/") && !/^\/(usr\/)?(local\/)?s?bin\/[^/]+$/.test(t[0])) {
    if (!tokenContained(t[0], dir, vars, inWs)) return false;
  } else if (!commandAllowed(t, bin, vars)) return false;
  const text = textArgs(t, bin);
  // Script do próprio harness (`node <plugin>/scripts/contract-check.mjs`): o arquivo não precisa estar no workspace.
  if (bin === "node" && t[1] && !t[1].startsWith("-")) {
    const i = 1; // sem flag antes do script (--require, --import e afins carregam outro código)
    const abs = i > 0 ? resolve(dir, expandVars(t[i], vars)) : null;
    if (abs && isHarnessScript(abs)) text.add(i);
  }
  // Depois de um operador de redirecionamento solto (`>`, `2>>`, `&>`, `<`), o token é sempre caminho.
  t.forEach((x, i) => { if (/^(\d|&)?[<>]{1,2}&?$/.test(t[i - 1] ?? "")) text.delete(i); });
  const mover = bin === "git" ? (gitSub(t).sub === "mv" ? "git mv" : "") : bin;
  return t.slice(1).every((tok, i) => tokenContained(tok, dir, vars, inWs, text.has(i + 1), mover));
}

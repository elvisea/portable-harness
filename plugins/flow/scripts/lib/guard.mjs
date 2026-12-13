// Regras do hook PreToolUse: bloqueia (deny) ou pede confirmação (ask) para comandos perigosos e, com a
// autonomia ligada, aprova (allow) o que fica inteiro dentro do workspace (repo + worktrees).
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { RISKY_ENV, SHELLS, SKILL_FILE, isControl, isInside, segmentContained, skillGrants, workspaceMatcher } from "./autonomy.mjs";
import { homedir, tmpdir } from "node:os";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { prNumberFromMerge } from "./approval.mjs";

export { autonomyRoots, workspaceMatcher, workspaceRoots } from "./autonomy.mjs";

/** Clientes de banco conhecidos: com um deles na linha, texto SQL em qualquer segmento (pipe, echo) executa. */
const SQL_CLIENT = /(^|[\s;&|(/"'])(psql|pgcli|mysql|mycli|mariadb|sqlite3|litecli|duckdb|sqlcmd|sqlplus|usql|pg_restore|clickhouse-client|cockroach)(\s|$|["'])|\bdb\s+execute\b/;
/** Comandos que só leem ou carregam o texto (busca, commit, corpo de PR, eco): SQL neles não executa sozinho. */
const SQL_TEXT_ONLY = new Set(["rg", "grep", "egrep", "fgrep", "ag", "ack", "git", "gh", "forge", "echo", "printf", "cat", "less", "head", "tail", "wc", "sed", "awk"]);

/** Divide uma linha de shell em comandos (&&, ||, ;, |, quebras) e cada um em tokens, respeitando aspas. */
export function splitCommands(line) {
  const cmds = [];
  let tokens = [];
  let cur = "";
  let quote = null;
  let started = false;
  const push = () => {
    if (started) tokens.push(cur);
    cur = "";
    started = false;
  };
  const end = () => {
    push();
    if (tokens.length) cmds.push(tokens);
    tokens = [];
  };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"' && i + 1 < line.length) cur += line[++i];
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      started = true;
    } else if (ch === "\\" && i + 1 < line.length) {
      cur += line[++i];
      started = true;
    } else if (/\s/.test(ch)) {
      if (ch === "\n") end();
      else push();
    } else if (ch === "&" && (line[i - 1] === ">" || line[i - 1] === "<" || line[i + 1] === ">")) {
      cur += ch; // redirecionamento (2>&1, &>arquivo), não separador
      started = true;
    } else if (ch === ";" || ch === "|" || ch === "&") {
      end();
      if ((ch === "&" || ch === "|") && line[i + 1] === ch) i++;
    } else if (ch === "(" || ch === ")") {
      end();
    } else {
      cur += ch;
      started = true;
    }
  }
  end();
  // Remove prefixos que não mudam o comando efetivo.
  return cmds.map((t) => {
    let i = 0;
    while (i < t.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[i]) || ["sudo", "env", "command", "exec", "time", "nohup"].includes(t[i]))) i++;
    return t.slice(i);
  }).filter((t) => t.length);
}

/** Remove o corpo dos heredocs (<<EOF … EOF): é texto passado ao comando, não comandos. */
export function stripHeredocs(line) {
  const lines = String(line).split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const delims = [...lines[i].matchAll(/<<(-?)\s*(['"]?)([A-Za-z_][\w-]*)\2/g)].map((m) => ({ tab: m[1] === "-", d: m[3] }));
    for (const { tab, d } of delims) {
      while (i + 1 < lines.length && (tab ? lines[i + 1].replace(/^\t+/, "") : lines[i + 1]) !== d) i++;
      if (i + 1 < lines.length) i++; // a linha do delimitador
    }
  }
  return out.join("\n");
}

/** Variáveis atribuídas na própria linha (W=/tmp/x; …) para resolver "$W" nos alvos. */
export function lineVars(line) {
  const vars = {};
  for (const m of line.matchAll(/(?:^|[;&|\s(])([A-Za-z_][A-Za-z0-9_]*)=("[^"]*"|'[^']*'|[^\s;&|)]+)/g)) {
    vars[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return vars;
}

export function expandVars(raw, vars) {
  return raw.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (all, k) => (k in vars ? vars[k] : all));
}

const isTempPath = (p) =>
  /\$\(mktemp\b|`mktemp\b/.test(p) || [tmpdir(), "/tmp", "/var/tmp"].some((t) => p === t || p.startsWith(t.replace(/\/$/, "") + "/"));

/**
 * Remover worktree com --force só é arriscado se houver trabalho não commitado ou outra sessão usando.
 * Devolve null (seguro) ou o motivo para pedir confirmação. `probe` permite testar sem git real.
 */
export function worktreeRemoveRisk(target, cwd, probe = gitProbe) {
  if (!target) return "remove worktree sem caminho explícito";
  if (isTempPath(target)) return null; // verificação descartável (release-check, sync de release)
  if (/[$`]/.test(target)) return `remove worktree com caminho dinâmico (${target}): confira a expansão`;
  const abs = resolve(cwd ?? process.cwd(), target);
  const p = probe(abs);
  if (!p.exists) return null; // nada para perder; o git vai só limpar o registro
  if (p.locked) return `worktree ${abs} está travado (provavelmente em uso por outra sessão)`;
  if (p.dirty) return `worktree ${abs} tem mudanças não commitadas: --force descarta`;
  return null;
}

function gitProbe(abs) {
  if (!existsSync(abs)) return { exists: false };
  const st = spawnSync("git", ["status", "--porcelain"], { cwd: abs, encoding: "utf8", timeout: 5000 });
  const gd = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-dir"], { cwd: abs, encoding: "utf8", timeout: 5000 });
  const locked = gd.status === 0 && existsSync(resolve(gd.stdout.trim(), "locked"));
  return { exists: true, dirty: st.status !== 0 || st.stdout.trim().length > 0, locked };
}

const ENV_FILE = /(^|\/)\.env(\.[\w.-]+)?$/;
const ENV_SAFE = /\.(example|sample|template|dist|defaults)$/;
export const isSecretEnv = (p) => ENV_FILE.test(p) && !ENV_SAFE.test(p);

/**
 * Repo git que contém `dir`: { top, managed, branch, protectedBranches, mergeApproval }, ou null fora de repo.
 * `managed` = tem .harness/config.json; só aí valem as regras de fluxo (branch protegida, OK de merge).
 */
export function repoAt(dir) {
  if (!dir || !existsSync(dir)) return null;
  const git = (...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8", timeout: 5000 });
  const top = git("rev-parse", "--show-toplevel");
  if (top.status !== 0) return null;
  const root = top.stdout.trim();
  const head = git("rev-parse", "--abbrev-ref", "HEAD").stdout.trim();
  const cfgPath = resolve(root, ".harness/config.json");
  let cfg = null;
  if (existsSync(cfgPath)) {
    try {
      cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
    } catch {
      cfg = {};
    }
  }
  const b = cfg?.branches ?? {};
  return {
    top: root,
    managed: Boolean(cfg),
    branch: head && head !== "HEAD" ? head : null,
    protectedBranches: [b.integration === undefined ? "develop" : b.integration, b.production, "main", "master"].filter(Boolean),
    mergeApproval: cfg?.merge?.approval ?? "all",
    epicPrefix: b.epicPrefix || "epic/",
  };
}

/**
 * Base pedida a um `forge pr merge` (`--base B` ou `--base=B`), lida dos tokens como o parseArgs do forge:
 * só token inteiro, antes de `--`, numa única ocorrência e com valor que não é flag. Senão, null.
 */
export function forgeMergeBase(t, vars = {}) {
  return forgeFlag(t, "base", vars);
}

/** Valor de `--<name>` num comando do forge, com as mesmas regras do forgeMergeBase (null = ausente ou incerto). */
export function forgeFlag(t, name, vars = {}) {
  const end = t.indexOf("--") === -1 ? t.length : t.indexOf("--");
  const found = [];
  for (let i = 1; i < end; i++) {
    if (t[i] === `--${name}`) found.push(t[i + 1]);
    else if (t[i].startsWith(`--${name}=`)) found.push(t[i].slice(name.length + 3));
  }
  if (found.length !== 1 || !found[0] || found[0].startsWith("-")) return null;
  const v = expandVars(found[0], vars);
  return /[$`]/.test(v) ? null : v;
}

/**
 * `npm audit fix --force` e `bun audit fix --latest`: instalam fora do range declarado (major, ou versão mais
 * antiga sem o aviso) sem revisão. Direto ou por executor (`npx -y npm@11 audit fix --force`). O `--dry-run`
 * só mostra o plano. Devolve o motivo do bloqueio ou null.
 */
export function auditFixRisk(t) {
  const i = t.findIndex((x, k) => x === "audit" && t[k + 1] === "fix");
  if (i < 1 || !["npm", "bun", "npx", "bunx", "pnpx", "pnpm", "yarn", "pm"].includes(t[0].split("/").pop())) return null;
  const pmTok = t[i - 1].split("/").pop().replace(/@.*$/, "");
  const args = t.slice(i + 2);
  if (args.includes("--dry-run")) return null;
  const order = "siga a ordem de correção do qa:deps-update (audit fix sem force → bump da direta → overrides com GHSA e issue → major vira migração)";
  if (pmTok === "npm" && args.some((x) => x === "--force" || x === "-f" || x === "--force=true")) {
    return `npm audit fix --force instala fora dos ranges (major às cegas, às vezes downgrade): ${order}`;
  }
  if (pmTok === "bun" && args.some((x) => x === "--latest" || x === "--latest=true")) {
    return `bun audit fix --latest reescreve os ranges do package.json e aceita major sem revisão: ${order}`;
  }
  return null;
}

/** Pasta depois de um `cd` (null = não dá para saber: alvo dinâmico). */
function cdTarget(t, dir, vars) {
  const raw = t[1] === undefined || t[1] === "~" ? homedir() : expandVars(t[1], vars).replace(/^~(?=\/)/, homedir()).replace(/^\$HOME(?=\/|$)/, homedir());
  if (raw === "-" || /[$`]/.test(raw)) return null;
  if (isAbsolute(raw)) return resolve(raw);
  return dir ? resolve(dir, raw) : null;
}

export function gitSub(t) {
  // git [-C dir] [-c k=v] <sub> ...
  let i = 1;
  while (i < t.length && t[i].startsWith("-")) i += ["-C", "-c", "--git-dir", "--work-tree"].includes(t[i]) ? 2 : 1;
  return { sub: t[i], args: t.slice(i + 1) };
}

/**
 * Avalia uma chamada de ferramenta. ctx: { root, branch, protectedBranches[], allowEnvRead, autonomy, workspace[], mode }.
 * Devolve null (segue o fluxo normal de permissões) ou { decision: "deny" | "ask" | "allow", reason }.
 * `allow` só sai com ctx.autonomy e com tudo dentro das raízes de ctx.workspace (ou temporários), ou no modo sandbox.
 */
export function evaluate(toolName, input, ctx) {
  const v = evaluateCore(toolName, input, ctx);
  return ctx.mode === "sandbox" ? sandboxVerdict(v, toolName, input, ctx) : v;
}

/**
 * Modo sandbox (HARNESS_AUTONOMY=sandbox no ambiente da máquina): ela é descartável (VM, notebook ou servidor
 * isolado), então o que protege só ela deixa de perguntar. Ficam os deny, os ask que agem fora da máquina ou
 * expõem segredo (`remote`: push forçado, merge sem OK, token, busca em .env) e a edição das próprias regras.
 * Fail-closed para o GitHub: linha que o guard não reconheceu e que pode alcançar o GitHub (gh, git, forge,
 * URL do GitHub, eval, xargs, interpretador com -c/-e, substituição de comando, variável no lugar do comando)
 * não é aprovada sozinha; sem rulesets no servidor (conta Free), o guard é a única barreira do merge.
 */
const POLICY_FILE = /\.harness\/config\.json|\.claude\/settings[\w.-]*\.json|\.claude\/hooks\b/;
const REACHES_GITHUB = /(^|[\s;&|(])(gh|hub|forge|git|eval|exec|xargs|env)(\s|$)|github\.com|\$\(|`|(^|[\s;&|(])(python3?|node|deno|bun|perl|ruby|php|bash|sh|zsh)\s+-[a-zA-Z]*[ce]\b|(^|[;&|]\s*)\$\{?\w/;

/** Edit/Write num SKILL.md cujo texto novo concede ferramenta ou executa comando (o resto do SKILL.md é instrução). */
function skillWriteGrants(toolName, input, abs) {
  if (toolName === "Read" || !SKILL_FILE.test(abs)) return false;
  const texts = [input.content, input.new_string, input.new_source, ...(Array.isArray(input.edits) ? input.edits.map((e) => e?.new_string) : [])];
  return texts.some((x) => skillGrants(x));
}

export function sandboxVerdict(v, toolName, input, ctx) {
  if (v?.decision === "deny" || v?.decision === "allow" || (v?.decision === "ask" && v.remote)) return v;
  if (toolName === "Bash" && !v && REACHES_GITHUB.test(stripHeredocs(input.command ?? ""))) {
    return { decision: "ask", remote: true, reason: "modo sandbox: o comando pode alcançar o GitHub e o guard não o reconhece como seguro" };
  }
  const p = toolName === "Read" ? null : input.file_path ?? input.notebook_path;
  if (p && isControl(resolve(ctx.cwd ?? ctx.root ?? "/", p))) return { decision: "ask", reason: `alterar ${p} muda as regras do harness ou as permissões` };
  if (p && skillWriteGrants(toolName, input, resolve(ctx.cwd ?? ctx.root ?? "/", p))) return { decision: "ask", reason: `${p} passaria a conceder ferramentas ou executar comandos (allowed-tools, hooks ou !\`cmd\`)` };
  if (toolName === "Bash" && POLICY_FILE.test(input.command ?? "")) return { decision: "ask", reason: "o comando cita a config do harness ou as permissões do Claude Code" };
  return { decision: "allow", reason: v?.decision === "ask" ? `modo sandbox (seria: ${v.reason})` : "modo sandbox" };
}

function evaluateCore(toolName, input, ctx) {
  const root = ctx.root ? resolve(ctx.root) : null;
  const ws = ctx.autonomy ? workspaceMatcher(ctx.workspace?.length ? ctx.workspace : [root]) : null;
  const inWs = (abs) => Boolean(ws) && ws(abs);
  const ALLOW = { decision: "allow", reason: "dentro do workspace (autonomy)" };
  // Repo alvo de um comando. Sem ctx.repoAt (testes antigos) ou com pasta desconhecida, vale o contexto da sessão.
  const sessionRepo = { managed: true, branch: ctx.branch ?? null, protectedBranches: ctx.protectedBranches ?? ["main", "master", "develop"], mergeApproval: ctx.mergeApproval ?? "all", epicPrefix: ctx.epicPrefix ?? "epic/" };
  const repoFor = (dir) => {
    if (!ctx.repoAt || !dir) return sessionRepo;
    const r = ctx.repoAt(dir);
    return r ?? { managed: false, branch: null, protectedBranches: [], mergeApproval: "all" };
  };
  // Destrutivo em qualquer repo, gerenciado ou não.
  const ALWAYS_PROTECTED = new Set(["main", "master"]);

  if (["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"].includes(toolName)) {
    const p = input.file_path ?? input.notebook_path ?? "";
    if (isSecretEnv(p)) {
      if (toolName === "Read" && !ctx.allowEnvRead) return { decision: "deny", reason: `ler ${p} traria segredos para o contexto; use o .env.example ou peça ao usuário o valor específico` };
      if (toolName !== "Read") return { decision: "ask", reason: `alterar ${p} (arquivo de segredos)` };
    }
    if (!p || isControl(resolve(ctx.cwd ?? root ?? "/", p))) return null;
    if (skillWriteGrants(toolName, input, resolve(ctx.cwd ?? root ?? "/", p))) return null;
    return inWs(resolve(ctx.cwd ?? root ?? "/", p)) ? ALLOW : null;
  }
  if (toolName === "Glob" || toolName === "Grep") {
    const p = input.path ?? "";
    if (isSecretEnv(p)) return null;
    if (toolName === "Grep" && /\.env|^\.\*|^\*$/.test(String(input.glob ?? "") + String(input.include ?? ""))) return null;
    if (toolName === "Glob" && /\{[^}]*[/.][^}]*\}|\.env/.test(String(input.pattern ?? ""))) return null;
    // O padrão do Glob pode sair da pasta (/etc/**, ../../**): vale o prefixo fixo dele.
    const pat = String(input.pattern ?? "");
    const fixed = toolName === "Glob" ? pat.split(/[*?[{]/)[0] : "";
    const base = resolve(ctx.cwd ?? root ?? "/", p || ".");
    if (fixed && (isAbsolute(fixed) || /(^|\/)\.\.(\/|$)/.test(fixed)) && !inWs(resolve(base, fixed))) return null;
    return inWs(base) ? ALLOW : null;
  }
  if (toolName !== "Bash") return null;

  const line = stripHeredocs(input.command ?? "");
  if (/--dangerously-skip-permissions/.test(line)) return { decision: "deny", reason: "--dangerously-skip-permissions desliga todas as proteções" };

  if (/\bgh\s+auth\s+token\b/.test(line) || /tea\/config\.ya?ml/.test(line)) {
    return { decision: "ask", remote: true, reason: "o comando extrai um token (gh auth token / config do tea) para a linha de comando; o forge e o git já autenticam sozinhos" };
  }
  const vars = lineVars(line);
  let dir = ctx.cwd ?? root; // pasta efetiva, acompanhando os `cd` da linha
  const segments = splitCommands(line);
  // `kill $(pgrep …)` e `pgrep … | xargs kill`: o PID vem de uma busca por nome, em outro segmento.
  const bins = new Set(segments.map((t) => t[0].split("/").pop()));
  const lookupByName = bins.has("pgrep") || bins.has("pidof");
  // Prefixos que o splitCommands remove (sudo) e construções que o parser não acompanha (crase, eval).
  // Prefixos que o splitCommands remove (sudo, mesmo entre aspas), ambiente que muda o que é carregado,
  // e construções que o parser não acompanha (crase, here-string).
  let contained =
    Boolean(ws) &&
    !/(^|[\s;&|(])["']?(sudo|su|doas|pkexec|runuser)["']?(\s|$)/.test(line) &&
    !RISKY_ENV.test(line) &&
    !/`|<<</.test(line);
  for (const t of segments) {
    const bin = t[0].split("/").pop();

    if (bin === "cd" || bin === "pushd") {
      dir = cdTarget(t, dir, vars);
      if (!dir || !inWs(dir) || isControl(dir + "/")) contained = false;
      continue;
    }

    // sh [opções] -c "…" [args]: o texto é outra linha de comando; vale a avaliação dela, com as variáveis
    // desta linha. Os argumentos posicionais ($1…) não são vistos lá dentro, então precisam estar contidos.
    const cAt = SHELLS.has(bin) ? t.findIndex((x, i) => i > 0 && /^-[a-z]*c[a-z]*$/.test(x)) : -1;
    if (cAt > 0 && t[cAt + 1] !== undefined) {
      const prefix = Object.entries(vars).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join("; ");
      const inner = evaluate("Bash", { command: (prefix ? `${prefix}; ` : "") + t[cAt + 1] }, { ...ctx, cwd: dir ?? ctx.cwd });
      if (inner && inner.decision !== "allow") return inner;
      if (!inner || !segmentContained(["true", ...t.slice(cAt + 2)], dir, vars, inWs)) contained = false;
      continue;
    }
    if (contained) contained = segmentContained(t, dir, vars, inWs);

    if (bin === "git") {
      const { sub, args } = gitSub(t);
      const cIdx = t.indexOf("-C");
      const gitDir = cIdx > 0 && cIdx < t.indexOf(sub) ? cdTarget(["cd", t[cIdx + 1]], dir, vars) : dir;
      const repo = repoFor(gitDir);
      const prot = new Set(repo.managed ? repo.protectedBranches : []);
      const destructive = new Set([...prot, ...ALWAYS_PROTECTED]);
      if (["commit", "push", "merge", "rebase"].includes(sub) && args.includes("--no-verify")) {
        return { decision: "deny", reason: `git ${sub} --no-verify pula os hooks de qualidade; corrija o que o hook acusou` };
      }
      if (sub === "push") {
        const positional = args.filter((x) => !x.startsWith("-"));
        const refspecs = positional.slice(1);
        const force = args.some((x) => /^(--force|--force-with-lease(=.*)?|-f|--mirror)$/.test(x) || /^-[a-zA-Z]*f/.test(x)) || refspecs.some((r) => r.startsWith("+"));
        const targets = refspecs.length ? refspecs.map((r) => r.replace(/^\+/, "").split(":").pop().replace("refs/heads/", "")) : [repo.branch];
        const hitsProtected = targets.some((b) => prot.has(b));
        const hitsDestructive = targets.some((b) => destructive.has(b));
        const deleting = args.includes("--delete") || args.includes("-d") || refspecs.some((r) => r.startsWith(":"));
        if (args.includes("--tags") && !refspecs.length) continue;
        if (force && hitsDestructive) return { decision: "deny", reason: `push forçado em branch protegida (${targets.join(", ")})` };
        if (deleting && hitsDestructive) return { decision: "deny", reason: `apagar branch protegida (${targets.join(", ")})` };
        if (hitsProtected) return { decision: "deny", reason: `push direto em ${targets.join(", ")}: mudanças entram por PR (/flow:pr)` };
        if (force) return { decision: "ask", remote: true, reason: "push forçado reescreve o histórico remoto da branch" };
      }
      if (sub === "commit" && repo.branch && prot.has(repo.branch) && !args.includes("--dry-run")) {
        return { decision: "deny", reason: `commit direto em ${repo.branch}: crie a branch de trabalho antes (/flow:start)` };
      }
      // Perda só local: dentro do workspace, com a autonomia ligada, não pergunta. Descartar mudanças não
      // commitadas (reset/checkout/restore/clean com a árvore suja) e stash continuam perguntando.
      const keepsDirty = ["reset", "checkout", "restore", "clean"].includes(sub);
      const local = (reason) => {
        if (!inWs(gitDir) || sub === "stash") return { decision: "ask", reason };
        if (keepsDirty && (ctx.probe ?? gitProbe)(gitDir).dirty) return { decision: "ask", reason: `${reason} (há mudanças não commitadas)` };
        return null;
      };
      const localLoss =
        (sub === "reset" && args.includes("--hard") && "git reset --hard descarta mudanças locais") ||
        (sub === "clean" && args.some((x) => /^-[a-zA-Z]*f/.test(x)) && "git clean -f apaga arquivos não versionados") ||
        (sub === "checkout" && (args.includes("--") && args.includes(".") || args.includes("-f")) && "descarta mudanças locais") ||
        (sub === "restore" && !args.includes("--staged") && "git restore descarta mudanças locais") ||
        (sub === "branch" && args.some((x) => x === "-D" || (x === "--delete" && args.includes("--force"))) && "git branch -D apaga branch não mesclada") ||
        (sub === "stash" && ["drop", "clear"].includes(args[0]) && `git stash ${args[0]} perde trabalho guardado`);
      if (localLoss) {
        const v = local(localLoss);
        if (v) return v;
        continue;
      }
      if (sub === "worktree" && args[0] === "remove" && (args.includes("--force") || args.includes("-f"))) {
        const target = args.slice(1).find((x) => !x.startsWith("-"));
        const risk = worktreeRemoveRisk(target ? expandVars(target, vars) : null, gitDir ?? root, ctx.probe);
        if (risk) return { decision: "ask", reason: risk };
        continue;
      }
      continue;
    }

    if (bin === "rm" && t.slice(1).some((x) => /^-[a-zA-Z]*[rR]/.test(x) || x === "--recursive")) {
      const targets = t.slice(1).filter((x) => !x.startsWith("-"));
      for (const original of targets) {
        const raw = expandVars(original, vars).replace(/\$\{?PWD\}?|\$\(pwd\)/g, (m) => dir ?? m);
        const p = raw.replace(/^~(?=\/|$)/, homedir()).replace(/^\$HOME(?=\/|$)/, homedir());
        if (/^[/~]$|^\$HOME$|^\.\.?\/?$|^\*$|^\/\*$/.test(raw) || p === homedir()) {
          return { decision: "deny", reason: `rm -r em alvo amplo demais: ${raw}` };
        }
        if (/[$`]/.test(raw)) return { decision: "ask", reason: `rm -r com alvo dinâmico (${raw}): confira a expansão` };
        const abs = isAbsolute(p) ? resolve(p) : dir ? resolve(dir, p) : null;
        // `src/..`, `./*`: a raiz do repo (ou de um worktree) inteira.
        if (abs && ws && ws.roots.some((r) => isInside(abs, r))) return { decision: "deny", reason: `rm -r apagaria a raiz do workspace: ${raw}` };
        if (abs && ws && ws.roots.includes(dirname(abs)) && /[*?[]/.test(basename(abs))) return { decision: "ask", reason: `rm -r com glob na raiz do workspace: ${raw}` };
        const ok = ws ? inWs(abs) : [root, tmpdir(), "/tmp"].some((b) => isInside(b, abs));
        if (abs && !ok) {
          return { decision: "ask", reason: `rm -r fora do projeto: ${abs}` };
        }
      }
      continue;
    }

    if (["cat", "less", "more", "head", "tail", "bat", "batcat", "nl", "strings", "xxd", "od", "base64"].includes(bin) && !ctx.allowEnvRead) {
      const f = t.slice(1).find((x) => isSecretEnv(x));
      if (f) return { decision: "deny", reason: `ler ${f} traria segredos para o contexto; use o .env.example ou leia só a chave necessária com o usuário` };
    }
    if (["grep", "rg", "awk", "sed"].includes(bin) && !ctx.allowEnvRead) {
      const f = t.slice(1).find((x) => isSecretEnv(x));
      if (f) return { decision: "ask", remote: true, reason: `busca dentro de ${f} pode expor segredos` };
    }
    if (bin === "cp" || bin === "mv") continue;

    const joined = t.join(" ");

    // Correção automática do audit fora dos ranges: troca major às cegas e pode até rebaixar o pacote.
    const auditFix = auditFixRisk(t);
    if (auditFix) return { decision: "deny", reason: auditFix };
    if (/\bprisma\b.*\bmigrate\s+reset\b/.test(joined)) return { decision: "ask", reason: "prisma migrate reset apaga todos os dados do banco" };
    if (/\bdb\s+push\b.*--(force-reset|accept-data-loss)/.test(joined)) return { decision: "ask", reason: "prisma db push com perda de dados" };
    // SQL destrutivo pede confirmação em qualquer comando (fail-closed), salvo nos que só leem ou carregam o texto
    // (`rg 'truncate table' docs`, mensagem de commit, corpo de PR) quando nenhum cliente de banco está na linha (#264).
    if (/\b(drop\s+(database|schema|table)|truncate\s+table)\b/i.test(joined) && !(SQL_TEXT_ONLY.has(bin) && !SQL_CLIENT.test(line))) {
      return { decision: "ask", reason: "comando SQL destrutivo" };
    }
    // Merge de PR: com merge.approval = "all" (padrão), sempre passa pela confirmação do usuário.
    // As regras de `tea` e da API REST (/pulls/N/merge) ficam como rede de segurança: o harness só usa
    // GitHub, mas bloquear um merge por fora do `forge` não custa nada.
    // forge direto, pelo script (node …/forge.mjs) ou por um executor de pacotes (pm exec, npx, bunx…).
    const isForge =
      ["forge", "forge.mjs"].includes(bin) ||
      /forge\.mjs$/.test(t[1] ?? "") ||
      (["pm", "npm", "pnpm", "yarn", "bun", "npx", "bunx", "pnpx"].includes(bin) && t.slice(1, 4).some((x) => x === "forge" || /\/forge(\.mjs)?$/.test(x)));
    const isForgeMerge = isForge && /\bpr\s+merge\b/.test(joined);
    const isMerge =
      isForgeMerge ||
      (bin === "gh" && /\bpr\s+merge\b/.test(joined)) ||
      (bin === "tea" && /\b(pulls?|pr)\s+merge\b/.test(joined)) ||
      (bin === "curl" && /\/pulls\/\d+\/merge\b/.test(joined) && /-X\s*POST|--request\s+POST/.test(joined));
    // API do GitHub por fora do forge: merge (REST ou GraphQL) e escrita de refs mudam o repositório remoto.
    const apiWrite =
      (["curl", "wget"].includes(bin) || (bin === "gh" && t[1] === "api")) &&
      (/\/pulls\/\d+\/merge\b|\/merges\b|mergePullRequest|updateRefs?\b|deleteRef\b|createCommitOnBranch/.test(joined) ||
        (/\/git\/refs\b|\/contents\//.test(joined) && /(-X|--method|--request)[\s=]*(PATCH|PUT|POST|DELETE)|\s-[fF]\s|--(raw-)?field|--input/.test(joined)));
    if (apiWrite && !isMerge) return { decision: "ask", remote: true, reason: "escrita na API do GitHub (merge ou ref) por fora do forge" };
    if (isMerge && /--admin\b/.test(joined)) return { decision: "deny", reason: "merge com --admin pula a proteção de branch" };
    const mergeRepo = repoFor(dir);
    if (isMerge && mergeRepo.managed && mergeRepo.mergeApproval === "all") {
      const n = prNumberFromMerge(joined);
      if (n && ctx.approvedInChat?.(n)) continue; // OK dado pelo usuário no chat para este PR
      // Sub-PR para a epic branch: o `forge pr merge --base` confere a base e falha se não for ela. O PR
      // final epic → integração continua pedindo OK.
      const base = isForgeMerge && forgeMergeBase(t, vars);
      if (base && base.startsWith(mergeRepo.epicPrefix) && /^[\w./-]+$/.test(base) && !base.includes("..")) continue;
      return { decision: "ask", remote: true, reason: `merge do PR${n ? ` #${n}` : ""} sem OK seu no chat (merge.approval = all): confirme aqui ou responda no chat` };
    }
    // Issue, comentário ou vínculo de sub-issue em outro repo (achado para o harness): age fora do projeto, sempre com confirmação.
    // --repo dinâmico ($(forge harness-repo)) ou repo fora da sessão e de autonomy.roots também pedem.
    if (isForge && /\bissue\s+(create|comment|edit|link)\b/.test(joined) && t.some((x) => x === "--repo" || x.startsWith("--repo="))) {
      const target = forgeFlag(t, "repo", vars);
      // Repo da sessão ou de uma raiz de autonomy.roots: segue. Fora deles, pede.
      const known = target ? [ctx.repo, ...(ctx.trustedRepos?.() ?? [])].filter(Boolean).map((x) => String(x).toLowerCase()) : [];
      if (!target || !known.includes(target.toLowerCase())) {
        return { decision: "ask", remote: true, reason: `issue em outro repo (${target ?? "repo dinâmico"}): confirme que o achado deve ir para lá` };
      }
    }
    if (bin === "dropdb") return { decision: "ask", reason: "dropdb apaga um banco" };
    // Por nome, o padrão (`turbo run dev`, `next dev`, `node`) casa o dev de todos os worktrees.
    const killByName = bin === "pkill" || bin === "killall" || (lookupByName && (bin === "kill" || (bin === "xargs" && t.slice(1).some((x) => /^(kill|pkill)$/.test(x)))));
    if (killByName) {
      return { decision: "ask", reason: `matar processo por nome ou em lote (${bin}) derruba o dev de outros worktrees e sessões: use \`wt stop\` ou o PID que você subiu` };
    }
    if (bin === "docker" && /\b(volume\s+(rm|prune)|system\s+prune|compose\b.*\bdown\b.*(-v\b|--volumes))/.test(joined)) {
      return { decision: "ask", reason: "remove volumes do Docker (dados persistidos)" };
    }
    // O `wt rm` apaga os volumes do worktree que ele mesmo criou; os órfãos do `wt clean` não têm estado que os confirme.
    // Mesmas formas do forge: direto, pelo script (node …/wt.mjs) ou por um executor de pacotes; flag com ou sem `=valor`.
    const isWt =
      ["wt", "wt.mjs"].includes(bin) ||
      /(^|\/)wt\.mjs$/.test(t[1] ?? "") ||
      (["pm", "npm", "pnpm", "yarn", "bun", "npx", "bunx", "pnpx"].includes(bin) && t.slice(1, 4).some((x) => x === "wt" || /\/wt(\.mjs)?$/.test(x)));
    const wtFlag = (name) => t.some((x) => x === `--${name}` || x.startsWith(`--${name}=`));
    if (isWt && t.includes("clean") && wtFlag("volumes") && wtFlag("yes")) {
      return { decision: "ask", reason: "wt clean --yes --volumes apaga volumes do Docker de worktrees removidos (dados persistidos): confira a lista do dry-run" };
    }
    if (["gh", "tea"].includes(bin) && /\brepo\s+delete\b/.test(joined)) return { decision: "deny", reason: "apagar repositório" };
    if (bin === "gh" && /\bpr\s+merge\b/.test(joined) && /--admin/.test(joined)) return { decision: "deny", reason: "gh pr merge --admin pula a proteção de branch" };
  }
  return contained ? ALLOW : null;
}

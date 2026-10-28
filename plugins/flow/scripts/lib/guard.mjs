// Regras do hook PreToolUse: bloqueia (deny) ou pede confirmação (ask) para comandos perigosos e, com a
// autonomia ligada, aprova (allow) o que fica inteiro dentro do workspace (repo + worktrees).
import { isAbsolute, relative, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { prNumberFromMerge } from "./approval.mjs";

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

const isInside = (base, abs) => {
  if (!base || !abs) return false;
  const rel = relative(resolve(base), abs);
  return !rel.startsWith("..") && !isAbsolute(rel);
};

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

// Nunca aprovados sozinhos, mesmo dentro do workspace: o efeito sai da máquina ou da pasta.
const NEVER_AUTO = new Set(["sudo", "su", "doas", "ssh", "scp", "sftp", "kubectl", "terraform", "claude", "eval"]);
const PUBLISHERS = new Set(["npm", "pnpm", "yarn", "bun"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);
const DEVICES = new Set(["/dev/null", "/dev/stdout", "/dev/stderr", "/dev/stdin", "/dev/tty"]);

/** Caminho referido por um token (redirecionamento e --flag=valor inclusos), ou null se não parece caminho. */
function tokenPath(tok, dir, vars) {
  let raw = expandVars(tok, vars).replace(/^\d?[<>]+&?/, "");
  if (/^-/.test(raw)) {
    const eq = raw.indexOf("=");
    if (eq < 0) return null;
    raw = raw.slice(eq + 1);
  }
  raw = raw.replace(/^~(?=\/|$)/, homedir()).replace(/^\$HOME(?=\/|$)/, homedir());
  if (!raw || /^[a-z][\w+.-]*:\/\//i.test(raw)) return null; // URL
  if (/^\$/.test(raw)) return /\//.test(raw) ? false : null; // $VAR/... sem valor conhecido: não dá para conferir
  if (isAbsolute(raw)) return resolve(raw);
  if (/(^|\/)\.\.(\/|$)/.test(raw)) return dir ? resolve(dir, raw) : false;
  return null; // relativo simples: fica dentro da pasta efetiva
}

/** O segmento fica inteiro dentro do workspace? (pasta efetiva e todos os caminhos citados) */
function segmentContained(t, dir, vars, inWs) {
  const bin = t[0].split("/").pop();
  if (NEVER_AUTO.has(bin)) return false;
  if (PUBLISHERS.has(bin) && t.includes("publish")) return false;
  if (bin === "docker" && t[1] === "push") return false;
  if (bin === "rsync" && t.slice(1).some((x) => /^[^/-][^/]*:/.test(x))) return false;
  if (!dir || !inWs(dir)) return false;
  for (const tok of t.slice(1)) {
    const p = tokenPath(tok, dir, vars);
    if (p === false) return false;
    if (p && !DEVICES.has(p) && !inWs(p)) return false;
  }
  return true;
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
  };
}

/** Pasta depois de um `cd` (null = não dá para saber: alvo dinâmico). */
function cdTarget(t, dir, vars) {
  const raw = t[1] === undefined || t[1] === "~" ? homedir() : expandVars(t[1], vars).replace(/^~(?=\/)/, homedir()).replace(/^\$HOME(?=\/|$)/, homedir());
  if (raw === "-" || /[$`]/.test(raw)) return null;
  if (isAbsolute(raw)) return resolve(raw);
  return dir ? resolve(dir, raw) : null;
}

function gitSub(t) {
  // git [-C dir] [-c k=v] <sub> ...
  let i = 1;
  while (i < t.length && t[i].startsWith("-")) i += ["-C", "-c", "--git-dir", "--work-tree"].includes(t[i]) ? 2 : 1;
  return { sub: t[i], args: t.slice(i + 1) };
}

/**
 * Avalia uma chamada de ferramenta. ctx: { root, branch, protectedBranches[], allowEnvRead, autonomy, workspace[] }.
 * Devolve null (segue o fluxo normal de permissões) ou { decision: "deny" | "ask" | "allow", reason }.
 * `allow` só sai com ctx.autonomy e com tudo dentro das raízes de ctx.workspace (ou temporários).
 */
export function evaluate(toolName, input, ctx) {
  const root = ctx.root ? resolve(ctx.root) : null;
  const ws = ctx.autonomy ? [...(ctx.workspace?.length ? ctx.workspace : [root]), tmpdir(), "/tmp", "/var/tmp"].filter(Boolean) : null;
  const inWs = (abs) => Boolean(ws) && ws.some((b) => isInside(b, abs));
  const ALLOW = { decision: "allow", reason: "dentro do workspace (autonomy)" };
  // Repo alvo de um comando. Sem ctx.repoAt (testes antigos) ou com pasta desconhecida, vale o contexto da sessão.
  const sessionRepo = { managed: true, branch: ctx.branch ?? null, protectedBranches: ctx.protectedBranches ?? ["main", "master", "develop"], mergeApproval: ctx.mergeApproval ?? "all" };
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
    return p && inWs(resolve(ctx.cwd ?? root ?? "/", p)) ? ALLOW : null;
  }
  if (toolName === "Glob" || toolName === "Grep") {
    const p = input.path ?? "";
    if (isSecretEnv(p)) return null;
    return inWs(resolve(ctx.cwd ?? root ?? "/", p || ".")) ? ALLOW : null;
  }
  if (toolName !== "Bash") return null;

  const line = stripHeredocs(input.command ?? "");
  if (/--dangerously-skip-permissions/.test(line)) return { decision: "deny", reason: "--dangerously-skip-permissions desliga todas as proteções" };

  if (/\bgh\s+auth\s+token\b/.test(line) || /tea\/config\.ya?ml/.test(line)) {
    return { decision: "ask", reason: "o comando extrai um token (gh auth token / config do tea) para a linha de comando; o forge e o git já autenticam sozinhos" };
  }
  const vars = lineVars(line);
  let dir = ctx.cwd ?? root; // pasta efetiva, acompanhando os `cd` da linha
  const segments = splitCommands(line);
  // `kill $(pgrep …)` e `pgrep … | xargs kill`: o PID vem de uma busca por nome, em outro segmento.
  const bins = new Set(segments.map((t) => t[0].split("/").pop()));
  const lookupByName = bins.has("pgrep") || bins.has("pidof");
  // Prefixos que o splitCommands remove (sudo) e construções que o parser não acompanha (crase, eval).
  let contained = Boolean(ws) && !/(^|[\s;&|(])(sudo|su|doas)\s/.test(line) && !/`/.test(line);
  for (const t of segments) {
    const bin = t[0].split("/").pop();

    if (bin === "cd" || bin === "pushd") {
      dir = cdTarget(t, dir, vars);
      if (!dir || !inWs(dir)) contained = false;
      continue;
    }

    // sh -c "…": o texto é outra linha de comando; vale a avaliação dela.
    if (SHELLS.has(bin) && /^-[a-z]*c$/.test(t[1] ?? "") && t[2] !== undefined) {
      const inner = evaluate("Bash", { command: t[2] }, { ...ctx, cwd: dir ?? ctx.cwd });
      if (inner && inner.decision !== "allow") return inner;
      if (!inner) contained = false;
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
        if (force) return { decision: "ask", reason: "push forçado reescreve o histórico remoto da branch" };
      }
      if (sub === "commit" && repo.branch && prot.has(repo.branch) && !args.includes("--dry-run")) {
        return { decision: "deny", reason: `commit direto em ${repo.branch}: crie a branch de trabalho antes (/flow:start)` };
      }
      // Perda só local: dentro do workspace, com a autonomia ligada, não pergunta.
      const local = (reason) => (inWs(gitDir) ? null : { decision: "ask", reason });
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
        const raw = expandVars(original, vars);
        const p = raw.replace(/^~(?=\/|$)/, homedir()).replace(/^\$HOME(?=\/|$)/, homedir());
        if (/^[/~]$|^\$HOME$|^\.\.?\/?$|^\*$|^\/\*$/.test(raw) || p === homedir()) {
          return { decision: "deny", reason: `rm -r em alvo amplo demais: ${raw}` };
        }
        if (/[$`]/.test(raw)) return { decision: "ask", reason: `rm -r com alvo dinâmico (${raw}): confira a expansão` };
        const abs = isAbsolute(p) ? resolve(p) : dir ? resolve(dir, p) : null;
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
      if (f) return { decision: "ask", reason: `busca dentro de ${f} pode expor segredos` };
    }
    if (bin === "cp" || bin === "mv") continue;

    const joined = t.join(" ");

    if (/\bprisma\b.*\bmigrate\s+reset\b/.test(joined)) return { decision: "ask", reason: "prisma migrate reset apaga todos os dados do banco" };
    if (/\bdb\s+push\b.*--(force-reset|accept-data-loss)/.test(joined)) return { decision: "ask", reason: "prisma db push com perda de dados" };
    if (/\b(drop\s+(database|schema|table)|truncate\s+table)\b/i.test(joined)) return { decision: "ask", reason: "comando SQL destrutivo" };
    // Merge de PR: com merge.approval = "all" (padrão), sempre passa pela confirmação do usuário.
    // As regras de `tea` e da API REST (/pulls/N/merge) ficam como rede de segurança: o harness só usa
    // GitHub, mas bloquear um merge por fora do `forge` não custa nada.
    const isMerge =
      (["forge", "forge.mjs"].includes(bin) || /forge\.mjs$/.test(t[1] ?? "")) && /\bpr\s+merge\b/.test(joined) ||
      (bin === "gh" && /\bpr\s+merge\b/.test(joined)) ||
      (bin === "tea" && /\b(pulls?|pr)\s+merge\b/.test(joined)) ||
      (bin === "curl" && /\/pulls\/\d+\/merge\b/.test(joined) && /-X\s*POST|--request\s+POST/.test(joined));
    if (isMerge && /--admin\b/.test(joined)) return { decision: "deny", reason: "merge com --admin pula a proteção de branch" };
    const mergeRepo = repoFor(dir);
    if (isMerge && mergeRepo.managed && mergeRepo.mergeApproval === "all") {
      const n = prNumberFromMerge(joined);
      if (n && ctx.approvedInChat?.(n)) continue; // OK dado pelo usuário no chat para este PR
      return { decision: "ask", reason: `merge do PR${n ? ` #${n}` : ""} sem OK seu no chat (merge.approval = all): confirme aqui ou responda no chat` };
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
    if (["gh", "tea"].includes(bin) && /\brepo\s+delete\b/.test(joined)) return { decision: "deny", reason: "apagar repositório" };
    if (bin === "gh" && /\bpr\s+merge\b/.test(joined) && /--admin/.test(joined)) return { decision: "deny", reason: "gh pr merge --admin pula a proteção de branch" };
  }
  return contained ? ALLOW : null;
}

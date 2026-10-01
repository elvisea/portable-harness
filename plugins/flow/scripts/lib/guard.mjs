// Regras do hook PreToolUse: bloqueia (deny) ou pede confirmação (ask) para comandos perigosos.
import { isAbsolute, relative, resolve } from "node:path";
import { homedir, tmpdir } from "node:os";
import { existsSync } from "node:fs";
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

function gitSub(t) {
  // git [-C dir] [-c k=v] <sub> ...
  let i = 1;
  while (i < t.length && t[i].startsWith("-")) i += ["-C", "-c", "--git-dir", "--work-tree"].includes(t[i]) ? 2 : 1;
  return { sub: t[i], args: t.slice(i + 1) };
}

/**
 * Avalia uma chamada de ferramenta. ctx: { root, branch, protectedBranches[], allowEnvRead }.
 * Devolve null (liberado) ou { decision: "deny" | "ask", reason }.
 */
export function evaluate(toolName, input, ctx) {
  const prot = new Set(ctx.protectedBranches ?? ["main", "master", "develop"]);
  const onProtected = ctx.branch && prot.has(ctx.branch);
  const root = ctx.root ? resolve(ctx.root) : null;

  if (["Read", "Edit", "Write", "MultiEdit"].includes(toolName)) {
    const p = input.file_path ?? "";
    if (isSecretEnv(p)) {
      if (toolName === "Read" && !ctx.allowEnvRead) return { decision: "deny", reason: `ler ${p} traria segredos para o contexto; use o .env.example ou peça ao usuário o valor específico` };
      if (toolName !== "Read") return { decision: "ask", reason: `alterar ${p} (arquivo de segredos)` };
    }
    return null;
  }
  if (toolName !== "Bash") return null;

  const line = String(input.command ?? "");
  if (/--dangerously-skip-permissions/.test(line)) return { decision: "deny", reason: "--dangerously-skip-permissions desliga todas as proteções" };

  if (/\bgh\s+auth\s+token\b/.test(line) || /tea\/config\.ya?ml/.test(line)) {
    return { decision: "ask", reason: "o comando extrai um token (gh auth token / config do tea) para a linha de comando; o forge e o git já autenticam sozinhos" };
  }
  const vars = lineVars(line);
  for (const t of splitCommands(line)) {
    const bin = t[0].split("/").pop();

    if (bin === "git") {
      const { sub, args } = gitSub(t);
      if (["commit", "push", "merge", "rebase"].includes(sub) && args.includes("--no-verify")) {
        return { decision: "deny", reason: `git ${sub} --no-verify pula os hooks de qualidade; corrija o que o hook acusou` };
      }
      if (sub === "push") {
        const positional = args.filter((x) => !x.startsWith("-"));
        const refspecs = positional.slice(1);
        const force = args.some((x) => /^(--force|--force-with-lease(=.*)?|-f|--mirror)$/.test(x) || /^-[a-zA-Z]*f/.test(x)) || refspecs.some((r) => r.startsWith("+"));
        const targets = refspecs.length ? refspecs.map((r) => r.replace(/^\+/, "").split(":").pop().replace("refs/heads/", "")) : [ctx.branch];
        const hitsProtected = targets.some((b) => prot.has(b));
        const deleting = args.includes("--delete") || args.includes("-d") || refspecs.some((r) => r.startsWith(":"));
        if (args.includes("--tags") && !refspecs.length) continue;
        if (force && hitsProtected) return { decision: "deny", reason: `push forçado em branch protegida (${targets.join(", ")})` };
        if (deleting && hitsProtected) return { decision: "deny", reason: `apagar branch protegida (${targets.join(", ")})` };
        if (hitsProtected) return { decision: "deny", reason: `push direto em ${targets.join(", ")}: mudanças entram por PR (/flow:pr)` };
        if (force) return { decision: "ask", reason: "push forçado reescreve o histórico remoto da branch" };
      }
      if (sub === "commit" && onProtected && !args.includes("--dry-run")) {
        return { decision: "deny", reason: `commit direto em ${ctx.branch}: crie a branch de trabalho antes (/flow:start)` };
      }
      if (sub === "reset" && args.includes("--hard")) return { decision: "ask", reason: "git reset --hard descarta mudanças locais" };
      if (sub === "clean" && args.some((x) => /^-[a-zA-Z]*f/.test(x))) return { decision: "ask", reason: "git clean -f apaga arquivos não versionados" };
      if (sub === "checkout" && (args.includes("--") && args.includes(".") || args.includes("-f"))) return { decision: "ask", reason: "descarta mudanças locais" };
      if (sub === "restore" && !args.includes("--staged")) return { decision: "ask", reason: "git restore descarta mudanças locais" };
      if (sub === "branch" && args.some((x) => x === "-D" || (x === "--delete" && args.includes("--force")))) return { decision: "ask", reason: "git branch -D apaga branch não mesclada" };
      if (sub === "worktree" && args[0] === "remove" && (args.includes("--force") || args.includes("-f"))) {
        const target = args.slice(1).find((x) => !x.startsWith("-"));
        const risk = worktreeRemoveRisk(target ? expandVars(target, vars) : null, ctx.cwd ?? root, ctx.probe);
        if (risk) return { decision: "ask", reason: risk };
        continue;
      }
      if (sub === "stash" && ["drop", "clear"].includes(args[0])) return { decision: "ask", reason: `git stash ${args[0]} perde trabalho guardado` };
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
        const abs = isAbsolute(p) ? resolve(p) : root ? resolve(ctx.cwd ?? root, p) : null;
        const inside = (base) => abs && base && !relative(base, abs).startsWith("..") && !isAbsolute(relative(base, abs));
        if (abs && !inside(root) && !inside(tmpdir()) && !inside("/tmp")) {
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
    const isMerge =
      (["forge", "forge.mjs"].includes(bin) || /forge\.mjs$/.test(t[1] ?? "")) && /\bpr\s+merge\b/.test(joined) ||
      (bin === "gh" && /\bpr\s+merge\b/.test(joined)) ||
      (bin === "tea" && /\b(pulls?|pr)\s+merge\b/.test(joined)) ||
      (bin === "curl" && /\/pulls\/\d+\/merge\b/.test(joined) && /-X\s*POST|--request\s+POST/.test(joined));
    if (isMerge && /--admin\b/.test(joined)) return { decision: "deny", reason: "merge com --admin pula a proteção de branch" };
    if (isMerge && (ctx.mergeApproval ?? "all") === "all") {
      const n = prNumberFromMerge(joined);
      if (n && ctx.approvedInChat?.(n)) continue; // OK dado pelo usuário no chat para este PR
      return { decision: "ask", reason: `merge do PR${n ? ` #${n}` : ""} sem OK seu no chat (merge.approval = all): confirme aqui ou responda no chat` };
    }
    if (bin === "dropdb") return { decision: "ask", reason: "dropdb apaga um banco" };
    if (bin === "docker" && /\b(volume\s+(rm|prune)|system\s+prune|compose\b.*\bdown\b.*(-v\b|--volumes))/.test(joined)) {
      return { decision: "ask", reason: "remove volumes do Docker (dados persistidos)" };
    }
    if (["gh", "tea"].includes(bin) && /\brepo\s+delete\b/.test(joined)) return { decision: "deny", reason: "apagar repositório" };
    if (bin === "gh" && /\bpr\s+merge\b/.test(joined) && /--admin/.test(joined)) return { decision: "deny", reason: "gh pr merge --admin pula a proteção de branch" };
  }
  return null;
}

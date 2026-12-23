#!/usr/bin/env node
// Hooks do Claude Code do plugin flow: guard (PreToolUse), session (SessionStart), stop (Stop).
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadContext } from "./lib/config.mjs";
import { autonomyRoots, evaluate, repoAt, workspaceRoots } from "./lib/guard.mjs";
import { approvedIn, readTranscript } from "./lib/approval.mjs";
import { readState } from "./lib/wt.mjs";
import { issueFromBranch, renderResume, resumeState } from "./lib/resume.mjs";
import { isInfraRepo } from "./lib/infra-gates.mjs";
import { pluginVersions } from "./lib/findings.mjs";
import { sessionNotice } from "./lib/harness-update.mjs";
import { run, readStdin } from "./lib/sh.mjs";

const here = dirname(fileURLToPath(import.meta.url));

// Marca o início da sessão: o Stop só considera arquivos alterados depois disso.
function sessionFile(id) {
  const dir = join(tmpdir(), "agent-harness");
  mkdirSync(dir, { recursive: true });
  return join(dir, `session-${String(id ?? "default").replace(/[^\w-]/g, "")}.json`);
}
const event = process.argv[2];
const input = JSON.parse((await readStdin()) || "{}");
const cwd = input.cwd ?? process.cwd();

function ctxOrNull() {
  try {
    return loadContext(cwd);
  } catch {
    return null;
  }
}

if (event === "guard") {
  const ctx = ctxOrNull();
  if (ctx && ctx.config.hooks.guard === false) process.exit(0);
  const b = ctx?.config.branches ?? {};
  // Autonomia: só com contexto do harness; o workspace é o repo principal + worktrees + autonomy.roots.
  const autonomy = Boolean(ctx) && ctx.config.autonomy?.enabled !== false;
  // Só raiz de repo com harness entra, com os worktrees dela; raiz com guard de infra fica fora do workspace.
  const extra = autonomy ? autonomyRoots(ctx.mainRoot ?? ctx.root, ctx.config.autonomy?.roots) : { workspace: [], repos: () => [] };
  const verdict = evaluate(input.tool_name, input.tool_input ?? {}, {
    root: ctx?.root ?? cwd,
    cwd,
    branch: ctx?.branch ?? null,
    repo: ctx?.repo ?? null, // issue em outro repo (forge issue create --repo) pede confirmação…
    trustedRepos: extra.repos, // …menos no repo de uma raiz de autonomy.roots
    protectedBranches: [b.integration, b.production, "main", "master"].filter(Boolean),
    allowEnvRead: ctx?.config.hooks.allowEnvRead ?? false,
    mergeApproval: ctx?.config.merge?.approval ?? "all",
    epicPrefix: b.epicPrefix || "epic/",
    approvedInChat: (n) => approvedIn(readTranscript(input.transcript_path), n), // o OK vale até o merge
    repoAt, // regras de fluxo pelo repo alvo do comando (cd / git -C), só se ele tiver .harness/config.json
    autonomy,
    // Só pelo ambiente da máquina, nunca pela config versionada: um PR não liga o modo em quem não optou.
    mode: autonomy && process.env.HARNESS_AUTONOMY === "sandbox" ? "sandbox" : "workspace",
    workspace: autonomy ? [...workspaceRoots(ctx.root), ...extra.workspace] : [],
  });
  if (verdict) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: verdict.decision,
        permissionDecisionReason: `agent-harness: ${verdict.reason}`,
      },
    }));
  }
  process.exit(0);
}

if (event === "session") {
  try {
    writeFileSync(sessionFile(input.session_id), JSON.stringify({ startedAt: Date.now() }));
  } catch {}
  // Disponibiliza forge/pm/gates/wt como comandos no Bash da sessão.
  if (process.env.CLAUDE_ENV_FILE) {
    appendFileSync(process.env.CLAUDE_ENV_FILE, `export PATH="${join(here, "..", "bin")}:$PATH"\n`);
  }
  const ctx = ctxOrNull();
  if (!ctx) process.exit(0);
  const wt = readState(ctx.root);
  const lines = [
    `agent-harness: forge=${ctx.forge ?? "?"} repo=${ctx.repo ?? "?"} pm=${ctx.pm.name ?? "-"} branch=${ctx.branch ?? "(detached)"}` +
      `${ctx.isWorktree ? ` worktree=${ctx.root}` : ""}${ctx.configFile ? "" : " (sem .harness/config.json: valores detectados)"}`,
  ];
  if (wt) lines.push(`worktree: portas ${JSON.stringify(wt.ports)}${wt.db ? ` banco ${wt.db.name}` : ""}${wt.composeProject ? ` compose ${wt.composeProject}` : ""} (em ${wt.envFile})`);
  for (const w of ctx.pm.warnings) lines.push(`aviso pm: ${w}`);
  lines.push("Comandos: forge (issue/pr/ci), pm (install/run/exec), gates (pronto = gates verdes), wt (worktrees).");
  // Numa branch de issue, o estado para retomar a tarefa (git, gates, sdd, diário): a sessão anterior pode ter caído no meio.
  try {
    if (issueFromBranch(ctx.branch, ctx.config.branches.pattern)) lines.push("", renderResume(resumeState(ctx)));
  } catch {}
  // Plugin atualizado e contorno `harness-workaround:` de issue já fechada. Sem rede ou sem forge: calado.
  // O forge morto por timeout pode deixar o gh órfão; o pipe é do forge, então o hook não espera por ele.
  try {
    const deadline = Date.now() + 8000; // o hook tem 15 s; o git grep também entra neste prazo
    const issueState = (ref) => {
      const [repo, n] = ref.split("#");
      const left = Math.min(3000, deadline - Date.now());
      if (left <= 0) return null;
      const r = run(process.execPath, [join(here, "forge.mjs"), "issue", "view", n, "--repo", repo], { cwd: ctx.root, timeout: left, env: { ...process.env, FORGE_RETRY_DELAYS: "" } });
      try {
        return r.code === 0 ? (JSON.parse(r.stdout).state ?? null) : null;
      } catch {
        return null;
      }
    };
    lines.push(...sessionNotice({ root: ctx.root, mainRoot: ctx.mainRoot, versions: pluginVersions(join(here, "..")), issueState, deadline }));
  } catch {}
  process.stdout.write(lines.join("\n") + "\n");
  process.exit(0);
}

if (event === "stop") {
  // Evita laço: se já estamos continuando por causa deste hook, deixa parar.
  if (input.stop_hook_active) process.exit(0);
  const ctx = ctxOrNull();
  if (!ctx || ctx.config.hooks.stopGates === false) process.exit(0);
  // Repo de infra sem package.json (com ou sem gates.steps): gates de infra sobre scripts, YAML e templates (#264).
  const infra = !ctx.pm.name && isInfraRepo(ctx.pkgDir);
  if (!ctx.pm.name && !infra) process.exit(0);
  const CODE = infra ? /(\.(sh|bash|ya?ml|j2|cfg|ini)|(^|\/)Dockerfile[\w.-]*)$/ : /\.(m?[jt]sx?|cts|mts|vue|svelte)$/;
  let startedAt = 0;
  try {
    startedAt = JSON.parse(readFileSync(sessionFile(input.session_id), "utf8")).startedAt ?? 0;
  } catch {}
  // Só arquivos de código alterados NESTA sessão (mtime depois do início); sessão de leitura não dispara.
  const changed = run("git", ["status", "--porcelain"], { cwd: ctx.root }).stdout
    .split("\n").map((l) => l.slice(3).replace(/^.* -> /, "")).filter((f) => CODE.test(f))
    .filter((f) => {
      try {
        return statSync(join(ctx.root, f)).mtimeMs > startedAt;
      } catch {
        return false;
      }
    });
  if (!changed.length) process.exit(0);
  const r = run(process.execPath, [join(here, "gates.mjs"), "--fast", "--json"], { cwd: ctx.root, timeout: 280_000 });
  let report;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    process.exit(0);
  }
  const failures = (report.results ?? []).filter((x) => !x.ok);
  // Ferramenta ausente (exit 127: deps não instaladas) é problema de ambiente, não do código: só avisa.
  const real = failures.filter((x) => x.code !== 127);
  if (real.length) {
    process.stdout.write(JSON.stringify({
      decision: "block",
      reason: `agent-harness: gates --fast falharam com as mudanças desta sessão (${changed.slice(0, 5).join(", ")}). Corrija antes de encerrar:\n` +
        real.map((x) => `✗ ${x.name} (exit ${x.code})\n${x.failures?.length ? `linhas de falha (nº da linha no log):\n${x.failures.join("\n")}\nfim da saída:\n` : ""}${(x.tail ?? "").split("\n").slice(-30).join("\n")}${x.log ? `\nsaída completa: ${x.log}` : ""}`).join("\n"),
    }));
  } else if (failures.length) {
    process.stdout.write(JSON.stringify({ systemMessage: `agent-harness: gates --fast não rodaram (${failures.map((x) => x.name).join(", ")}: comando não encontrado). Rode pm install.` }));
  }
  process.exit(0);
}

process.stderr.write(`hooks.mjs: evento desconhecido ${event}\n`);
process.exit(0);

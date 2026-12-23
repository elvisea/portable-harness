#!/usr/bin/env node
// harness — instala e mantém o agent-harness num projeto: init | sync | doctor | ci | deps | release | plugins | install-bin.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULTS, loadContext } from "../plugins/flow/scripts/lib/config.mjs";
import { gatesCheck, resolveGates } from "../plugins/flow/scripts/lib/gates.mjs";
import { hookLine, hooksStatus, installHooks } from "../plugins/flow/scripts/lib/githooks.mjs";
import { renderResume, resumeState } from "../plugins/flow/scripts/lib/resume.mjs";
import { auditIgnoreChecks } from "../plugins/flow/scripts/lib/audit.mjs";
import { getForge, unsupportedForgeMessage } from "../plugins/flow/scripts/lib/forge.mjs";
import { fail, has, parseArgs, print, run } from "../plugins/flow/scripts/lib/sh.mjs";
import { END, agentsChecks, agentsMd, claudeIsAgents, pmVars } from "./lib/agents-md.mjs";
import { agentsSplit } from "./lib/agents-split.mjs";
import { ciPath, infraChecks, renderCi, renderInfraCi } from "./lib/ci.mjs";
import { checkConventions, conventionsChecks, conventionsNotice } from "./lib/conventions.mjs";
import { depsPath, dockerDirectories, renderDependabot, renderRenovate, warnDeps } from "./lib/deps.mjs";
import { autoDeleteReport, branchReport, createRemoteBranch, decideIntegration, protectionReport } from "./lib/branches.mjs";
import { formatIgnore, ensureLines, gitignoreLines, usesBiome, usesPrettier } from "./lib/gitignore.mjs";
import { describeSource, formatter, mergeSettings } from "./lib/settings.mjs";
import { describePlan, distributionFor } from "./lib/distribute.mjs";
import { gapsLine, renderMatrix } from "./lib/adapters/index.mjs";
import { formatJson, jsonStyle, readJson } from "./lib/json.mjs";
import { installBin } from "./lib/install-bin.mjs";
import { publicRunnerCheck } from "./lib/runner.mjs";
import { rulesChecks, staleRules } from "./lib/rules.mjs";
import { describe as describePlugin, fixCommands, installGapsNotice, pluginLists, pluginStatus, prune, securityGuidanceCheck } from "./lib/plugins.mjs";
import { configCheck } from "./lib/schema.mjs";
import { releasePath, releasercPath, renderRelease, renderReleaserc, resolveRelease } from "./lib/release.mjs";
import { agentInput, agentPath, renderAgent } from "./lib/agent.mjs";
import { bunVersionFile, nodeVersionFile, putWorkflow as putWf } from "./lib/workflow.mjs";
const putWorkflow = (plan, root, p, yml) => putWf(plan, root, p, yml, Boolean(a.force));

const HARNESS = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const T = (p) => readFileSync(join(HARNESS, "templates", p), "utf8");

const HELP = `harness — agent-harness no projeto atual

  harness init [--profile <nome|caminho.json>] [--create-develop] [--yes]
        cria/atualiza: .harness/{config.json,review.md,scopes.md}, bloco do AGENTS.md, CLAUDE.md (@AGENTS.md),
        .cursor/rules/agents-canonical.mdc, .claude/settings.json (marketplace, plugins, worktree, permissões),
        .worktreeinclude, .gitignore e git hooks (pre-push, commit-msg; docs/hooks.md). Sem --yes, só mostra o plano. Sem origin/develop, avisa que fica de
        branch única; --create-develop cria a develop a partir da produção (git flow).
  harness sync [--yes]       re-renderiza só o que é gerenciado (bloco do AGENTS.md, regra do Cursor, settings, git hooks)
  harness doctor             verifica ferramentas, autenticação, config e gates
  harness adapters           agentes do modo sync e o que cada um suporta, com a evidência (docs/adapters.md)
  harness resume [--json]    estado da tarefa para retomar com outro agente: branch, issue, commits, mudanças,
                             último gates, progress.json do sdd e o diário .harness/journal/<issue>.md
  harness ci [--yes]         gera .github/workflows/ci.yml com os gates do projeto; com .harness/config.json → ci,
                             estágios security → quality → test (test com services); runner: vars.CI_RUNNER
  harness release [--yes]    gera .github/workflows/release.yml + .releaserc.json: semantic-release em push na
                             produção, imagem no GHCR por imagem declarada e deploy no homelab;
                             config em .harness/config.json → release (docs/release.md)
  harness agent [--yes]      gera .github/workflows/agent.yml: a label "agent" numa issue roda o Claude Code com os
                             plugins do harness até abrir o PR (fábrica); config em .harness/config.json → agent
                             (docs/factory.md)
  harness deps [--bot dependabot|renovate] [--yes]
                             gera .github/dependabot.yml (padrão) ou renovate.json com a política
                             central de dependências (pacotes, Actions e, com Dockerfile, imagem base);
                             ajustes em .harness/config.json → deps
  harness plugins [--install] [--offline] | --prune [--yes]
                             estado dos plugins declarados × instalados × publicados; --install instala, atualiza
                             e habilita o que faltar (escopo project); --prune lista as versões do cache sem uso (--yes apaga)
  harness agents-split <plano.json> [--yes] | --verify <original>  divide o AGENTS.md da raiz por pasta (docs/adoption.md)
  harness install-bin [--dir ~/.local/bin]
                             expõe forge, pm, gates, wt, theme-contrast e harness no PATH (terminal, Cursor, Codex)

Perfis: templates/profiles/<nome>.json no harness, ou um caminho (ex.: ../acme-standards/harness-profile.json).`;

const a = parseArgs(process.argv.slice(2));
const [verb] = a._;
if (!verb || a.help) {
  print(HELP);
  process.exit(0);
}

// ---------- utilidades ----------
const uniq = (xs) => [...new Set(xs)];

function loadProfile(nameOrPath) {
  const base = readJson(join(HARNESS, "templates/profiles/default.json"), {});
  if (!nameOrPath) return base;
  const file = nameOrPath.endsWith(".json")
    ? resolve(nameOrPath)
    : join(HARNESS, "templates/profiles", `${nameOrPath}.json`);
  if (!existsSync(file)) fail(`perfil não encontrado: ${file}`);
  const p = JSON.parse(readFileSync(file, "utf8"));
  return {
    marketplaces: { ...base.marketplaces, ...p.marketplaces },
    plugins: uniq([...(p.replacePlugins ? [] : base.plugins ?? []), ...(p.plugins ?? [])]),
    config: { ...base.config, ...p.config },
    agentsNotes: p.agentsNotes ?? base.agentsNotes,
  };
}

/** Plano de escrita: lista de { path, content, action } aplicada só com --yes. */
class Plan {
  constructor(root) {
    this.root = root;
    this.items = [];
    this.format = formatter(root);
  }
  put(rel, content, { onlyIfMissing = false, raw = false } = {}) {
    if (!raw) content = this.format(rel, content);
    const abs = join(this.root, rel);
    const exists = existsSync(abs);
    if (onlyIfMissing && exists) return;
    const old = exists ? readFileSync(abs, "utf8") : null;
    if (old === content) return;
    this.items.push({ rel, abs, content, action: exists ? "atualizar" : "criar" });
  }
  apply(write, { pending = false } = {}) {
    if (!this.items.length) return print(pending ? "nada a mudar nos arquivos" : "nada a mudar: tudo em dia");
    for (const i of this.items) process.stdout.write(`${i.action.padEnd(9)} ${i.rel}\n`);
    if (!write) return print("\n(plano apenas — rode de novo com --yes para aplicar)");
    for (const i of this.items) {
      mkdirSync(dirname(i.abs), { recursive: true });
      writeFileSync(i.abs, i.content);
    }
    print(`\naplicado: ${this.items.length} arquivo(s). Revise com git diff e commite como chore(agents).`);
  }
}

function fill(tpl, vars) {
  return tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");
}

function vars(ctx, profile, cfg) {
  // integration: null = repo de branch única (não trocar pelo padrão "develop").
  const integration = cfg.branches && "integration" in cfg.branches ? cfg.branches.integration : DEFAULTS.branches.integration;
  const production = cfg.branches?.production ?? DEFAULTS.branches.production;
  const mk = Object.keys(profile.marketplaces)[0];
  return {
    repoDir: ctx.repoDirName,
    harnessRepo: profile.marketplaces[mk]?.repo ?? "elvisea/agent-harness",
    dbNote: cfg.db?.perWorktree ? " e banco próprio" : "",
    marketplace: `${mk} (${describeSource(profile.marketplaces[mk])})`,
    ...pluginLists(profile.plugins, mk),
    branchPattern: `\`${cfg.branches?.pattern ?? DEFAULTS.branches.pattern}\``,
    integration: integration ?? production,
    protected: uniq([integration, production].filter(Boolean)).map((b) => `\`${b}\``).join(" e "),
    forge: "GitHub (gh)",
    releaseLine: cfg.release
      ? `\n- **Release:** push na \`${production}\` (merge do PR) publica a versão pelo semantic-release, a imagem no GHCR e o deploy. Nunca crie tag ou release à mão.`
      : "",
    pm: ctx.pm.name ? `**${ctx.pm.name}**${ctx.pm.version ? ` ${ctx.pm.version}` : ""} (detectado por ${ctx.pm.source})` : "sem package.json", ...pmVars(ctx.pm, cfg.gates?.steps),
  };
}

function detectConfig(ctx, profile, existing) {
  const hasRemoteBranch = (b) => run("git", ["rev-parse", "--verify", "--quiet", `refs/remotes/${ctx.config.remote}/${b}`], { cwd: ctx.root }).code === 0;
  const cfg = {
    $schema: `https://raw.githubusercontent.com/${Object.values(profile.marketplaces)[0]?.repo ?? "elvisea/agent-harness"}/main/templates/harness/config.schema.json`,
    ...profile.config,
    ...existing,
  };
  const production = existing.branches?.production ?? profile.config.branches?.production ?? (hasRemoteBranch("main") ? "main" : hasRemoteBranch("master") ? "master" : "main");
  const d = decideIntegration({ existing, profileBranches: profile.config.branches ?? {}, hasRemote: hasRemoteBranch, create: Boolean(a["create-develop"]) });
  if (!d.keep) cfg.branches = { ...(profile.config.branches ?? {}), ...(existing.branches ?? {}), production, integration: d.integration };
  // A branch nasce do remoto (a local pode estar atrasada) e só depois de o plano ser aplicado.
  cfg.createBranch = d.create ? { remote: ctx.config.remote, from: production, name: d.create } : null;
  if (d.note) process.stderr.write(`aviso: ${d.note}\n`);
  if (!existing.app && !profile.config.app) cfg.app = { url: null };
  return cfg;
}

// ---------- comandos ----------
function cmdInit({ managedOnly = false } = {}) {
  const ctx = loadContext();
  const existingCfgFile = join(ctx.root, ".harness/config.json");
  const existing = readJson(existingCfgFile, {});
  const profile = loadProfile(a.profile ?? existing.profile);
  const cfg = detectConfig(ctx, profile, existing);
  const { createBranch } = cfg;
  delete cfg.createBranch;
  if (a.profile) cfg.profile = a.profile;
  const dist = distributionFor(HARNESS, cfg, profile.plugins, { config: managedOnly ? existing : cfg }); // distribution.mode "sync": tudo no repo, sem plugins
  const plan = new Plan(ctx.root);
  const v = vars(ctx, profile, cfg);
  // As notas do perfil entram DENTRO dos marcadores; fora deles, cada sync as duplicaria.
  const rendered = fill(T("AGENTS.block.md"), v);
  const noted = profile.agentsNotes ? rendered.replace(END, `${profile.agentsNotes.trim()}\n\n${END}`) : rendered;
  const block = dist ? dist.block(noted) : noted;

  if (!managedOnly) {
    plan.put(".harness/config.json", formatJson(cfg, jsonStyle(ctx.root)));
    plan.put(".harness/review.md", T("harness/review.md"), { onlyIfMissing: true });
    plan.put(".harness/scopes.md", T("harness/scopes.md"), { onlyIfMissing: true });
    plan.put(".worktreeinclude", "# Arquivos ignorados copiados para worktrees (Claude Code e `wt new`).\n.env\n.env.local\n", { onlyIfMissing: true });
  }
  const gi = gitignoreLines(ctx.root); // também no sync: projeto antigo ganha as linhas novas (registro de achados)
  if (gi) plan.put(".gitignore", gi);

  const agentsPath = join(ctx.root, "AGENTS.md");
  const agentsCur = existsSync(agentsPath) ? readFileSync(agentsPath, "utf8") : null;
  plan.put("AGENTS.md", agentsCur ? agentsMd(agentsCur, block) : fill(T("AGENTS.project.md"), { ...v, block }));

  const claudePath = join(ctx.root, "CLAUDE.md");
  const linked = claudeIsAgents(ctx.root);
  const claudeCur = existsSync(claudePath) ? readFileSync(claudePath, "utf8") : null;
  if (!linked && !claudeCur) plan.put("CLAUDE.md", "@AGENTS.md\n\n<!-- Notas só do Claude Code abaixo. Regras do projeto vão no AGENTS.md. -->\n");
  else if (!linked && !/^@AGENTS\.md\s*$/m.test(claudeCur)) plan.put("CLAUDE.md", `@AGENTS.md\n\n${claudeCur}`);

  if (!managedOnly || existsSync(join(ctx.root, ".cursor"))) {
    plan.put(".cursor/rules/agents-canonical.mdc", dist ? dist.cursor(T("cursor/agents-canonical.mdc")) : T("cursor/agents-canonical.mdc"));
  }
  const settingsPath = join(ctx.root, ".claude/settings.json");
  const settings = mergeSettings(readJson(settingsPath, {}), profile);
  plan.put(".claude/settings.json", formatJson(dist ? dist.settings(settings) : settings, jsonStyle(ctx.root)));
  for (const [path, merge] of dist?.configs ?? []) plan.put(path, formatJson(merge(readJson(join(ctx.root, path), {})), jsonStyle(ctx.root)));

  const fmtIgnore = dist && usesPrettier(ctx.root) ? ensureLines(ctx.root, ".prettierignore", formatIgnore(dist.adapters)) : null;
  if (fmtIgnore) plan.put(".prettierignore", fmtIgnore, { raw: true });
  if (dist && usesBiome(ctx.root)) print(`aviso: Biome: ignore ${formatIgnore(dist.adapters).join(", ")} em files.includes do biome.json (formatar a cópia faz o doctor acusar edição)`);
  const distPlan = dist?.plan(ctx.root);
  for (const line of dist ? [...dist.warnings, ...describePlan(distPlan)] : []) print(line);
  const gaps = managedOnly && !dist ? installGapsNotice(ctx.root, ctx.mainRoot) : null; // settings certo, instalação faltando (pasta movida)
  plan.apply(Boolean(a.yes), { pending: Boolean(gaps) });
  if (dist && a.yes) dist.apply(ctx.root, distPlan);
  if (managedOnly) for (const line of [gaps, ...conventionsNotice(checkConventions(ctx.root, ctx.config))].filter(Boolean)) print(dist ? dist.text(line) : line);
  if (createBranch && a.yes && !managedOnly) print(createRemoteBranch(ctx.root, createBranch) ? `criada ${createBranch.remote}/${createBranch.name}` : `aviso: não consegui criar ${createBranch.remote}/${createBranch.name}`);
  for (const h of installHooks(ctx.root, { dryRun: !a.yes, script: dist?.hookScript })) print(hookLine(h)); // em .git; depois da develop, que o pre-push protege
  if (a.yes && !managedOnly && !dist) print("\nPróximo passo: harness plugins --install (instala no Claude Code os plugins declarados).");
}

function cmdCi() {
  const ctx = loadContext();
  if (!ctx.pm.name) {
    // Repo de infraestrutura: os gates de infra que se aplicam (ou os de gates.steps), com as ferramentas pinadas.
    if (ctx.forge !== "github") fail(unsupportedForgeMessage(ctx));
    const checks = infraChecks(ctx.pkgDir, ctx.config.gates.steps);
    if (!checks.length) fail("sem package.json e nenhum gate de infra se aplica (ansible.cfg, playbooks, Compose, scripts de shell, workflows): gere o CI manualmente");
    const plan = new Plan(ctx.root);
    putWorkflow(plan, ctx.root, ciPath(), renderInfraCi({ branches: ctx.config.branches, checks }));
    plan.apply(Boolean(a.yes));
    return;
  }
  // Sem o gate `architecture`: ele roda o layers.mjs do harness local, que não existe no runner.
  const { gates } = resolveGates(ctx.pkgDir, ctx.pm, ctx.config.gates);
  if (ctx.forge !== "github") fail(unsupportedForgeMessage(ctx));
  const yml = renderCi({
    pm: ctx.pm, gates, auditIgnore: ctx.config.deps?.auditIgnore,
    branches: ctx.config.branches,
    ci: ctx.config.ci,
    workdir: relative(ctx.root, ctx.pkgDir) || ".",
    nodeVersionFile: nodeVersionFile(ctx),
    bunVersionFile: bunVersionFile(ctx),
  });
  const plan = new Plan(ctx.root);
  putWorkflow(plan, ctx.root, ciPath(), yml);
  plan.apply(Boolean(a.yes));
}

function cmdRelease() {
  const ctx = loadContext();
  if (!ctx.pm.name) fail("sem package.json: gere o release manualmente");
  if (ctx.forge !== "github") fail(unsupportedForgeMessage(ctx));
  const rel = resolveRelease(ctx.config.release, { repoName: (ctx.repo ?? ctx.repoDirName).split("/").pop() });
  for (const i of rel.images) {
    if (!existsSync(join(ctx.root, i.dockerfile))) fail(`Dockerfile não encontrado: ${i.dockerfile} (imagem ${i.name}); ajuste .harness/config.json → release.images`);
  }
  const { gates } = resolveGates(ctx.pkgDir, ctx.pm, ctx.config.gates);
  const build = gates.find((g) => g.name === "build");
  const production = ctx.config.branches.production;
  const yml = renderRelease({
    pm: ctx.pm, ...rel,
    production,
    integration: ctx.config.branches.integration,
    build: build ? build.display ?? build.cmd.join(" ") : null,
    buildEnv: ctx.config.ci?.qualityEnv,
    workdir: relative(ctx.root, ctx.pkgDir) || ".",
    nodeVersionFile: nodeVersionFile(ctx),
    bunVersionFile: bunVersionFile(ctx),
  });
  const plan = new Plan(ctx.root);
  putWorkflow(plan, ctx.root, releasePath(), yml);
  plan.put(releasercPath(), renderReleaserc({ production, style: jsonStyle(ctx.root) }));
  plan.apply(Boolean(a.yes));
  if (a.yes) print("\nPróximo passo: apague tags, jobs e tokens de release manuais. Sem tag semver no repo a primeira versão é 1.0.0 (crie `v0.1.0` antes para começar em 0.x). Ver docs/release.md.");
}

function cmdAgent() {
  const ctx = loadContext();
  if (!ctx.pm.name) fail("sem package.json: o agente roda os gates do projeto, que precisam de um gerenciador");
  if (ctx.forge !== "github") fail(unsupportedForgeMessage(ctx));
  let input;
  try {
    input = agentInput(ctx);
  } catch (e) {
    fail(e.message);
  }
  const plan = new Plan(ctx.root);
  putWorkflow(plan, ctx.root, agentPath(), renderAgent({ ...input, nodeVersionFile: nodeVersionFile(ctx), bunVersionFile: bunVersionFile(ctx) }));
  plan.apply(Boolean(a.yes));
  if (a.yes) print("\nPróximos passos (docs/factory.md): secrets CLAUDE_CODE_OAUTH_TOKEN e HARNESS_TOKEN, label do agente no repo e, sem GitHub App, \"Allow GitHub Actions to create and approve pull requests\".");
}

function cmdDeps() {
  const ctx = loadContext();
  if (!ctx.pm.name) fail("sem package.json: nada para o bot de dependências");
  const deps = warnDeps(ctx.config.deps ?? {});
  if (ctx.forge !== "github") fail(unsupportedForgeMessage(ctx));
  const bot = a.bot ?? deps.bot ?? "dependabot";
  const target = ctx.config.branches.integration ?? null; // null (branch única): o bot usa a padrão do repo (#331)
  const hasActions = existsSync(join(ctx.root, ".github/workflows")) || existsSync(join(ctx.root, ".github/actions"));
  const content = bot === "renovate"
    ? renderRenovate({ deps, target, style: jsonStyle(ctx.root) })
    : renderDependabot({ deps, pm: ctx.pm.name, target, hasActions, dockerDirs: dockerDirectories(ctx.root, deps) });
  // Não perder decisões do arquivo atual: ignores e ecossistemas que a config ainda não tem.
  const cur = join(ctx.root, depsPath(bot));
  if (existsSync(cur)) {
    const old = readFileSync(cur, "utf8");
    const names = (txt) => new Set([...txt.matchAll(/(?:dependency-name|matchPackageNames)["']?\s*[:=]\s*\[?\s*["']?([^"'\s,\]]+)/g)].map((m) => m[1]));
    const ecos = (txt) => new Set([...txt.matchAll(/package-ecosystem:\s*["']?([\w-]+)/g)].map((m) => m[1]));
    const lostNames = [...names(old)].filter((n) => !names(content).has(n));
    const lostEcos = [...ecos(old)].filter((e) => !ecos(content).has(e));
    if (lostNames.length || lostEcos.length) {
      process.stderr.write(
        `aviso: o ${depsPath(bot)} atual tem itens que a config não gera:` +
          (lostNames.length ? `\n  ignores: ${lostNames.join(", ")} → adicione em deps.ignoreMajors (com motivo e issue)` : "") +
          (lostEcos.length ? `\n  ecossistemas: ${lostEcos.join(", ")}` : "") +
          "\n  Revise antes de usar --yes.\n",
      );
      if (a.yes && !a.force) fail("abortado para não perder configuração; ajuste .harness/config.json → deps ou use --force");
    }
  }
  const plan = new Plan(ctx.root);
  plan.put(depsPath(bot), content);
  plan.apply(Boolean(a.yes));
}

/** Atualiza o cache dos marketplaces declarados no projeto, para comparar com a versão publicada de verdade. */
function refreshMarketplaces(root) {
  const settings = readJson(join(root, ".claude/settings.json"), {});
  for (const name of Object.keys(settings.extraKnownMarketplaces ?? {})) {
    run("claude", ["plugin", "marketplace", "update", name], { cwd: root, timeout: 120_000 });
  }
}

function cmdPlugins() {
  const ctx = loadContext();
  if (a.prune) return cmdPrune(ctx);
  if (ctx.config.distribution?.mode === "sync") print("modo sync: os plugins do harness ficam na cópia do repo (harness doctor confere); aqui, só os de outros marketplaces");
  if (!a.offline) refreshMarketplaces(ctx.root);
  const st = pluginStatus(ctx.root, ctx.mainRoot);
  if (!st.available) fail(st.reason);
  if (!st.items.length) return print("nenhum plugin declarado em .claude/settings.json (rode harness init)");
  for (const i of st.items) process.stdout.write(`${i.state === "ok" ? "✓" : "✗"} ${i.id} — ${describePlugin(i)}\n`);
  const cmds = fixCommands(st);
  if (!cmds.length) return print("\ntudo instalado e atualizado");
  if (!a.install) return print(`\npara resolver (ou rode harness plugins --install):\n${cmds.map((c) => "  " + c.join(" ")).join("\n")}`);
  // O `claude plugin install --scope project` regrava o .claude/settings.json (muda a ordem das chaves).
  // Se o conteúdo for o mesmo, devolve o arquivo original para não sujar o git.
  const settingsPath = join(ctx.root, ".claude/settings.json");
  const before = existsSync(settingsPath) ? readFileSync(settingsPath, "utf8") : null;
  for (const c of cmds) {
    process.stdout.write(`$ ${c.join(" ")}\n`);
    const r = run(c[0], c.slice(1), { cwd: ctx.root, inherit: true, timeout: 180_000 });
    if (r.code !== 0) fail(`falhou: ${c.join(" ")}`);
  }
  if (before !== null && existsSync(settingsPath)) {
    const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
    const same = JSON.stringify(sorted(JSON.parse(before))) === JSON.stringify(sorted(JSON.parse(readFileSync(settingsPath, "utf8"))));
    if (same) writeFileSync(settingsPath, before);
    else process.stdout.write("aviso: .claude/settings.json mudou de conteúdo; revise com git diff\n");
  }
  print("\nfeito. Reinicie a sessão do Claude Code para carregar os plugins.");
}

/** Versões antigas no cache dos marketplaces do projeto; dry-run sem --yes. */
function cmdPrune(ctx) {
  const markets = Object.keys(readJson(join(ctx.root, ".claude/settings.json"), {}).extraKnownMarketplaces ?? {});
  let r;
  try {
    r = prune(markets, { yes: Boolean(a.yes), log: (l) => process.stdout.write(`${l}\n`) });
  } catch (e) {
    fail(e.message);
  }
  print(r.summary);
  if (r.failed) process.exit(1);
}

const GLOBAL_ADD = { npm: "npm i -g", pnpm: "pnpm add -g", yarn: "yarn global add", bun: "bun add -g" };

function cmdDoctor() {
  const checks = [];
  const ok = (name, pass, detail = "") => checks.push({ name, pass, detail });
  const major = Number(process.versions.node.split(".")[0]);
  ok("node ≥ 22", major >= 22, process.version);
  let ctx;
  try {
    ctx = loadContext();
  } catch (e) {
    ok("repositório git", false, e.message);
    return report(checks);
  }
  ok("repositório git", true, ctx.root + (ctx.isWorktree ? " (worktree)" : ""));
  ok("remote", Boolean(ctx.repo), ctx.remote.url ?? "sem remote");
  ok("forge suportado (GitHub)", ctx.forge === "github", ctx.forge === "github" ? `github (${ctx.repo})` : unsupportedForgeMessage(ctx));
  if (ctx.forge === "github") {
    ok("gh instalado", has("gh"), has("gh") ? run("gh", ["--version"]).stdout.split("\n")[0] : "instale o GitHub CLI");
    const auth = run("gh", ["auth", "status"]);
    ok("gh autenticado", auth.code === 0, auth.code === 0 ? "" : "gh auth login");
  }
  ok(".harness/config.json", Boolean(ctx.configFile), ctx.configFile ?? "ausente: rode harness init");
  if (process.env.HARNESS_AUTONOMY === "sandbox") ok("aviso: HARNESS_AUTONOMY=sandbox", false, "o guard aprova quase tudo: só em máquina isolada e descartável (docs/hooks.md, Modo sandbox)");
  if (ctx.configFile) ok(".harness/config.json segue o schema", ...configCheck(JSON.parse(T("harness/config.schema.json")), readJson(ctx.configFile, {})));
  const hasRemote = (b) => run("git", ["rev-parse", "--verify", "--quiet", `refs/remotes/${ctx.config.remote}/${b}`], { cwd: ctx.root }).code === 0;
  if (ctx.remote.url) for (const r of branchReport(ctx.config.branches, hasRemote)) ok(r.name, r.pass, r.detail);
  if (ctx.forge === "github" && run("gh", ["auth", "status"]).code === 0) {
    const forge = getForge(ctx);
    const seen = new Map();
    const prot = (b) => (seen.has(b) ? seen.get(b) : seen.set(b, forge.branchProtection(b)).get(b));
    const ignored = [ctx.config.conventions?.ignore ?? []].flat().includes("delete-branch-on-merge");
    const autoDelete = () => { try { return autoDeleteReport(ctx.config.branches, forge.repoInfo().deleteBranchOnMerge, prot); } catch { return []; } }; // só aviso: erro do gh não derruba
    for (const r of [...protectionReport(ctx.config.branches, prot), ...(ignored ? [] : autoDelete())]) ok(r.name, r.pass, r.detail);
  }
  ok("gerenciador de pacotes", Boolean(ctx.pm.name) || !existsSync(join(ctx.pkgDir, "package.json")), ctx.pm.name ? `${ctx.pm.name}${ctx.pm.version ? "@" + ctx.pm.version : ""} via ${ctx.pm.source}` : "sem package.json");
  if (ctx.pm.name) {
    const viaCorepack = ["pnpm", "yarn"].includes(ctx.pm.name) && !has(ctx.pm.name) && has("corepack");
    ok(`${ctx.pm.name} disponível`, has(ctx.pm.name) || viaCorepack, viaCorepack ? "via corepack (sem binário no PATH; ok)" : "");
  }
  for (const w of ctx.pm.warnings) ok("aviso pm", false, w);
  for (const c of agentsChecks(ctx.root)) ok(c.name, c.pass, c.detail);
  const settings = readJson(join(ctx.root, ".claude/settings.json"), {});
  const dist = ctx.config.distribution?.mode === "sync" ? distributionFor(HARNESS, ctx.config, loadProfile(ctx.config.profile).plugins, { config: readJson(ctx.configFile, {}) }) : null;
  const skillText = (t) => (dist ? dist.text(t) : t);
  ok("worktree.baseRef", settings.worktree?.baseRef === "head", settings.worktree?.baseRef ?? "ausente");
  for (const c of securityGuidanceCheck(settings, { hasPackage: Boolean(ctx.pm.name), ignore: ctx.config.conventions?.ignore })) ok(c.name, c.pass, c.detail);
  if (dist) for (const c of dist.checks(ctx.root)) ok(c.name, c.ok, c.detail); // modo sync: a cópia no repo, sem plugins
  else ok("marketplace declarado em .claude/settings.json", Boolean(settings.extraKnownMarketplaces?.["agent-harness"]), "");
  if (!a.offline && !dist) refreshMarketplaces(ctx.root);
  const ps = dist ? { available: true, items: [] } : pluginStatus(ctx.root, ctx.mainRoot);
  if (!ps.available) ok("plugins instalados", false, ps.reason);
  else {
    for (const i of ps.items) ok(`plugin ${i.id}`, i.state === "ok", describePlugin(i));
    if (ps.items.some((i) => i.state !== "ok")) ok("como resolver", false, "harness plugins --install (ou os comandos de `harness plugins`)");
  }
  if (ctx.pm.name) {
    const { gates, skipped, warnings } = resolveGates(ctx.pkgDir, ctx.pm, ctx.config.gates, ctx.config.architecture, { auditIgnore: ctx.config.deps?.auditIgnore });
    ok("gates", gates.length > 0, `${gates.map((g) => g.name).join(", ")}${skipped.length ? ` | faltando: ${skipped.map((s) => `${s.name} (${s.reason})`).join("; ")}` : ""}`);
    for (const c of [...warnings.map((w) => ({ name: "aviso: gates", pass: false, detail: w })), ...auditIgnoreChecks(ctx.config.deps?.auditIgnore)]) ok(c.name, c.pass, c.detail);
  }
  // Camadas de dados: projeto Nest sem o gate `architecture` recebe a sugestão com o client detectado.
  const deps = (() => {
    const p = readJson(join(ctx.pkgDir, "package.json"), {});
    return { ...(p.dependencies ?? {}), ...(p.devDependencies ?? {}) };
  })();
  if (deps["@nestjs/core"]) {
    const dl = ctx.config.architecture?.dataLayer;
    if (dl && (dl.mode ?? "off") !== "off") ok("camadas de dados no gates (architecture.dataLayer)", true, `${dl.mode}, client: ${(dl.client ?? ["PrismaService"]).join(", ")}`);
    else {
      const client = deps["drizzle-orm"] ? '["<token do client Drizzle, ex.: DB>"]' : '["PrismaService"]';
      ok("aviso: camadas de dados sem gate", false, skillText(`adicione ao .harness/config.json: "architecture": { "dataLayer": { "mode": "warn", "client": ${client}, "allow": [<infra>] } } (stack:nestjs → references/architecture.md)`));
    }
  }
  for (const c of [...hooksStatus(ctx.root, dist?.hookScript), gatesCheck(ctx.root)]) ok(c.name, c.ok, c.detail);
  for (const c of conventionsChecks(checkConventions(ctx.root, ctx.config))) ok(c.name, c.pass, skillText(c.detail));
  for (const c of rulesChecks(staleRules(ctx.root, HARNESS), ctx.config.conventions?.ignore ?? [])) ok(c.name, c.pass, skillText(c.detail));
  for (const b of ["forge", "pm", "gates", "wt", "theme-contrast", "harness"]) ok(`${b} no PATH (terminal/Cursor)`, has(b), has(b) ? "" : dist ? "opcional: acrescente .harness/plugins/flow/bin ao PATH" : b === "theme-contrast" ? "rode harness install-bin" : "opcional: harness install-bin");
  // O plugin stack declara o LSP, mas plugin não instala binário: o doctor só aponta o que falta.
  if (settings.enabledPlugins?.["stack@agent-harness"]) {
    const lsp = has("typescript-language-server");
    ok("typescript-language-server no PATH (LSP do stack)", lsp, lsp ? "" : `instale: ${GLOBAL_ADD[ctx.pm.name] ?? GLOBAL_ADD.npm} typescript-language-server typescript`);
  }
  const runner = !a.offline && ctx.forge === "github" ? publicRunnerCheck(ctx.repo) : null;
  if (runner) ok(runner.name, runner.ok, runner.detail);
  const stale = run("git", ["worktree", "list", "--porcelain"], { cwd: ctx.root }).stdout.includes("prunable");
  ok("worktrees sem órfãos", !stale, stale ? "rode wt clean" : "");
  for (const x of dist?.adapters ?? []) print(`agente    ${gapsLine(x)}`); // limite conhecido, não erro
  report(checks);
}

function cmdResume() {
  const s = resumeState(loadContext());
  print(a.json ? s : renderResume(s), Boolean(a.json));
}

function report(checks) {
  for (const c of checks) process.stdout.write(`${c.pass ? "✓" : "✗"} ${c.name}${c.detail ? ` — ${c.detail}` : ""}\n`);
  const bad = checks.filter((c) => !c.pass && !c.name.startsWith("aviso") && !c.name.includes("PATH"));
  process.exit(bad.length ? 1 : 0);
}

const cmds = { init: () => cmdInit(), sync: () => cmdInit({ managedOnly: true }), doctor: cmdDoctor, adapters: () => print(renderMatrix()), resume: cmdResume, ci: cmdCi, agent: cmdAgent, deps: cmdDeps, release: cmdRelease, plugins: cmdPlugins, "agents-split": () => agentsSplit(loadContext().root, a, T, Plan), "install-bin": () => installBin(HARNESS, a.dir) };
if (!cmds[verb]) fail(`subcomando desconhecido: ${verb}\n\n${HELP}`, 2);
try {
  cmds[verb]();
} catch (e) {
  fail(e.message);
}

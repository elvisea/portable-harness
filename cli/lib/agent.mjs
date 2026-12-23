// Gera o workflow do agente da fábrica (GitHub Actions): a label `agent` numa issue, posta por quem
// pode escrever no repo, roda o Claude Code sem interação (`claude -p`) com os plugins do harness,
// segue o fluxo do projeto até abrir o PR e para. Revisão e merge ficam com o dono (docs/factory.md).
// Protótipo validado em elvisea/fabrica-lab (#270).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { installCmd } from "../../plugins/flow/scripts/lib/pm.mjs";
import { uses } from "./actions.mjs";

/** Versões que o job instala. O `gh` vai num tarball pinado (a imagem actions-runner não traz). */
export const AGENT_TOOLS = { gh: "2.105.0", claudeCode: "@anthropic-ai/claude-code@2" };

/**
 * Repo do harness que o runner clona: o do marketplace `agent-harness` declarado no
 * .claude/settings.json do projeto (privado: secret HARNESS_TOKEN, só leitura).
 */
export function harnessRepo(settings) {
  const src = settings?.extraKnownMarketplaces?.["agent-harness"]?.source;
  if (src?.source === "github" && src.repo) return src.repo;
  throw new Error("marketplace agent-harness sem source github no .claude/settings.json (rode harness init)");
}

const DEFAULTS = { label: "agent", maxTurns: 200, timeoutMinutes: 60 };

/** Normaliza `agent` da config. */
export function resolveAgent(cfg = {}) {
  return {
    label: cfg.label ?? DEFAULTS.label,
    maxTurns: cfg.maxTurns ?? DEFAULTS.maxTurns,
    timeoutMinutes: cfg.timeoutMinutes ?? DEFAULTS.timeoutMinutes,
    model: cfg.model ?? null,
  };
}

/** Escopos do `.npmrc` servidos pelo GitHub Packages (ex.: `@elvisea`). */
export function githubPackageScopes(npmrc) {
  if (!npmrc) return [];
  return [...npmrc.matchAll(/^\s*(@[\w.-]+):registry\s*=\s*https:\/\/npm\.pkg\.github\.com\/?\s*$/gm)].map((m) => m[1]);
}

/** Workflows que o agente dispara na branch dele quando roda sem App (precisam de pull_request e workflow_dispatch). */
export function dispatchableWorkflows(files) {
  return files
    .filter(({ name, content }) => name !== "agent.yml" && /^\s*pull_request\s*:/m.test(content) && /^\s*workflow_dispatch\s*:?/m.test(content))
    .map(({ name }) => name)
    .sort();
}

const shellList = (xs) => xs.join(" ");

function setupSteps(o) {
  const node = o.nodeVersionFile ? `          node-version-file: ${o.nodeVersionFile}` : "          node-version: 24";
  const registry = o.scopes.length
    ? ["          registry-url: https://npm.pkg.github.com", `          scope: "${o.scopes[0]}"`]
    : [];
  const setupNode = [`      - uses: ${uses("actions/setup-node")}`, "        with:", node, ...registry];
  switch (o.pm.name) {
    case "npm":
      return setupNode;
    case "pnpm":
      return [`      - uses: ${uses("pnpm/action-setup")}`, ...setupNode];
    case "yarn":
      return ["      - run: corepack enable", ...setupNode];
    case "bun":
      // O Claude Code e o harness precisam de Node mesmo num projeto Bun.
      return [`      - uses: ${uses("oven-sh/setup-bun")}`, "        with:", `          bun-version-file: ${o.bunVersionFile ?? "package.json"}`, ...setupNode];
  }
  throw new Error(`gerenciador sem suporte: ${o.pm.name}`);
}

/**
 * @param {{
 *   pm: {name: string, version?: string}, branches: {integration?: string|null, production: string},
 *   plugins: string[], harnessRepo: string, scopes?: string[], dispatch?: string[], agent?: object,
 *   workdir?: string, nodeVersionFile?: string|null, bunVersionFile?: string|null,
 * }} o
 */
export function renderAgent(o) {
  const ag = resolveAgent(o.agent);
  const scopes = o.scopes ?? [];
  const dispatch = o.dispatch ?? [];
  const base = o.branches.integration || o.branches.production;
  const protectedBranches = [...new Set([o.branches.integration, o.branches.production].filter(Boolean))];
  if (!o.plugins.length) throw new Error("nenhum plugin do agent-harness habilitado no .claude/settings.json");
  if (!o.harnessRepo) throw new Error("harnessRepo é obrigatório");
  const wd = o.workdir && o.workdir !== "." ? o.workdir : null;
  const model = ag.model ? ` \\\n            --model ${ag.model}` : "";

  return [
    "# Gerado por `harness agent` (agent-harness). Ajuste em .harness/config.json → agent e rode",
    "# `harness agent --yes` de novo; não edite à mão.",
    "#",
    `# Fábrica: a label "${ag.label}" numa issue põe o Claude Code para trabalhar nela, sem interação, com os`,
    `# plugins do harness (${o.plugins.join(", ")}). Ele segue /flow:start → gates → /flow:commit → /flow:pr`,
    `# para a ${base} e para; revisão e merge ficam com quem revisa. Issue ambígua: comenta o que falta e para.`,
    "# Requisitos de uma issue para o agente e o passo a passo: docs/factory.md do agent-harness.",
    "#",
    "# Secrets: CLAUDE_CODE_OAUTH_TOKEN (`claude setup-token`) e HARNESS_TOKEN (PAT só leitura no agent-harness).",
    "# GitHub App opcional (vars.AGENT_APP_ID + secrets.AGENT_APP_PRIVATE_KEY): o PR sai em nome do App e dispara",
    "# a CI normalmente. Sem o App, o PR é do GITHUB_TOKEN, que não dispara `on: pull_request`; por isso o job",
    `# dispara ${dispatch.length ? dispatch.join(" e ") : "a CI"} na branch do agente, e o repo precisa de "Allow GitHub Actions to create`,
    "# and approve pull requests" + '"' + " (Settings → Actions → General).",
    "# Runner: vars.AGENT_RUNNER, senão vars.CI_RUNNER, senão ubuntu-latest. O agente roda com",
    "# --permission-mode bypassPermissions: use runner isolado e repo privado (os hooks do harness continuam ativos).",
    "",
    "name: Agent",
    "",
    "on:",
    "  issues:",
    "    types: [labeled]",
    "",
    "# Uma execução por issue: rotular de novo enquanto roda espera a anterior terminar",
    "concurrency:",
    "  group: agent-issue-${{ github.event.issue.number }}",
    "  cancel-in-progress: false",
    "",
    "permissions:",
    "  contents: write # push da branch do agente",
    "  pull-requests: write # abrir o PR (sem App)",
    "  issues: write # comentar o resultado e tirar a label",
    "  actions: write # disparar a CI na branch (sem App)",
    ...(scopes.length ? [`  packages: read # ${scopes.join(", ")} no GitHub Packages`] : []),
    "",
    "jobs:",
    "  agent:",
    "    # Só a label do agente, posta por uma pessoa (não por bot ou workflow)",
    `    if: github.event.label.name == '${ag.label}' && github.event.sender.type == 'User'`,
    "    runs-on: ${{ vars.AGENT_RUNNER || vars.CI_RUNNER || 'ubuntu-latest' }}",
    `    timeout-minutes: ${ag.timeoutMinutes}`,
    ...(wd ? ["    defaults:", "      run:", `        working-directory: ${wd}`] : []),
    "    env:",
    "      ISSUE: ${{ github.event.issue.number }}",
    `      BASE: ${base}`,
    `      PROTECTED: ${shellList(protectedBranches)}`,
    ...(scopes.length ? ["      NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}"] : []),
    "    steps:",
    "      # Primeiro: a checagem de permissão e o relato usam o gh, que a imagem do runner não traz",
    "      # (o PATH novo só vale a partir do passo seguinte)",
    "      - name: Instala o gh",
    "        env:",
    `          GH_VERSION: ${AGENT_TOOLS.gh}`,
    "        run: |",
    "          if ! command -v gh >/dev/null; then",
    '            mkdir -p "$RUNNER_TEMP/gh"',
    '            curl -fsSL "https://github.com/cli/cli/releases/download/v${GH_VERSION}/gh_${GH_VERSION}_linux_amd64.tar.gz" \\',
    '              | tar -xz -C "$RUNNER_TEMP/gh" --strip-components=1',
    '            echo "$RUNNER_TEMP/gh/bin" >> "$GITHUB_PATH"',
    "          fi",
    "",
    "      # Quem rotulou precisa de escrita: o papel triage consegue pôr label, e o texto da issue vira instrução",
    "      - name: Quem rotulou pode escrever no repo",
    "        env:",
    "          GH_TOKEN: ${{ github.token }}",
    "          SENDER: ${{ github.event.sender.login }}",
    "        run: |",
    '          perm=$(gh api "repos/${GITHUB_REPOSITORY}/collaborators/${SENDER}/permission" --jq .permission)',
    '          case "$perm" in admin|maintain|write) ;; *) echo "::error::$SENDER tem permissão $perm; o agente só roda com label de quem escreve no repo"; exit 1;; esac',
    "",
    "      # Com App, o token dele: o PR sai em nome do App e dispara a CI",
    "      - id: app",
    "        if: vars.AGENT_APP_ID != ''",
    `        uses: ${uses("actions/create-github-app-token")}`,
    "        with:",
    "          app-id: ${{ vars.AGENT_APP_ID }}",
    "          private-key: ${{ secrets.AGENT_APP_PRIVATE_KEY }}",
    "",
    "      # Com credencial: o agente faz push da branch pelo remote do checkout",
    `      - uses: ${uses("actions/checkout")}`,
    "        with:",
    "          fetch-depth: 0",
    "          token: ${{ steps.app.outputs.token || github.token }}",
    ...setupSteps({ ...o, scopes }),
    "",
    "      - name: Instala o Claude Code",
    `        run: npm install -g ${AGENT_TOOLS.claudeCode}`,
    "",
    "      # O harness é privado: clone só de leitura, fora do workspace, carregado com --plugin-dir",
    "      - name: Baixa o agent-harness",
    "        env:",
    "          HARNESS_TOKEN: ${{ secrets.HARNESS_TOKEN }}",
    "        run: |",
    "          auth=$(printf 'x-access-token:%s' \"$HARNESS_TOKEN\" | base64 -w0)",
    '          git -c http.extraheader="AUTHORIZATION: basic $auth" \\',
    `            clone --depth 1 https://github.com/${o.harnessRepo} "$RUNNER_TEMP/agent-harness"`,
    "",
    "      - name: Identidade e dependências",
    "        env:",
    "          GH_TOKEN: ${{ steps.app.outputs.token || github.token }}",
    "          APP_SLUG: ${{ steps.app.outputs.app-slug }}",
    "        run: |",
    '          bot="${APP_SLUG:-github-actions}[bot]"',
    '          id=$(gh api "users/${bot}" --jq .id 2>/dev/null || echo 41898282)',
    '          git config --global user.name "$bot"',
    '          git config --global user.email "${id}+${bot}@users.noreply.github.com"',
    `          ${installCmd(o.pm).join(" ")}`,
    "",
    "      - name: Agente trabalha na issue",
    "        env:",
    "          CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}",
    "          GH_TOKEN: ${{ steps.app.outputs.token || github.token }}",
    "        run: |",
    "          # Sem ninguém para aceitar o diálogo de confiança, o .claude/settings.json do projeto seria ignorado",
    "          # shellcheck disable=SC2016 # JavaScript entre aspas simples, não shell",
    "          node -e '",
    '            const fs = require("fs");',
    '            const f = require("os").homedir() + "/.claude.json";',
    '            const c = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};',
    "            c.hasCompletedOnboarding = true;",
    "            c.projects = c.projects || {};",
    "            c.projects[process.cwd()] = { ...(c.projects[process.cwd()] || {}), hasTrustDialogAccepted: true };",
    "            fs.writeFileSync(f, JSON.stringify(c, null, 2));",
    "          '",
    '          plugins=""',
    `          for p in ${shellList(o.plugins)}; do`,
    '            plugins="$plugins --plugin-dir $RUNNER_TEMP/agent-harness/plugins/$p"',
    "          done",
    '          prompt="Trabalhe na issue #$ISSUE deste repositório seguindo o fluxo do harness, sem ninguém para responder perguntas:',
    "          1. /flow:start $ISSUE (branch a partir do remoto, na pasta atual, sem worktree).",
    "          2. Leia a issue com forge, implemente o que ela pede e rode os gates até ficarem verdes.",
    "          3. /flow:commit e /flow:pr para a $BASE. Não faça merge nem /flow:ship.",
    '          Se a issue for ambígua ou faltar informação para decidir, comente na issue o que falta e pare sem abrir PR."',
    "          status=0",
    "          # shellcheck disable=SC2086",
    '          claude -p "$prompt" $plugins \\',
    "            --permission-mode bypassPermissions \\",
    `            --max-turns ${ag.maxTurns}${model} \\`,
    '            --output-format json > "$RUNNER_TEMP/result.json" || status=$?',
    "          # shellcheck disable=SC2016",
    "          node -e '",
    '            const r = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));',
    "            console.log(`is_error=${r.is_error} subtype=${r.subtype} turnos=${r.num_turns}`);",
    '            console.log(r.result ?? "(sem texto de resultado)");',
    '          \' "$RUNNER_TEMP/result.json" || cat "$RUNNER_TEMP/result.json"',
    '          exit "$status"',
    "",
    "      # PR do GITHUB_TOKEN não dispara on: pull_request; workflow_dispatch dispara, e os checks ficam no commit do PR",
    "      - name: Dispara a CI na branch do agente",
    "        id: ci",
    "        env:",
    "          GH_TOKEN: ${{ github.token }}",
    "          WITH_APP: ${{ steps.app.outputs.token != '' }}",
    "        run: |",
    "          branch=$(git rev-parse --abbrev-ref HEAD)",
    '          echo "branch=$branch" >> "$GITHUB_OUTPUT"',
    '          for p in $PROTECTED; do [ "$branch" = "$p" ] && { echo "Agente não criou branch; nada para validar"; exit 0; }; done',
    '          [ "$WITH_APP" = "true" ] && { echo "PR do App: a CI dispara sozinha"; exit 0; }',
    ...(dispatch.length ? [`          for wf in ${shellList(dispatch)}; do gh workflow run "$wf" --ref "$branch"; done`] : ['          echo "Nenhum workflow com pull_request e workflow_dispatch para disparar"']),
    "",
    "      - name: Relata na issue",
    "        if: always()",
    "        env:",
    "          GH_TOKEN: ${{ github.token }}",
    "          BRANCH: ${{ steps.ci.outputs.branch }}",
    "          SENDER: ${{ github.event.sender.login }}",
    `          LABEL: ${ag.label}`,
    "          RUN_URL: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}",
    "        run: |",
    "          # Sem node (o job falhou antes do setup-node), o relato sai sem os números",
    "          summary=\"❌ o agente não rodou (veja a execução)\"",
    "          # shellcheck disable=SC2016 # JavaScript entre aspas simples, não shell",
    "          command -v node >/dev/null && summary=$(node -e '",
    '            const fs = require("fs");',
    '            const f = process.env.RUNNER_TEMP + "/result.json";',
    '            if (!fs.existsSync(f)) { console.log("sem resultado (o agente não terminou)"); process.exit(0); }',
    '            const r = JSON.parse(fs.readFileSync(f, "utf8"));',
    "            const min = ((r.duration_ms ?? 0) / 60000).toFixed(1);",
    '            const status = r.is_error ? "❌ erro" : "✅ " + r.subtype;',
    '            const erro = r.is_error ? ` — ${String(r.result ?? "").slice(0, 300)}` : "";',
    "            console.log(`${status} · ${r.num_turns} turnos · ${min} min · US$ ${(r.total_cost_usd ?? 0).toFixed(2)} (estimativa)${erro}`);",
    "          ')",
    "          pr=$(gh pr list --head \"${BRANCH:-none}\" --json url --jq '.[0].url // empty' 2>/dev/null || true)",
    "          # O token do workflow não lê `gh api user`: o forge não consegue pôr o assignee; quem rotulou assume",
    '          if [ -n "$pr" ]; then gh pr edit "$pr" --add-assignee "$SENDER" >/dev/null 2>&1 || true; fi',
    '          gh issue comment "$ISSUE" --body "🤖 Agente: ${summary}',
    "          PR: ${pr:-nenhum}",
    '          Execução: ${RUN_URL}"',
    '          gh issue edit "$ISSUE" --remove-label "$LABEL" || true',
    "",
  ].join("\n");
}

/**
 * Entradas do render lidas do projeto: plugins do agent-harness habilitados, repo do harness
 * (marketplace), escopos do GitHub Packages no .npmrc e workflows que dá para disparar na branch.
 * @param {{ root: string, pkgDir: string, pm: object, config: object }} ctx
 */
export function agentInput(ctx) {
  if (ctx.config.distribution?.mode === "sync") throw new Error("harness agent ainda não funciona no modo sync: o runner instala os plugins pelo marketplace, que esse modo não usa (docs/sync.md)");
  const readJson = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {});
  const settings = readJson(join(ctx.root, ".claude/settings.json"));
  const plugins = Object.entries(settings.enabledPlugins ?? {})
    .filter(([id, on]) => on && id.endsWith("@agent-harness"))
    .map(([id]) => id.split("@")[0]);
  if (!plugins.length) throw new Error("nenhum plugin do agent-harness habilitado no .claude/settings.json: rode harness init");
  const npmrc = [join(ctx.pkgDir, ".npmrc"), join(ctx.root, ".npmrc")].find((f) => existsSync(f));
  const wfDir = join(ctx.root, ".github/workflows");
  const files = existsSync(wfDir)
    ? readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)).map((name) => ({ name, content: readFileSync(join(wfDir, name), "utf8") }))
    : [];
  return {
    pm: ctx.pm,
    branches: ctx.config.branches,
    plugins,
    harnessRepo: harnessRepo(settings),
    scopes: githubPackageScopes(npmrc ? readFileSync(npmrc, "utf8") : ""),
    dispatch: dispatchableWorkflows(files),
    agent: ctx.config.agent,
    workdir: relative(ctx.root, ctx.pkgDir) || ".",
  };
}

export function agentPath() {
  return ".github/workflows/agent.yml";
}

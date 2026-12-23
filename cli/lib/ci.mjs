// Gera o workflow de CI (GitHub Actions) rodando os mesmos gates do projeto.
// Sem `ci` na config: um job `Gates`. Com `ci`: o mesmo job, com a ordem security → quality → test, services e env por passo (docs/getting-started.md).
import { auditCmd, cmdLine, execCmd, installCmd, runCmd } from "../../plugins/flow/scripts/lib/pm.mjs";
import { auditScript, validAuditIgnore } from "../../plugins/flow/scripts/lib/audit.mjs";
import { INFRA_TOOLS, uses } from "./actions.mjs";
import { INFRA_ORDER, detectInfraGate } from "../../plugins/flow/scripts/lib/infra-gates.mjs";

const PATHS_IGNORE = "    paths-ignore: ['**.md', '.claude/**', '.cursor/**', '.harness/**', 'AGENTS.md', 'CLAUDE.md']";

/** Escalar YAML entre aspas simples: env e portas nunca viram número, bool ou sexagesimal. */
export const q = (v) => `'${String(v).replace(/'/g, "''")}'`;

/** Passos de setup do gerenciador. No self-hosted (CI_RUNNER) o cache do setup-node fica desligado. */
function setupSteps(o) {
  const node = o.nodeVersionFile ? `          node-version-file: ${o.nodeVersionFile}` : `          node-version: ${o.node ?? 22}`;
  const setupNode = (pm) => [
    `      - uses: ${uses("actions/setup-node")}`,
    "        with:",
    node,
    `          cache: \${{ vars.CI_RUNNER == '' && '${pm}' || '' }}`,
    "          package-manager-cache: ${{ vars.CI_RUNNER == '' }}",
  ];
  switch (o.pm.name) {
    case "npm":
      return setupNode("npm");
    case "pnpm":
      return [`      - uses: ${uses("pnpm/action-setup")}`, ...setupNode("pnpm")];
    case "yarn":
      return ["      - run: corepack enable", ...setupNode("yarn")];
    case "bun":
      return [`      - uses: ${uses("oven-sh/setup-bun")}`, "        with:", `          bun-version-file: ${o.bunVersionFile ?? "package.json"}`];
  }
  throw new Error(`gerenciador sem suporte: ${o.pm.name}`);
}

const checkout = () => [`      - uses: ${uses("actions/checkout")}`, "        with:", "          persist-credentials: false"];
const install = (o) => [`      - name: Install\n        run: ${installCmd(o.pm).join(" ")}`];
/**
 * Passo Audit. Sem exceções, o comando do gerenciador. Com `auditIgnore` (deps.auditIgnore; inválida lança), o audit em JSON vai para um
 * arquivo e o mesmo filtro do `pm audit` (lib/audit.mjs) decide: o `pm` não existe no runner.
 */
function auditStep(o) {
  const ignore = validAuditIgnore(o.auditIgnore);
  if (!ignore.length) return `      - name: Audit\n        run: ${cmdLine(auditCmd(o.pm))}`;
  const lines = [
    "code=0",
    `${auditCmd(o.pm, { json: true }).join(" ")} > "$RUNNER_TEMP/audit.json" || code=$?`,
    `node - "$RUNNER_TEMP/audit.json" "$code" <<'EOF'`,
    ...auditScript(ignore).split("\n"),
    "EOF",
  ];
  return ["      - name: Audit", "        # Exceções de .harness/config.json → deps.auditIgnore: regenere com `harness ci` ao mudá-las.", "        run: |", ...lines.map((l) => (l ? `          ${l}` : ""))].join("\n");
}

const gateStep = (g) => `      - name: ${g.name[0].toUpperCase()}${g.name.slice(1)}\n        run: ${g.display ?? g.cmd.join(" ")}`;

/** `pm run <script>` e `pm exec <bin>` da config viram o comando do gerenciador (o `pm` não existe no runner). */
export function translate(pm, cmd) {
  return cmd.replace(/(^|[\s;&|(])pm (run|exec) (\S+)/g, (_, pre, verb, x) => pre + (verb === "run" ? runCmd(pm, x) : execCmd(pm, x)).join(" "));
}

/** Passo de um comando da config: `a && b` ou várias linhas viram bloco (`run: |`). */
function cmdStep(pm, cmd) {
  const lines = translate(pm, cmd).split(/\s*&&\s*|\n/).map((s) => s.trim()).filter(Boolean);
  if (lines.length === 1 && !/(^[[{'"*&!|>%@`])|:\s|\s#/.test(lines[0])) return `      - run: ${lines[0]}`;
  return ["      - run: |", ...lines.map((l) => `          ${l}`)].join("\n");
}

function job(id, { title, runsOn, needs, timeout, workdir, services, env, comment = [], steps }) {
  return [
    `  ${id}:`,
    `    name: ${title}`,
    ...(needs ? [`    needs: ${needs}`] : []),
    ...comment.map((c) => `    # ${c}`),
    `    runs-on: ${runsOn}`,
    `    timeout-minutes: ${timeout}`,
    ...(workdir && workdir !== "." ? ["    defaults:", "      run:", `        working-directory: ${workdir}`] : []),
    ...(services ? renderServices(services) : []),
    ...(env && Object.keys(env).length ? ["    env:", ...Object.entries(env).map(([k, v]) => `      ${k}: ${q(v)}`)] : []),
    "    steps:",
    ...steps,
  ];
}

function renderServices(services) {
  const out = ["    services:"];
  for (const [name, s] of Object.entries(services)) {
    if (!s?.image) throw new Error(`ci.services.${name}: falta image`);
    out.push(`      ${name}:`, `        image: ${s.image}`);
    if (s.env && Object.keys(s.env).length) out.push("        env:", ...Object.entries(s.env).map(([k, v]) => `          ${k}: ${q(v)}`));
    if (s.ports?.length) out.push("        ports:", ...s.ports.map((p) => `          - ${q(p)}`));
    if (s.health) {
      out.push(
        "        options: >-",
        `          --health-cmd "${String(s.health).replace(/"/g, '\\"')}"`,
        "          --health-interval 5s --health-timeout 3s --health-retries 10",
      );
    }
  }
  return out;
}

const trivySteps = () => [
  "      - name: Trivy (config)",
  `        uses: ${uses("aquasecurity/trivy-action")}`,
  "        with:",
  "          scan-type: config",
  "          exit-code: '1'",
  "          severity: CRITICAL,HIGH",
  "      - name: Trivy (fs)",
  `        uses: ${uses("aquasecurity/trivy-action")}`,
  "        with:",
  "          scan-type: fs",
  "          scanners: vuln,secret",
  "          exit-code: '1'",
  "          severity: CRITICAL,HIGH",
  "          ignore-unfixed: true",
];

/**
 * @param {{ pm: {name, version}, gates: {name, cmd: string[], display?: string}[], branches: {integration, production},
 *   node?: number, nodeVersionFile?: string|null, workdir?: string, bunVersionFile?: string|null, auditIgnore?: object[],
 *   ci?: { services?: object, env?: object, qualityEnv?: object, test?: string[], preSteps?: string[], trivy?: boolean } }} o
 */
export function renderCi(input) {
  // Gate só de aviso não reprova, então não vira passo de CI.
  const o = { ...input, gates: input.gates.filter((g) => !g.warnOnly) };
  const prBranches = [o.branches.integration, o.branches.production].filter(Boolean);
  // Push só na integração: na produção o merge dispara o release.yml. Repo de branch única fica com a produção.
  const pushBranch = o.branches.integration ?? o.branches.production;
  const lines = [
    "# Gerado por `harness ci` (agent-harness). Roda os mesmos gates do `gates` local.",
    "name: CI",
    "",
    "on:",
    "  pull_request:",
    `    branches: [${prBranches.join(", ")}]`,
    PATHS_IGNORE,
    "  push:",
    `    branches: [${pushBranch}]`,
    PATHS_IGNORE,
    "  workflow_dispatch:",
    "",
    "permissions:",
    "  contents: read",
    "",
    "concurrency:",
    "  group: ci-${{ github.ref }}",
    "  cancel-in-progress: true",
    "",
    "# Runner: com a variável de repo CI_RUNNER (ex.: o label de um runner self-hosted),",
    "# todos os jobs rodam nele; sem ela, no ubuntu-latest. O self-hosted precisa de Docker",
    "# para o job com `services:`. No self-hosted o cache do setup-node fica desligado.",
    "jobs:",
    ...(o.ci ? stages(o) : gatesJob(o)),
    "",
  ];
  return lines.join("\n");
}

/** Runner de todo job gerado (CI e release): o self-hosted de CI_RUNNER, se houver; senão o hospedado. */
export const RUNNER = "${{ vars.CI_RUNNER || 'ubuntu-latest' }}";

function gatesJob(o) {
  return job("gates", {
    title: "Gates",
    runsOn: RUNNER,
    timeout: 20,
    workdir: o.workdir,
    steps: [
      ...checkout(),
      ...setupSteps(o),
      ...install(o),
      auditStep(o),
      ...o.gates.map(gateStep),
    ],
  });
}

/** Acrescenta `env:` a um passo já renderizado (gateStep ou cmdStep). A ordem das chaves do passo não importa. */
function withEnv(step, env) {
  if (!env || !Object.keys(env).length) return step;
  return [step, "        env:", ...Object.entries(env).map(([k, v]) => `          ${k}: ${q(v)}`)].join("\n");
}

/**
 * Com a chave `ci`: um job só, na ordem security → quality → test (do mais barato ao mais caro; a
 * primeira falha para o resto). Jobs encadeados por `needs` voltavam para a fila e repetiam o
 * install a cada estágio, e com 1 ou 2 runners self-hosted a fila é o custo (ADR 0007).
 * O isolamento de env fica nos passos: `ci.qualityEnv` só nos gates e `ci.env` só nos testes.
 */
function stages(o) {
  const ci = o.ci;
  const services = ci.services && Object.keys(ci.services).length ? ci.services : null;
  if (!services && ci.test?.length) throw new Error("ci.test só vale com ci.services (sem serviços, o gate test roda junto dos outros gates)");
  const testGate = o.gates.find((g) => g.name === "test");
  const testCmds = ci.test?.length ? ci.test : testGate ? [testGate.display ?? testGate.cmd.join(" ")] : [];
  if (services && !testCmds.length) throw new Error("ci.services sem comando de teste: declare ci.test ou um script de teste (gate test)");
  // O gate `security` do projeto (ex.: security:check) substitui o audit padrão.
  const security = o.gates.find((g) => g.name === "security");
  const quality = o.gates.filter((g) => g.name !== "security" && !(services && g.name === "test"));

  return job("gates", {
    title: "Gates",
    comment: services ? ["`services:` exige Docker no runner. O job roda fora de container: os serviços ficam em localhost, nas portas publicadas."] : [],
    runsOn: RUNNER,
    timeout: services ? 40 : 30,
    workdir: o.workdir,
    services,
    steps: [
      ...checkout(),
      ...setupSteps(o),
      ...install(o),
      security ? gateStep(security) : auditStep(o),
      ...(ci.trivy ? trivySteps() : []),
      ...(ci.preSteps ?? []).map((c) => withEnv(cmdStep(o.pm, c), ci.qualityEnv)),
      ...quality.map((g) => withEnv(gateStep(g), ci.qualityEnv)),
      ...(services ? testCmds.map((c) => withEnv(cmdStep(o.pm, c), ci.env)) : []),
    ],
  });
}

export function ciPath() {
  return ".github/workflows/ci.yml";
}

/** Gates de infra que se aplicam ao repo (com `gates.steps`, só os listados), na ordem de INFRA_ORDER. */
export function infraChecks(dir, steps) {
  const wanted = steps ? INFRA_ORDER.filter((n) => steps.includes(n)) : INFRA_ORDER;
  // secrets sempre se aplica; num repo sem nada de infra, ele sozinho não justifica o CI.
  const found = wanted.filter((n) => detectInfraGate(n, dir, { bin: () => true })?.gate);
  return found.some((n) => n !== "secrets") ? found : [];
}

/**
 * CI de repositório de infraestrutura (sem package.json): os mesmos gates do `infra-check` local
 * (`secrets`, `shell`, `compose`, `ansible`, `actions`), com as ferramentas pinadas em INFRA_TOOLS.
 * Só entram os gates que se aplicam ao repo (lista `checks`, na ordem de INFRA_ORDER).
 * @param {{ branches: {integration, production}, checks: string[] }} o
 */
export function renderInfraCi(o) {
  const prBranches = [o.branches.integration, o.branches.production].filter(Boolean);
  const pushBranch = o.branches.integration ?? o.branches.production;
  const has = (c) => o.checks.includes(c);
  const venv = has("ansible") || has("actions") || has("shell");
  const block = (name, lines, env) => [
    `      - name: ${name}`,
    ...(env ? ["        env:", ...Object.entries(env).map(([k, v]) => `          ${k}: ${v}`)] : []),
    "        run: |",
    ...lines.map((l) => `          ${l}`),
  ].join("\n");
  const steps = [
    ...checkout(),
    ...(venv
      ? [block("Ferramentas", [
          'python3 -m venv "$RUNNER_TEMP/infra-venv"',
          `"$RUNNER_TEMP/infra-venv/bin/pip" install --quiet ${INFRA_TOOLS.pip.join(" ")}`,
          'echo "$RUNNER_TEMP/infra-venv/bin" >> "$GITHUB_PATH"',
        ])]
      : []),
    ...(has("secrets")
      ? [block("Secrets", [`docker run --rm -v "$PWD:/repo" ${INFRA_TOOLS.gitleaksImage} detect --no-git --source /repo --redact --no-banner --exit-code 1`])]
      : []),
    ...(has("shell")
      ? [block("Shell", [
          "files=$(git ls-files | while read -r f; do",
          "  case \"$f\" in *.sh|*.bash) echo \"$f\";; */*.*|*.*) ;; *) head -1 \"$f\" 2>/dev/null | grep -Eq '^#!.*\\b(ba|da|k|z)?sh\\b' && echo \"$f\";; esac",
          "done)",
          "[ -z \"$files\" ] || echo \"$files\" | xargs shellcheck -x --source-path=SCRIPTDIR --severity=warning",
        ])]
      : []),
    ...(has("compose")
      ? [block("Compose", [
          "git ls-files | grep -E '(^|/)(docker-)?compose(\\.[A-Za-z0-9_-]+)?\\.ya?ml$' | while read -r f; do",
          "  d=$(dirname \"$f\"); set -- -f \"$(basename \"$f\")\"",
          "  if [ ! -f \"$d/.env\" ] && [ -f \"$d/.env.example\" ]; then set -- \"$@\" --env-file .env.example; fi",
          "  (cd \"$d\" && docker compose \"$@\" config --quiet) || exit 1",
          "done",
        ])]
      : []),
    ...(has("ansible")
      ? [block("Ansible", [
          "[ ! -f requirements.yml ] || ansible-galaxy collection install -r requirements.yml",
          'printf "stub-sem-segredo\\n" > "$RUNNER_TEMP/vault-pass"',
          "ansible-lint --nocolor",
          "for p in $(git ls-files 'playbooks/*.yml' 'playbooks/*.yaml'); do ansible-playbook \"$p\" --syntax-check; done",
          "for i in $(git ls-files 'inventory/*/hosts.yml' 'inventory/*/hosts.yaml' 'inventory/*/hosts.ini' | xargs -r -n1 dirname); do ansible-inventory -i \"$i\" --list > /dev/null; done",
        ], { ANSIBLE_VAULT_PASSWORD_FILE: "${{ runner.temp }}/vault-pass" })]
      : []),
    ...(has("actions") ? [block("Actions", ["actionlint"])] : []),
  ];
  return [
    "# Gerado por `harness ci` (agent-harness). Repo de infraestrutura: os mesmos gates do `gates` local",
    "# (secrets, shell, compose, ansible, actions), com as ferramentas pinadas no harness.",
    "name: CI",
    "",
    "on:",
    "  pull_request:",
    `    branches: [${prBranches.join(", ")}]`,
    PATHS_IGNORE,
    "  push:",
    `    branches: [${pushBranch}]`,
    PATHS_IGNORE,
    "  workflow_dispatch:",
    "",
    "permissions:",
    "  contents: read",
    "",
    "concurrency:",
    "  group: ci-${{ github.ref }}",
    "  cancel-in-progress: true",
    "",
    "# Runner: com a variável de repo CI_RUNNER, no self-hosted (precisa de Docker e python3-venv); sem ela, no ubuntu-latest.",
    "jobs:",
    ...job("gates", { title: "Gates", runsOn: RUNNER, timeout: 20, steps }),
    "",
  ].join("\n");
}

// Gera o workflow de CI (GitHub Actions) rodando os mesmos gates do projeto.
import { auditCmd, installCmd } from "../../plugins/flow/scripts/lib/pm.mjs";
import { uses } from "./actions.mjs";

const setup = {
  npm: (node) => [
    `      - uses: ${uses("actions/setup-node")}`,
    "        with:",
    `          node-version: ${node}`,
    "          cache: ${{ vars.CI_RUNNER == '' && 'npm' || '' }}",
    "          package-manager-cache: ${{ vars.CI_RUNNER == '' }}",
  ],
  pnpm: (node) => [
    `      - uses: ${uses("pnpm/action-setup")}`,
    `      - uses: ${uses("actions/setup-node")}`,
    "        with:",
    `          node-version: ${node}`,
    "          cache: ${{ vars.CI_RUNNER == '' && 'pnpm' || '' }}",
    "          package-manager-cache: ${{ vars.CI_RUNNER == '' }}",
  ],
  yarn: (node) => [
    "      - run: corepack enable",
    `      - uses: ${uses("actions/setup-node")}`,
    "        with:",
    `          node-version: ${node}`,
    "          cache: ${{ vars.CI_RUNNER == '' && 'yarn' || '' }}",
    "          package-manager-cache: ${{ vars.CI_RUNNER == '' }}",
  ],
  bun: (_, o) => [`      - uses: ${uses("oven-sh/setup-bun")}`, "        with:", `          bun-version-file: ${o.bunVersionFile ?? "package.json"}`],
};

/**
 * @param {{ pm: {name, version}, gates: {name, cmd: string[]}[], branches: {integration, production}, node?: number, workdir?: string, bunVersionFile?: string|null }} o
 */
export function renderCi(o) {
  const node = o.node ?? 22;
  const branches = [o.branches.integration, o.branches.production].filter(Boolean);
  const lines = [
    "# Gerado por `harness ci` (agent-harness). Roda os mesmos gates do `gates` local.",
    "name: CI",
    "",
    "on:",
    "  pull_request:",
    `    branches: [${branches.join(", ")}]`,
    "    paths-ignore: ['**.md', '.claude/**', '.cursor/**', '.harness/**', 'AGENTS.md', 'CLAUDE.md']",
    "  push:",
    `    branches: [${branches.join(", ")}]`,
    "    paths-ignore: ['**.md', '.claude/**', '.cursor/**', '.harness/**', 'AGENTS.md', 'CLAUDE.md']",
    "",
    "concurrency:",
    "  group: ci-${{ github.ref }}",
    "  cancel-in-progress: true",
    "",
    "# Runner: com a variável de repo CI_RUNNER (ex.: o label de um runner self-hosted),",
    "# o job roda nele; sem ela, no ubuntu-latest. Job que precisa de Docker (`services:`,",
    "# `docker run`) fica no hospedado. No self-hosted o cache do setup-node fica desligado.",
    "jobs:",
    "  gates:",
    "    name: Gates",
    "    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}",
    ...(o.workdir && o.workdir !== "." ? ["    defaults:", "      run:", `        working-directory: ${o.workdir}`] : []),
    "    steps:",
    `      - uses: ${uses("actions/checkout")}`,
    ...setup[o.pm.name](node, o),
    `      - name: Install\n        run: ${installCmd(o.pm).join(" ")}`,
    `      - name: Audit\n        run: ${auditCmd(o.pm).join(" ")}`,
    ...o.gates.map((g) => `      - name: ${g.name[0].toUpperCase()}${g.name.slice(1)}\n        run: ${g.display ?? g.cmd.join(" ")}`),
    "",
  ];
  return lines.join("\n");
}

export function ciPath() {
  return ".github/workflows/ci.yml";
}

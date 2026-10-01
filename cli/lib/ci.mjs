// Gera o workflow de CI (GitHub Actions ou Gitea Actions) rodando os mesmos gates do projeto.
import { auditCmd, installCmd } from "../../plugins/flow/scripts/lib/pm.mjs";

const setup = {
  npm: (node) => [
    "      - uses: actions/setup-node@v5",
    "        with:",
    `          node-version: ${node}`,
    "          cache: npm",
  ],
  pnpm: (node) => [
    "      - uses: pnpm/action-setup@v4",
    "      - uses: actions/setup-node@v5",
    "        with:",
    `          node-version: ${node}`,
    "          cache: pnpm",
  ],
  yarn: (node) => [
    "      - run: corepack enable",
    "      - uses: actions/setup-node@v5",
    "        with:",
    `          node-version: ${node}`,
    "          cache: yarn",
  ],
  bun: () => ["      - uses: oven-sh/setup-bun@v2", "        with:", "          bun-version-file: package.json"],
};

/**
 * @param {{ forge: "github"|"gitea", pm: {name, version}, gates: {name, cmd: string[]}[], branches: {integration, production}, node?: number, workdir?: string }} o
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
    `  group: ci-\${{ ${o.forge === "gitea" ? "gitea" : "github"}.ref }}`,
    "  cancel-in-progress: true",
    "",
    "jobs:",
    "  gates:",
    "    name: Gates",
    "    runs-on: ubuntu-latest",
    ...(o.workdir && o.workdir !== "." ? ["    defaults:", "      run:", `        working-directory: ${o.workdir}`] : []),
    "    steps:",
    "      - uses: actions/checkout@v5",
    ...setup[o.pm.name](node),
    `      - name: Install\n        run: ${installCmd(o.pm).join(" ")}`,
    `      - name: Audit\n        run: ${auditCmd(o.pm).join(" ")}`,
    ...o.gates.map((g) => `      - name: ${g.name[0].toUpperCase()}${g.name.slice(1)}\n        run: ${g.display ?? g.cmd.join(" ")}`),
    "",
  ];
  return lines.join("\n");
}

export function ciPath(forge) {
  return forge === "gitea" ? ".gitea/workflows/ci.yml" : ".github/workflows/ci.yml";
}

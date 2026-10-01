// Gera a configuração do bot de dependências (Dependabot no GitHub, Renovate no Gitea) a partir da
// política central do harness (plugins/qa/skills/deps-update/references/policy.md) e do .harness/config.json.

export const DEPS_DEFAULTS = {
  bot: null, // null = dependabot no GitHub, renovate no Gitea
  day: "monday",
  cooldownDays: 7,
  limits: { packages: 8, actions: 5 },
  // Formatadores reescrevem código: chegam em PR próprio, com o reformat no mesmo PR.
  ownPr: ["prettier", "eslint-plugin-prettier"],
  // Majors ignorados de forma permanente ou até uma migração: { name, reason, issue }.
  ignoreMajors: [{ name: "@types/node", reason: "acompanha o runtime do projeto (.nvmrc), não a última major", issue: null }],
  directory: "/",
};

const ECOSYSTEM = { npm: "npm", pnpm: "npm", yarn: "npm", bun: "bun" };
const q = (s) => `'${String(s).replaceAll("'", "''")}'`;

export function resolveDeps(cfg = {}) {
  return { ...DEPS_DEFAULTS, ...cfg, limits: { ...DEPS_DEFAULTS.limits, ...(cfg.limits ?? {}) } };
}

/** .github/dependabot.yml */
export function renderDependabot({ deps, pm, target, hasActions }) {
  const d = resolveDeps(deps);
  const eco = ECOSYSTEM[pm] ?? "npm";
  const lines = [
    "# Gerado por `harness deps` (agent-harness). Política: plugins/qa/skills/deps-update/references/policy.md.",
    "# Ajuste em .harness/config.json → deps e rode `harness deps --yes` de novo; não edite à mão.",
    "# O Dependabot lê este arquivo só da branch padrão do repo. Sem auto-merge: triagem com qa:deps-update.",
    "",
    "version: 2",
    "updates:",
    `  - package-ecosystem: ${q(eco)}`,
    `    directory: ${q(d.directory)}`,
    `    target-branch: ${q(target)}`,
    "    schedule:",
    "      interval: 'weekly'",
    `      day: ${q(d.day)}`,
    `    open-pull-requests-limit: ${d.limits.packages}`,
    "    labels:",
    "      - 'dependencies'",
    "    commit-message:",
    "      prefix: 'chore(deps)'",
    "    cooldown:",
    `      default-days: ${d.cooldownDays}`,
    "    groups:",
    "      patch-minor:",
    "        applies-to: version-updates",
    "        update-types:",
    "          - 'patch'",
    "          - 'minor'",
  ];
  if (d.ownPr.length) {
    lines.push("        exclude-patterns:", ...d.ownPr.map((p) => `          - ${q(p)}`));
  }
  if (d.ignoreMajors.length) {
    lines.push("    ignore:");
    for (const i of d.ignoreMajors) {
      // O motivo costuma já começar pelo nome do pacote ("dotenv 18: …"); não repetir.
      const label = i.reason.toLowerCase().startsWith(i.name.toLowerCase()) ? i.reason : `${i.name}: ${i.reason}`;
      lines.push(`      # ${label}${i.issue && !i.reason.includes(i.issue) ? ` ${i.issue}` : ""}`);
      lines.push(`      - dependency-name: ${q(i.name)}`, "        update-types:", "          - 'version-update:semver-major'");
    }
  }
  if (hasActions) {
    lines.push(
      "",
      "  # Actions dos workflows. Major de action é atualizado à mão (política, regra 5).",
      "  - package-ecosystem: 'github-actions'",
      "    directory: '/'",
      `    target-branch: ${q(target)}`,
      "    schedule:",
      "      interval: 'weekly'",
      `      day: ${q(d.day)}`,
      `    open-pull-requests-limit: ${d.limits.actions}`,
      "    labels:",
      "      - 'dependencies'",
      "    commit-message:",
      "      prefix: 'chore(ci)'",
      "    cooldown:",
      `      default-days: ${d.cooldownDays}`,
      "    groups:",
      "      actions-patch-minor:",
      "        applies-to: version-updates",
      "        update-types:",
      "          - 'patch'",
      "          - 'minor'",
    );
  }
  return lines.join("\n") + "\n";
}

/** renovate.json (Gitea, ou GitHub com deps.bot = "renovate") */
export function renderRenovate({ deps, target, forge }) {
  const d = resolveDeps(deps);
  const rules = [
    {
      description: "patch e minor agrupados num PR semanal (formatadores ficam de fora)",
      matchManagers: ["npm", "bun"],
      matchUpdateTypes: ["minor", "patch"],
      matchPackageNames: ["*", ...d.ownPr.map((p) => `!${p}`)],
      groupName: "patch-minor",
    },
    {
      description: "major é migração: só com aprovação no Dependency Dashboard (política, regra 4)",
      matchUpdateTypes: ["major"],
      dependencyDashboardApproval: true,
    },
    ...d.ignoreMajors.map((i) => ({
      description: `${i.name}: ${i.reason}${i.issue ? ` (${i.issue})` : ""}`,
      matchPackageNames: [i.name],
      matchUpdateTypes: ["major"],
      enabled: false,
    })),
    {
      description: "actions dos workflows: patch e minor agrupados, commit chore(ci)",
      matchManagers: ["github-actions"],
      matchUpdateTypes: ["minor", "patch"],
      groupName: "actions-patch-minor",
      semanticCommitScope: "ci",
    },
  ];
  const config = {
    $schema: "https://docs.renovatebot.com/renovate-schema.json",
    description: "Gerado por `harness deps` (agent-harness). Ajuste em .harness/config.json → deps; não edite à mão.",
    extends: ["config:recommended", ":dependencyDashboard"],
    baseBranches: [target],
    schedule: [`* 0-6 * * ${{ sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 }[d.day] ?? 1}`],
    timezone: "America/Sao_Paulo",
    minimumReleaseAge: `${d.cooldownDays} days`,
    prConcurrentLimit: d.limits.packages,
    labels: ["dependencies"],
    semanticCommits: "enabled",
    semanticCommitType: "chore",
    semanticCommitScope: "deps",
    automerge: false,
    rangeStrategy: "bump",
    vulnerabilityAlerts: { enabled: true, labels: ["security"], minimumReleaseAge: null },
    ...(forge === "gitea" ? { "github-actions": { managerFilePatterns: ["/^\\.gitea/workflows/[^/]+\\.ya?ml$/", "/^\\.github/workflows/[^/]+\\.ya?ml$/"] } } : {}),
    packageRules: rules,
  };
  return JSON.stringify(config, null, 2) + "\n";
}

export function depsPath(bot) {
  return bot === "renovate" ? "renovate.json" : ".github/dependabot.yml";
}

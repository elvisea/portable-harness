// Gera a configuração do bot de dependências (Dependabot por padrão, Renovate opcional) a partir da
// política central do harness (plugins/qa/skills/deps-update/references/policy.md) e do .harness/config.json.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { discoverWorkspaces } from "../../plugins/monorepo/scripts/lib/discover.mjs";
import { formatJson } from "./json.mjs";

export const DEPS_DEFAULTS = {
  bot: null, // null = dependabot; "renovate" se o repo usar o app do Renovate
  day: "monday",
  cooldownDays: 7,
  limits: { packages: 8, actions: 5, docker: 5 },
  // Formatadores reescrevem código: chegam em PR próprio, com o reformat no mesmo PR.
  ownPr: ["prettier", "eslint-plugin-prettier"],
  // Majors ignorados de forma permanente ou até uma migração: { name, reason, issue, updateTypes? }.
  // updateTypes (padrão ["major"]) estende o ignore a minor e patch: pacote 0.x em Experimentar, em que a minor
  // (e, em 0.0.x, o patch) pode quebrar a API (qa:deps-update → references/adoption.md).
  ignoreMajors: [{ name: "@types/node", reason: "acompanha o runtime do projeto (.nvmrc), não a última major", issue: null }],
  directory: "/",
  // Imagens base dos Dockerfiles: null = descobre as pastas com Dockerfile; false desliga; lista = pastas explícitas.
  docker: null,
};

// Imagens de runtime: major é migração de plataforma (references/major-migration.md), nunca PR do bot.
export const RUNTIME_IMAGES = ["node", "oven/bun"];
const RUNTIME_REASON = "major do runtime é migração de plataforma (qa:deps-update → references/major-migration.md)";

// Nomes que o Dependabot e o Renovate tratam como Dockerfile: Dockerfile, Dockerfile.<x>, <x>.Dockerfile.
const DOCKERFILE = /^(?:dockerfile(?:\..+)?|.+\.dockerfile)$/i;

function filesIn(abs) {
  try {
    return readdirSync(abs, { withFileTypes: true }).filter((e) => e.isFile() && DOCKERFILE.test(e.name)).map((e) => e.name);
  } catch {
    return [];
  }
}

function childDirs(root, rel) {
  try {
    return readdirSync(join(root, rel), { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => `${rel}/${e.name}`);
  } catch {
    return [];
  }
}

/**
 * Dockerfiles do projeto: a raiz, cada workspace (pnpm-workspace.yaml ou `workspaces` do package.json) e as
 * pastas diretas de `apps/` e `packages/` (que valem mesmo sem config de workspace). Devolve [{ dir, files }], com
 * `dir` relativo à raiz ("" = raiz), em ordem.
 */
export function findDockerfiles(root) {
  let workspaces = [];
  try {
    workspaces = discoverWorkspaces(root).workspaces.map((w) => w.dir);
  } catch {
    // package.json ou pnpm-workspace.yaml ilegível: segue só com as pastas convencionais
  }
  const dirs = new Set(["", ...workspaces, ...childDirs(root, "apps"), ...childDirs(root, "packages")]);
  return [...dirs]
    .sort()
    .map((dir) => ({ dir, files: filesIn(join(root, dir)) }))
    .filter((d) => d.files.length);
}

/** Pastas do ecossistema docker no formato do Dependabot ("/", "/apps/api"), conforme deps.docker. */
export function dockerDirectories(root, deps = {}) {
  const cfg = resolveDeps(deps).docker;
  if (cfg === false) return [];
  if (Array.isArray(cfg)) return cfg.map((d) => `/${String(d).replace(/^\.?\/*/, "").replace(/\/+$/, "")}`);
  return findDockerfiles(root).map((d) => `/${d.dir}`);
}

const ECOSYSTEM = { npm: "npm", pnpm: "npm", yarn: "npm", bun: "bun" };
// Aspas duplas, como o formatador de YAML do Biome (2.6) deixa: o arquivo gerado passa no `biome ci`.
const q = (s) => JSON.stringify(String(s));
const UPDATE_TYPES = ["major", "minor", "patch"];
/** Avisos para valor de `updateTypes` fora de major, minor e patch em deps.ignoreMajors (string única é aceita). */
export function invalidUpdateTypes(deps = {}) {
  const out = [];
  (deps.ignoreMajors ?? []).forEach((i, n) => {
    if (i?.updateTypes === undefined) return;
    // String única ("minor") vale como lista de um item; só o valor fora do enum vira aviso.
    const bad = [i.updateTypes].flat().filter((t) => !UPDATE_TYPES.includes(t));
    if (bad.length) out.push(`deps.ignoreMajors[${n}] (${i.name}): updateTypes com valor inválido ${bad.map((t) => JSON.stringify(t)).join(", ")}; use "major", "minor" ou "patch" (o inválido é ignorado)`);
  });
  return out;
}
/** Escreve os avisos de `invalidUpdateTypes` e devolve `deps` sem mudança (para o `harness deps`). */
export function warnDeps(deps = {}, write = (m) => process.stderr.write(m)) {
  for (const w of invalidUpdateTypes(deps)) write(`aviso: ${w}\n`);
  return deps;
}
/** Tipos de atualização ignorados de uma entrada de deps.ignoreMajors, na ordem major → patch. */
export const ignoredTypes = (i) => {
  const set = new Set([i.updateTypes ?? []].flat().filter((t) => UPDATE_TYPES.includes(t)));
  set.add("major");
  return UPDATE_TYPES.filter((t) => set.has(t));
};

export function resolveDeps(cfg = {}) {
  return { ...DEPS_DEFAULTS, ...cfg, limits: { ...DEPS_DEFAULTS.limits, ...(cfg.limits ?? {}) } };
}

/** .github/dependabot.yml */
export function renderDependabot({ deps, pm, target, hasActions, dockerDirs = [] }) {
  // Sem target (repo de branch única): sem target-branch, o Dependabot segue a branch padrão do repo,
  // e um projeto que depois troca a padrão para a develop não abre PR na main (#331).
  const branchLine = target ? [`    target-branch: ${q(target)}`] : [];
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
    ...branchLine,
    "    schedule:",
    '      interval: "weekly"',
    `      day: ${q(d.day)}`,
    `    open-pull-requests-limit: ${d.limits.packages}`,
    "    labels:",
    '      - "dependencies"',
    "    commit-message:",
    '      prefix: "chore(deps)"',
    "    cooldown:",
    `      default-days: ${d.cooldownDays}`,
    "    groups:",
    "      patch-minor:",
    "        applies-to: version-updates",
    "        update-types:",
    '          - "patch"',
    '          - "minor"',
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
      lines.push(`      - dependency-name: ${q(i.name)}`, "        update-types:", ...ignoredTypes(i).map((t) => `          - "version-update:semver-${t}"`));
    }
  }
  if (hasActions) {
    lines.push(
      "",
      "  # Actions dos workflows. Major de action é atualizado à mão (política, regra 5).",
      '  - package-ecosystem: "github-actions"',
      '    directory: "/"',
      ...branchLine,
      "    schedule:",
      '      interval: "weekly"',
      `      day: ${q(d.day)}`,
      `    open-pull-requests-limit: ${d.limits.actions}`,
      "    labels:",
      '      - "dependencies"',
      "    commit-message:",
      '      prefix: "chore(ci)"',
      "    cooldown:",
      `      default-days: ${d.cooldownDays}`,
      "    groups:",
      "      actions-patch-minor:",
      "        applies-to: version-updates",
      "        update-types:",
      '          - "patch"',
      '          - "minor"',
    );
  }
  if (dockerDirs.length) {
    lines.push(
      "",
      "  # Imagens base dos Dockerfiles: patch do Node chega por aqui (política, \"Runtime e imagem base\").",
      '  - package-ecosystem: "docker"',
      ...(dockerDirs.length === 1 ? [`    directory: ${q(dockerDirs[0])}`] : ["    directories:", ...dockerDirs.map((dir) => `      - ${q(dir)}`)]),
      ...branchLine,
      "    schedule:",
      '      interval: "weekly"',
      `      day: ${q(d.day)}`,
      `    open-pull-requests-limit: ${d.limits.docker}`,
      "    labels:",
      '      - "dependencies"',
      "    commit-message:",
      '      prefix: "chore(deps)"',
      "    cooldown:",
      `      default-days: ${d.cooldownDays}`,
      "    groups:",
      "      docker-patch-minor:",
      "        applies-to: version-updates",
      "        update-types:",
      '          - "patch"',
      '          - "minor"',
      "    ignore:",
      `      # ${RUNTIME_REASON}`,
      ...RUNTIME_IMAGES.flatMap((name) => [`      - dependency-name: ${q(name)}`, "        update-types:", '          - "version-update:semver-major"']),
    );
  }
  return lines.join("\n") + "\n";
}

/** renovate.json (com deps.bot = "renovate") */
export function renderRenovate({ deps, target, style = 80 }) {
  const d = resolveDeps(deps);
  // O manager dockerfile vem no config:recommended e acha os Dockerfiles sozinho; deps.docker = false o desliga.
  const docker = d.docker !== false;
  const rules = [
    {
      description: "patch e minor agrupados num PR semanal (formatadores ficam de fora)",
      matchManagers: docker ? ["npm", "bun", "dockerfile"] : ["npm", "bun"],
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
      matchUpdateTypes: ignoredTypes(i),
      enabled: false,
    })),
    docker
      ? { description: `imagens de runtime: ${RUNTIME_REASON}`, matchManagers: ["dockerfile"], matchPackageNames: RUNTIME_IMAGES, matchUpdateTypes: ["major"], enabled: false }
      : { description: "imagens base fora do bot (deps.docker = false)", matchManagers: ["dockerfile"], enabled: false },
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
    ...(target ? { baseBranches: [target] } : {}),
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
    packageRules: rules,
  };
  return formatJson(config, style);
}

export function depsPath(bot) {
  return bot === "renovate" ? "renovate.json" : ".github/dependabot.yml";
}

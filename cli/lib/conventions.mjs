// Regras canônicas com verificação barata: diz se o projeto adota cada uma e o que falta. Os projetos criados antes
// de uma regra não ficam sabendo dela pelo plugin. Só avisa: `conventions.ignore` no config cala as que não se aplicam.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { stripJsonc } from "./json.mjs";

// Pasta no lugar do arquivo vale como ausente: checagem opcional não derruba o doctor nem o sync.
function readText(f) {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
}

function parse(text) {
  try {
    return JSON.parse(stripJsonc(text));
  } catch {
    return null;
  }
}

/** Pastas de app: a raiz e cada `apps/*` com package.json. */
function appDirs(root) {
  const dirs = [root];
  try {
    for (const n of readdirSync(join(root, "apps"))) dirs.push(join(root, "apps", n));
  } catch {
    // sem apps/, ou apps é arquivo: só a raiz
  }
  return dirs.filter((d) => existsSync(join(d, "package.json")));
}

function hasDep(dir, dep) {
  const p = parse(readText(join(dir, "package.json")) ?? "{}");
  return Boolean(p?.dependencies?.[dep] ?? p?.devDependencies?.[dep]);
}

const componentsOf = (dir) => [join(dir, "components"), join(dir, "src/components")];
const on = (cfg) => (cfg?.mode ?? "off") !== "off" || Object.values(cfg?.rules ?? {}).some((v) => v !== "off");
const levels = ["atoms", "molecules", "organisms"];

/** Regra no biome.json, na raiz do arquivo ou em `overrides`, em nível diferente de off. Valor pode ser string ou { level }. */
function biomeRuleOn(biome, rule) {
  return [biome, ...[biome.overrides].flat()].some((b) => {
    const v = b?.linter?.rules?.complexity?.[rule];
    const level = typeof v === "string" ? v : v?.level;
    return level !== undefined && level !== "off";
  });
}

const eslintOf = (dir) => ["eslint.config.mjs", "eslint.config.js", "eslint.config.cjs", "eslint.config.ts", "eslint.config.mts"].map((f) => readText(join(dir, f))).find(Boolean) ?? null;

export function checkConventions(root, config = {}) {
  const apps = appDirs(root);
  const next = apps.filter((d) => hasDep(d, "next"));
  const nest = apps.filter((d) => hasDep(d, "@nestjs/core"));
  const biomes = [root, ...apps.filter((d) => d !== root)].flatMap((d) => ["biome.json", "biome.jsonc"].map((f) => readText(join(d, f)))).filter(Boolean).map(parse);
  // Biome presente com JSON inválido não dá para verificar: nem regra de Biome, nem de ESLint.
  const biomeOk = biomes.length > 0 && biomes.every(Boolean);
  const eslints = next.map((d) => eslintOf(d) ?? eslintOf(root)).filter(Boolean);
  const reference = config.stack?.reference?.["next-feature"];
  const out = [];
  const add = (id, since, rule, adopted, fix) => out.push({ id, since, rule, adopted, fix });

  if (next.length && biomeOk) add("biome-levels", "monorepo 0.2", "fronteiras por nível atômico no Biome", /components\/organisms/.test(JSON.stringify(biomes)), "overrides de monorepo:biome → references/layers.md");
  if (biomeOk) {
    const adopted = ["noExcessiveCognitiveComplexity", "noExcessiveLinesPerFunction"].every((r) => biomes.some((b) => biomeRuleOn(b, r)));
    add("biome-complexity", "monorepo 0.3.0", "limites de complexidade por função no Biome", adopted, "entre com warn e suba para error (monorepo:biome → references/config.md)");
  }
  if (eslints.length && !biomes.length) add("eslint-limits", "stack 0.14.0", "limites por função no ESLint", eslints.every((t) => /nextLimits|max-lines-per-function/.test(t)), "nextLimits({ level: \"warn\" }) do template next-layers.mjs");
  if (next.length) {
    const adopted = next.every((d) => componentsOf(d).some((c) => existsSync(join(c, "templates"))));
    add("next-templates", "stack 0.11", "página montada por components/templates", adopted, "crie PageTemplate (stack:nextjs → references/architecture.md §5)");
    add("architecture-next", "flow 0.27.0", "gate architecture com as regras do Next", on(config.architecture?.next), 'architecture.next: { "mode": "warn" } no .harness/config.json (/flow:gates)');
  }
  if (next.length && reference && existsSync(join(root, reference))) {
    const adopted = levels.some((l) => existsSync(join(root, reference, "components", l)));
    add("next-reference-levels", "stack 0.12.0", "referência do Next com níveis atômicos", adopted, `${reference} é copiada pelo scaffold: migre-a para components/{atoms,molecules,organisms} ou troque stack.reference`);
  }
  if (nest.length) add("architecture-nest", "flow 0.27.0", "gate architecture com as regras do Nest", on(config.architecture?.nest), 'architecture.nest: { "mode": "warn" } no .harness/config.json (/flow:gates)');

  // Mesma validação do guard (plugins/flow/scripts/lib/autonomy.mjs → siblingRepos): raiz que não é repo com harness é ignorada lá.
  const roots = [config.autonomy?.roots ?? []].flat().filter((r) => typeof r === "string" && r.trim());
  if (roots.length) {
    const valid = (r) => {
      const d = resolve(root, r.trim().replace(/^~(?=\/|$)/, homedir()));
      return existsSync(join(d, ".git")) && existsSync(join(d, ".harness/config.json"));
    };
    add("autonomy-roots", "flow 0.39.0", "autonomy.roots só com repo que usa o harness", roots.every(valid), "raiz que não é checkout git com .harness/config.json é ignorada pelo guard: tire-a de autonomy.roots ou rode harness init nela (docs/hooks.md)");
  }

  const ignore = new Set([config.conventions?.ignore ?? []].flat());
  return out.filter((c) => !ignore.has(c.id));
}

/** Linhas do `harness doctor`: um aviso por regra não adotada e o resumo. */
export function conventionsChecks(list) {
  if (!list.length) return [];
  const missing = list.filter((c) => !c.adopted).map((c) => ({ name: `aviso: convenção ${c.id}`, pass: false, detail: `${c.rule} (${c.since}): ${c.fix}` }));
  return [...missing, { name: "convenções adotadas", pass: true, detail: `${list.length - missing.length} de ${list.length}` }];
}

/** Linhas de aviso para o fim do `harness sync`; vazio quando não falta nada. */
export function conventionsNotice(list) {
  const missing = list.filter((c) => !c.adopted);
  if (!missing.length) return [];
  return ["", "Regras canônicas que o projeto ainda não adota (só aviso):", ...missing.map((c) => `  - ${c.rule} (${c.since}, ${c.id}): ${c.fix}`), "Regra que não se aplica: conventions.ignore no .harness/config.json."];
}

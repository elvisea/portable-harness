// Regras canônicas com verificação barata: diz se o projeto adota cada uma e o que falta. Os projetos criados antes
// de uma regra não ficam sabendo dela pelo plugin. Só avisa: `conventions.ignore` no config cala as que não se aplicam.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stripJsonc } from "./json.mjs";

const readText = (f) => (existsSync(f) ? readFileSync(f, "utf8") : null);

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
  const apps = join(root, "apps");
  if (existsSync(apps)) for (const n of readdirSync(apps)) dirs.push(join(apps, n));
  return dirs.filter((d) => existsSync(join(d, "package.json")));
}

function hasDep(dir, dep) {
  const p = parse(readText(join(dir, "package.json")) ?? "{}");
  return Boolean(p?.dependencies?.[dep] ?? p?.devDependencies?.[dep]);
}

const componentsOf = (dir) => [join(dir, "components"), join(dir, "src/components")];
const on = (cfg) => (cfg?.mode ?? "off") !== "off" || Object.values(cfg?.rules ?? {}).some((v) => v !== "off");
const levels = ["atoms", "molecules", "organisms"];

/** Regra no biome.json em qualquer nível diferente de off. Valor pode ser string ou { level }. */
function biomeRuleOn(biome, rule) {
  const v = biome?.linter?.rules?.complexity?.[rule];
  const level = typeof v === "string" ? v : v?.level;
  return level !== undefined && level !== "off";
}

export function checkConventions(root, config = {}) {
  const apps = appDirs(root);
  const next = apps.filter((d) => hasDep(d, "next"));
  const nest = apps.filter((d) => hasDep(d, "@nestjs/core"));
  const biomeText = readText(join(root, "biome.json")) ?? readText(join(root, "biome.jsonc"));
  const biome = biomeText ? parse(biomeText) : null;
  const eslintText = ["eslint.config.mjs", "eslint.config.js", "eslint.config.ts"].flatMap((f) => apps.map((d) => readText(join(d, f)))).find(Boolean) ?? null;
  const reference = config.stack?.reference?.["next-feature"];
  const out = [];
  const add = (id, since, rule, adopted, fix) => out.push({ id, since, rule, adopted, fix });

  if (next.length && biome) add("biome-levels", "monorepo 0.2", "fronteiras por nível atômico no Biome", /components\/organisms/.test(biomeText), "overrides de monorepo:biome → references/layers.md");
  if (biome) {
    const adopted = biomeRuleOn(biome, "noExcessiveCognitiveComplexity") && biomeRuleOn(biome, "noExcessiveLinesPerFunction");
    add("biome-complexity", "monorepo 0.3.0", "limites de complexidade por função no Biome", adopted, "entre com warn e suba para error (monorepo:biome → references/config.md)");
  }
  if (next.length && eslintText && !biome) add("eslint-limits", "stack 0.14.0", "limites por função no ESLint", /nextLimits|max-lines-per-function/.test(eslintText), "nextLimits({ level: \"warn\" }) do template next-layers.mjs");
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

  const ignore = new Set(config.conventions?.ignore ?? []);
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

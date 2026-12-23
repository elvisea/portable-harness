// Regras canônicas com verificação barata: diz se o projeto adota cada uma e o que falta. Os projetos criados antes
// de uma regra não ficam sabendo dela pelo plugin. Só avisa: `conventions.ignore` no config cala as que não se aplicam.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix, relative, sep } from "node:path";
import { siblingRepos } from "../../plugins/flow/scripts/lib/autonomy.mjs";
import { walk } from "../../plugins/flow/scripts/lib/layers.mjs";
import { discoverWorkspaces } from "../../plugins/monorepo/scripts/lib/discover.mjs";
import { findDockerfiles, ignoredTypes, resolveDeps } from "./deps.mjs";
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

const DUP_GUIDE = 'monorepo:biome → references/config.md, "Duplicação"';
const DUP_FIX = {
  missing: `jscpd como devDependency, scripts dup:check e dup:baseline, baseline versionada e o gate no modo warn (${DUP_GUIDE}); duplicação medida de outro jeito: gates.duplication.mode "off"`,
  "not-in-steps": `o script dup:check existe, mas gates.steps não lista "duplication": o gate não roda (/flow:gates)`,
};

/**
 * Estado do gate de duplicação: "on" (roda), "off" (gates.duplication.mode off, recusa explícita), "missing" (sem o
 * script dup:check na raiz) ou "not-in-steps" (com gates.steps, o gate só roda se a lista o tiver).
 * Não repete a regra MUTATING do gates.mjs: dup:check com --fix/--write vira pulado lá e conta como adotado aqui.
 */
export function dupCheck(root, gates = {}) {
  if (gates?.duplication?.mode === "off") return "off";
  const pkg = parse(readText(join(root, "package.json")) ?? "{}");
  if (!pkg?.scripts?.["dup:check"]) return "missing";
  const steps = gates?.steps;
  if (!Array.isArray(steps)) return "on";
  return steps.some((s) => ["duplication", "script:dup:check"].includes(typeof s === "string" ? s : s?.name)) ? "on" : "not-in-steps";
}

const eslintOf = (dir) => ["eslint.config.mjs", "eslint.config.js", "eslint.config.cjs", "eslint.config.ts", "eslint.config.mts"].map((f) => readText(join(dir, f))).find(Boolean) ?? null;

// `FROM [--platform=…] [docker.io/][library/]node[:tag][@sha256:…]`. Tag com `$` vem de ARG: não dá para julgar.
const NODE_FROM = /^\s*FROM\s+(?:--platform=\S+\s+)?(?:docker\.io\/)?(?:library\/)?node(?::([^\s@]+))?(@sha256:[0-9a-f]+)?(?:\s|$)/gim;

/** FROM de imagem do Node nos Dockerfiles: { total, floating: ["apps/api/Dockerfile (node:24-alpine)"] }. */
export function nodeImages(root) {
  let total = 0;
  const floating = [];
  for (const { dir, files } of findDockerfiles(root)) {
    for (const f of files) {
      const rel = dir ? `${dir}/${f}` : f;
      for (const [, tag, digest] of (readText(join(root, rel)) ?? "").matchAll(NODE_FROM)) {
        if (tag?.includes("$")) continue;
        total++;
        // Pin = versão exata (x.y.z) ou digest. Só a major (24-alpine), lts, alpine ou sem tag = Node do dia do build.
        if (!digest && !/^\d+\.\d+\.\d+/.test(tag ?? "")) floating.push(`${rel} (node${tag ? `:${tag}` : ""})`);
      }
    }
  }
  return { total, floating };
}

// `import … from "…"`; o primitivo é um campo de formulário do base-nova: `ui/input`, `ui/textarea`, `ui/select` (de onde vem
// o `SelectTrigger`) ou `ui/input-group` (`@/components/ui/…`, `@/ui/…` ou relativo). O `Button` fica de fora: os 44 px vêm
// do tema por `data-slot` (design-system.md § 4), e o primitivo pode ser usado direto.
const IMPORT_FROM = /(?:^|\n)\s*import\s+([^'";]*?)\s*\bfrom\s*["']([^"']+)["']/g;
const UI_PRIMITIVE = /(?:^|\/)ui\/(input|textarea|select|input-group)$/;

/** Import só de tipo: `import type …` ou `import { type A, type B }` sem default. */
function typeOnlyImport(clause) {
  if (/^type\s/.test(clause)) return true;
  const named = clause.match(/^\{([\s\S]*)\}$/);
  return !!named && named[1].split(",").map((x) => x.trim()).filter(Boolean).every((x) => x.startsWith("type "));
}

/**
 * Campos de formulário de `components/ui` (`input`, `textarea`, `select`, `input-group`) importados direto em view
 * (`features/<f>/…/view/`) ou em organismo (`components/organisms/`, do app ou da feature), em vez da molécula que os
 * envolve com o rótulo, a mensagem ligada por `aria-describedby` e a fonte do campo (stack:nextjs →
 * references/design-system.md § 5). Molécula, átomo e template podem importar.
 * Import só de tipo (`import type`, `import { type X }`) não conta. Teste e story ficam de fora (o `walk` os exclui). Devolve { total: arquivos de view e organismo, direct: ["apps/web/features/o/list/view/list-view.tsx (input)"] }.
 */
export function uiPrimitivesInViews(root, dirs) {
  let total = 0;
  const direct = [];
  for (const dir of dirs) {
    for (const file of walk(dir, /\.tsx$/)) {
      const rel = relative(root, file).split(sep).join("/");
      const inner = relative(dir, file).split(sep).join("/");
      if (!/(?:^|\/)features\/[^/]+\/(?:[^/]+\/)?view\/|(?:^|\/)components\/organisms\//.test(inner)) continue;
      total++;
      const hits = [...(readText(file) ?? "").matchAll(IMPORT_FROM)]
        .filter((m) => !typeOnlyImport(m[1].trim()))
        .map((m) => (m[2].startsWith(".") ? posix.join(posix.dirname(inner), m[2]) : m[2]).match(UI_PRIMITIVE)?.[1])
        .filter(Boolean);
      if (hits.length) direct.push(`${rel} (${[...new Set(hits)].join(", ")})`);
    }
  }
  return { total, direct: direct.sort() };
}

// Declaração de `runInTransaction` no corpo de um repository (não a chamada `this.x.runInTransaction(…)`).
const OWN_TX = /^\s+(?:public\s+)?(?:async\s+)?runInTransaction\s*[<(]/m;

/**
 * Repositories de apps Nest (`repositories/*.repository.ts` dentro de `src`) que declaram o próprio `runInTransaction`,
 * em vez de herdá-lo da base `PrismaRepository`/`DrizzleRepository` (stack:nestjs → references/architecture.md §6).
 * Devolve { total, own: ["apps/api/src/modules/orders/repositories/order.repository.ts"] }.
 */
export function nestRepositories(root, dirs) {
  let total = 0;
  const own = [];
  for (const dir of dirs) {
    for (const file of walk(join(dir, "src"))) {
      const rel = relative(root, file).split(sep).join("/");
      const parts = rel.split("/");
      if (parts.at(-2) !== "repositories" || !/\.repository\.[cm]?ts$/.test(rel)) continue;
      total++;
      if (OWN_TX.test(readText(file) ?? "")) own.push(rel);
    }
  }
  return { total, own: own.sort() };
}

// Guard de rate limit pelo nome do arquivo (`rate-limit.guard.ts`, `throttle.guard.ts`, `throttler.guard.ts`).
// Teste (`*.spec.ts`, `*.test.ts`) e `.d.ts` não chegam aqui: o `walk` já os exclui.
const OWN_THROTTLE = /(?:^|[./-])(?:rate-?limit(?:er|ing)?|throttl(?:e|er|ing))[^/]*\.guard\.[cm]?ts$/i;

/**
 * Guards de rate limit escritos à mão em apps Nest (pastas de `packageDirs` com `@nestjs/core`) quando nenhum
 * package.json do projeto (raiz, `apps/*`, `packages/*`, workspaces) declara `@nestjs/throttler`
 * (stack:nestjs → "Framework primeiro"). Com o pacote em qualquer um deles, o guard é tratado como extensão dele.
 * Limitações: só olha o nome do arquivo, então guard próprio com outro nome passa; e não lê o código, então um
 * guard próprio num projeto que também instalou o `@nestjs/throttler` não é acusado (fica para o review).
 * Devolve ["apps/api/src/infra/throttling/rate-limit.guard.ts"].
 */
export function ownThrottlers(root, dirs = packageDirs(root)) {
  if (dirs.some((d) => hasDep(d, "@nestjs/throttler")) || hasDep(root, "@nestjs/throttler")) return [];
  const own = [];
  for (const dir of dirs.filter((d) => hasDep(d, "@nestjs/core"))) {
    for (const file of walk(join(dir, "src"))) {
      const rel = relative(root, file).split(sep).join("/");
      if (OWN_THROTTLE.test(rel.split("/").at(-1))) own.push(rel);
    }
  }
  return [...new Set(own)].sort();
}

/**
 * Modelo falso de IA sem a trava de produção (ADR 0011; stack:nestjs → references/ai-eval-fake.md): arquivos de
 * `src` das apps que leem `AI_FAKE_SCRIPT` quando nenhum arquivo de `src` do mesmo pacote cita `AI_EVAL_ENV` junto
 * com `NODE_ENV` ou `production` (a trava compara os dois; uma menção solta, como num comentário, não conta).
 * Teste e `.d.ts` ficam de fora (o `walk` os exclui). Não confere a lógica da trava, só que ela existe.
 * Falso positivo conhecido: a trava fora do `src` do pacote (schema em outro pacote ou fora de `src`) não é vista.
 * Devolve { total: arquivos com AI_FAKE_SCRIPT, unguarded: ["apps/api/src/common/ai/ai-models.module.ts"] }.
 */
export function aiFakeGuard(root, dirs = packageDirs(root)) {
  let total = 0;
  const unguarded = [];
  for (const dir of dirs) {
    const files = [...walk(join(dir, "src"))].map((f) => ({ f, text: readText(f) ?? "" }));
    const fake = files.filter((x) => x.text.includes("AI_FAKE_SCRIPT"));
    total += fake.length;
    const guarded = files.some((x) => x.text.includes("AI_EVAL_ENV") && /NODE_ENV|production/.test(x.text));
    if (fake.length && !guarded) unguarded.push(...fake.map((x) => relative(root, x.f).split(sep).join("/")));
  }
  return { total, unguarded: [...new Set(unguarded)].sort() };
}

// Pacotes do anel Experimentar nas tabelas do stack:nestjs e do stack:nextjs (references/packages.md). O tests/repo.test.mjs
// confere que a lista bate com as tabelas: pacote que sobe para Adotar sai daqui na mesma mudança.
export const EXPERIMENTAL_DEPS = [
  "@modelcontextprotocol/client",
  "@modelcontextprotocol/express",
  "@modelcontextprotocol/node",
  "@modelcontextprotocol/server",
  "@nestjs/ai",
  "@nestjs/authentication",
  "@nestjs/mcp",
  "@nestjs/resilience",
  "@nestjs/workflows",
];
const EXACT = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/;

/** Pastas com package.json onde uma dependência pode entrar: a raiz, `apps/*`, `packages/*` e os workspaces declarados. */
function packageDirs(root) {
  let workspaces = [];
  try {
    workspaces = discoverWorkspaces(root).workspaces.map((w) => join(root, w.dir));
  } catch {
    // package.json ou pnpm-workspace.yaml ilegível: segue com as pastas convencionais
  }
  const conventional = [];
  for (const parent of ["apps", "packages"]) {
    try {
      for (const n of readdirSync(join(root, parent))) conventional.push(join(root, parent, n));
    } catch {
      // pasta ausente, ou arquivo no lugar dela
    }
  }
  return [...new Set([root, ...conventional, ...workspaces])].filter((d) => existsSync(join(d, "package.json"))).sort();
}

/**
 * Pacotes em Experimentar usados pelas apps e o que falta a cada um (qa:deps-update → references/adoption.md):
 * versão exata no package.json e ignore no bot de minor (0.x) e de patch (0.0.x). O ADR do projeto não é conferido.
 * Só `dependencies` e `devDependencies`: `peerDependencies` e `optionalDependencies` ficam de fora.
 * Devolve [{ name, app, version, missing: ["versão exata (sem ^, ~ nem range)", "ignore de minor no bot"] }].
 */
export function experimentalDeps(root, dirs, deps = {}) {
  const ignores = resolveDeps(deps).ignoreMajors;
  const out = [];
  for (const dir of dirs) {
    const p = parse(readText(join(dir, "package.json")) ?? "{}");
    for (const name of EXPERIMENTAL_DEPS) {
      const version = p?.dependencies?.[name] ?? p?.devDependencies?.[name];
      if (typeof version !== "string") continue;
      const missing = [];
      if (!EXACT.test(version)) missing.push("versão exata (sem ^, ~ nem range)");
      const base = version.replace(/^[^\d]*/, "");
      const need = base.startsWith("0.0.") ? ["minor", "patch"] : base.startsWith("0.") ? ["minor"] : [];
      // Várias entradas com o mesmo nome: vale a união dos tipos ignorados.
      const types = ignores.filter((i) => i.name === name).flatMap(ignoredTypes);
      const lacking = need.filter((t) => !types.includes(t));
      if (lacking.length) missing.push(`ignore de ${lacking.join(" e ")} no bot`);
      out.push({ name, app: relative(root, dir).split(sep).join("/") || ".", version, missing });
    }
  }
  return out;
}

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
  if (next.length || nest.length || biomeOk) {
    const dup = dupCheck(root, config.gates);
    if (dup !== "off") add("dup-check", "flow 0.28.0", "gate de duplicação (dup:check com jscpd e baseline)", dup === "on", DUP_FIX[dup]);
  }
  if (eslints.length && !biomes.length) add("eslint-limits", "stack 0.14.0", "limites por função no ESLint", eslints.every((t) => /nextLimits|max-lines-per-function/.test(t)), "nextLimits({ level: \"warn\" }) do template next-layers.mjs");
  if (next.length) {
    const adopted = next.every((d) => componentsOf(d).some((c) => existsSync(join(c, "templates"))));
    add("next-templates", "stack 0.11", "página montada por components/templates", adopted, "crie PageTemplate (stack:nextjs → references/architecture.md §5)");
    add("architecture-next", "flow 0.32.0", "gate architecture com as regras do Next", on(config.architecture?.next), 'architecture.next: { "mode": "warn" } no .harness/config.json (/flow:gates)');
  }
  const primitives = uiPrimitivesInViews(root, next);
  if (primitives.total) {
    const fix = `${primitives.direct.join(", ")}: use a molécula de formulário (rótulo, mensagem por aria-describedby e fonte ≥ 16 px) em vez do campo cru de components/ui; o Button pode ser usado direto, com os 44 px no tema por data-slot (stack:nextjs → references/design-system.md § 4 e § 5)`;
    add("next-ui-via-molecules", "flow 0.51.0", "Campos de formulário de components/ui só por molécula em view e organismo", !primitives.direct.length, fix);
  }
  if (next.length && reference && existsSync(join(root, reference))) {
    const adopted = levels.some((l) => existsSync(join(root, reference, "components", l)));
    add("next-reference-levels", "stack 0.12.0", "referência do Next com níveis atômicos", adopted, `${reference} é copiada pelo scaffold: migre-a para components/{atoms,molecules,organisms} ou troque stack.reference`);
  }
  const repos = nestRepositories(root, nest);
  if (repos.total) {
    const fix = `${repos.own.join(", ")}: estenda a base PrismaRepository e apague o runInTransaction próprio (stack:nestjs → references/architecture.md §6); com ADR que mantém o wrapper, conventions.ignore`;
    add("nest-base-transaction", "stack 0.18.0", "transação do Nest aberta pela base única de repository", !repos.own.length, fix);
  }
  const throttlers = ownThrottlers(root, packageDirs(root));
  if (throttlers.length) {
    const fix = `${throttlers.join(", ")}: troque por @nestjs/throttler (ThrottlerModule + ThrottlerGuard; stack:nestjs → "Framework primeiro"); com ADR que mantém o guard próprio, conventions.ignore`;
    add("nest-framework-throttler", "stack 0.20.0", "rate limit do Nest pelo @nestjs/throttler, não por guard próprio", false, fix);
  }
  const experimental = experimentalDeps(root, packageDirs(root), config.deps);
  if (experimental.length) {
    const pending = experimental.filter((e) => e.missing.length);
    const fix = `${pending.map((e) => `${e.name} ${e.version} (${e.app}): ${e.missing.join(", ")}`).join("; ")}. Versão sem ^ e deps.ignoreMajors com updateTypes, depois harness deps --yes; uso sem ADR do projeto vira ADR ou issue de migração (qa:deps-update → references/adoption.md)`;
    add("experimental-deps-guarded", "qa 0.2.0", "pacote em Experimentar com versão exata e minor fora do bot", !pending.length, fix);
  }
  const fakes = aiFakeGuard(root, packageDirs(root));
  if (fakes.total) {
    const fix = `${fakes.unguarded.join(", ")}: AI_FAKE_SCRIPT só com AI_EVAL_ENV=1 e NODE_ENV diferente de production, validado na config, com teste (stack:nestjs → references/ai-eval-fake.md § 2); a trava em outro pacote ou fora de src não é vista: com ela no lugar, conventions.ignore`;
    add("ai-fake-guarded", "stack 0.25.0", "modelo falso de IA travado fora do ambiente de avaliação", !fakes.unguarded.length, fix);
  }
  if (nest.length) add("architecture-nest", "flow 0.32.0", "gate architecture com as regras do Nest", on(config.architecture?.nest), 'architecture.nest: { "mode": "warn" } no .harness/config.json (/flow:gates)');

  const images = nodeImages(root);
  if (images.total) {
    const fix = `${images.floating.join(", ")}: FROM node:<x.y.z>-<variante> igual ao .nvmrc, ao engines e ao Node do CI (qa:deps-update → references/policy.md, "Runtime e imagem base")`;
    add("node-image-pinned", "qa 0.1.13", "imagem base do Node com versão exata no FROM", !images.floating.length, fix);
  }

  // A validação é a do guard (siblingRepos): raiz que não é repo com harness é ignorada lá.
  const roots = [config.autonomy?.roots ?? []].flat().filter((r) => typeof r === "string" && r.trim());
  if (roots.length) {
    const valid = (r) => siblingRepos(root, [r]).length === 1;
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

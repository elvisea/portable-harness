// Fronteiras entre camadas de um front Next.js (stack:nextjs → references/architecture.md).
// Copie para a raiz do projeto e espalhe no eslint.config.mjs:
//
//   import { nextLayers } from "./eslint.layers.mjs";
//   export default defineConfig([...nextVitals, ...nextTs, ...nextLayers(), prettier]);
//
// Opções: root ("" ou "src/"), alias ("@"), extra ({ view, components, viewModel, lib }: padrões a mais por
// camada; ex.: textos só por props → extra.view = [{ group: ["@/content/*"], message: "..." }]).
//
// Design atômico (architecture.md §5): em `components/` e `features/<f>/components/`, cada nível só importa os
// de baixo (atoms → molecules → organisms; templates recebem organismos por children/slots e não os importam).
// Os padrões pegam o import por alias e o relativo. `templates/` só existe no compartilhado (`components/`).
//
// Atenção ao flat config: quando dois blocos casam o mesmo arquivo com a mesma regra, o último SUBSTITUI as
// opções do anterior (não soma). Por isso cada bloco já leva todos os padrões que valem para aqueles arquivos
// (camada + entre features), e os blocos mais específicos vêm por último.
//
// Limites por função (responsabilidade única, architecture.md §5): espalhe também `...nextLimits()`. Em projeto
// existente, entre com "warn" (`nextLimits({ level: "warn" })`) e suba para "error" quando zerar.
import { readdirSync } from "node:fs";

export function nextLimits({ root = "", level = "error" } = {}) {
  return [
    {
      files: [`${root}**/*.{ts,tsx}`],
      ignores: ["**/*.test.ts", "**/*.test.tsx", "**/*.spec.ts", "**/*.spec.tsx", `${root}components/ui/**`],
      rules: {
        complexity: [level, 15],
        "max-depth": [level, 4],
        "max-lines-per-function": [level, { max: 60, skipBlankLines: true, skipComments: true }],
      },
    },
  ];
}

export function nextLayers({ root = "", alias = "@", extra = {} } = {}) {
  const at = (p) => `${alias}/${p}`;
  const ignores = ["**/*.test.ts", "**/*.test.tsx", "**/*.spec.ts", "**/*.spec.tsx"];

  const forbid = {
    repository: {
      group: [at("features/*/repository"), at("features/*/repository/*")],
      allowTypeImports: true,
      message: "Só o view-model chama o repository; view e componentes recebem tudo por props.",
    },
    api: { group: [at("lib/api"), at("lib/api/*")], allowTypeImports: true, message: "View e componentes não conhecem o client HTTP: o view-model monta e o repository chama." },
    app: { group: [at("app/*")], message: "Só `app/` importa de `app/`." },
    features: { group: [at("features/*")], message: "`components/` é compartilhado: nunca importa `features/` (a direção é app → features → components)." },
  };
  // Ancorado na pasta de componentes (por alias ou caminho, `**/components/<nível>`) ou no vizinho relativo
  // (`../<nível>`): `@/lib/email/templates` e pacotes de terceiros com pasta de mesmo nome ficam livres.
  const level = (names, message) => ({ group: names.flatMap((n) => [`**/components/${n}`, `**/components/${n}/*`, `../${n}`, `../${n}/*`]), message });
  const above = {
    atoms: [level(["molecules", "organisms", "templates"], "Átomo não importa molécula, organismo nem template.")],
    molecules: [level(["organisms", "templates"], "Molécula não importa organismo nem template.")],
    organisms: [level(["templates"], "Organismo não importa template: a view compõe o template com os organismos.")],
    templates: [level(["organisms"], "Template não importa organismo: recebe por children ou slots, e a view compõe.")],
  };
  const layers = {
    view: [forbid.repository, forbid.api, forbid.app, ...(extra.view ?? [])],
    components: [forbid.repository, forbid.api, forbid.app, ...(extra.components ?? [])],
    // O view-model pode montar o client (env → createApiClient) e injetá-lo no repository.
    viewModel: [forbid.app, ...(extra.viewModel ?? [])],
    lib: [{ group: [at("app/*"), at("features/*"), at("components/*")], message: "`lib/` é transversal: nunca importa app/, features/ nem components/." }, ...(extra.lib ?? [])],
  };
  const block = (files, patterns) => ({ files, ignores, rules: { "no-restricted-imports": ["error", { patterns }] } });
  // Pasta de componentes: o bloco base e, depois (mais específicos), um por nível, cada um com a base inteira.
  const atomic = (dir, base, levels) => [block([`${dir}/**`], base), ...levels.map((l) => block([`${dir}/${l}/**`], [...base, ...above[l]]))];

  let features = [];
  try {
    features = readdirSync(`${root}features`, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    // sem pasta features/
  }

  // Uma feature enxerga de outra só repository/, domain/, routes.ts e components/.
  const cross = (feature) => {
    const others = features.filter((o) => o !== feature);
    if (!others.length) return [];
    return [
      {
        group: others.flatMap((o) => [at(`features/${o}/*/view/*`), at(`features/${o}/*/view-model/*`), at(`features/${o}/view/*`), at(`features/${o}/view-model/*`)]),
        allowTypeImports: true,
        message: "Entre features, só repository/, domain/, routes.ts e components/.",
      },
    ];
  };

  const perFeature = (f) => {
    const base = `${root}features/${f}`;
    const c = cross(f);
    return [
      ...(c.length ? [block([`${base}/**`], c)] : []),
      block([`${base}/*/view-model/**`, `${base}/view-model/**`], [...layers.viewModel, ...c]),
      ...atomic(`${base}/components`, [...layers.components, ...c], ["atoms", "molecules", "organisms"]),
      block([`${base}/*/view/**`, `${base}/view/**`], [...layers.view, ...c]),
    ];
  };

  const generic = [
    block([`${root}features/*/*/view-model/**`, `${root}features/*/view-model/**`], layers.viewModel),
    ...atomic(`${root}features/*/components`, layers.components, ["atoms", "molecules", "organisms"]),
    block([`${root}features/*/*/view/**`, `${root}features/*/view/**`], layers.view),
  ];

  return [
    block([`${root}lib/**`], layers.lib),
    ...atomic(`${root}components`, [...layers.components, forbid.features], ["atoms", "molecules", "organisms", "templates"]),
    ...(features.length ? features.flatMap(perFeature) : generic),
  ];
}

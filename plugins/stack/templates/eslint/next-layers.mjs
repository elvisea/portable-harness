// Fronteiras entre camadas de um front Next.js (stack:nextjs → references/architecture.md).
// Copie para a raiz do projeto e espalhe no eslint.config.mjs:
//
//   import { nextLayers } from "./eslint.layers.mjs";
//   export default defineConfig([...nextVitals, ...nextTs, ...nextLayers(), prettier]);
//
// Opções: root ("" ou "src/"), alias ("@"), extra ({ view, components, viewModel, lib }: padrões a mais por
// camada; ex.: textos só por props → extra.view = [{ group: ["@/content/*"], message: "..." }]).
//
// Atenção ao flat config: quando dois blocos casam o mesmo arquivo com a mesma regra, o último SUBSTITUI as
// opções do anterior (não soma). Por isso cada bloco já leva todos os padrões que valem para aqueles arquivos
// (camada + entre features), e os blocos mais específicos vêm por último.
import { readdirSync } from "node:fs";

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
  };
  const layers = {
    view: [forbid.repository, forbid.api, forbid.app, ...(extra.view ?? [])],
    components: [forbid.repository, forbid.api, forbid.app, ...(extra.components ?? [])],
    // O view-model pode montar o client (env → createApiClient) e injetá-lo no repository.
    viewModel: [forbid.app, ...(extra.viewModel ?? [])],
    lib: [{ group: [at("app/*"), at("features/*"), at("components/*")], message: "`lib/` é transversal: nunca importa app/, features/ nem components/." }, ...(extra.lib ?? [])],
  };
  const block = (files, patterns) => ({ files, ignores, rules: { "no-restricted-imports": ["error", { patterns }] } });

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
      block([`${base}/components/**`], [...layers.components, ...c]),
      block([`${base}/*/view/**`, `${base}/view/**`], [...layers.view, ...c]),
    ];
  };

  const generic = [
    block([`${root}features/*/*/view-model/**`, `${root}features/*/view-model/**`], layers.viewModel),
    block([`${root}features/*/components/**`], layers.components),
    block([`${root}features/*/*/view/**`, `${root}features/*/view/**`], layers.view),
  ];

  return [
    block([`${root}lib/**`], layers.lib),
    block([`${root}components/**`], layers.components),
    ...(features.length ? features.flatMap(perFeature) : generic),
  ];
}

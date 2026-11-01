// Ordem das rotas com um controller por caso de uso (stack:nestjs → references/architecture.md §2).
// Copie para src/common/testing/ (com a spec, sem o .txt que ela tem em modo sync) e, no <domínio>.module.spec.ts:
//
//   it("rota fixa antes da rota com parâmetro", () => {
//     expect(shadowedRoutes(moduleControllers(OrdersModule))).toEqual([]);
//   });
//
// Modelo do agent-harness (plugin stack, templates/nest). Ajuste aspas e imports ao lint do projeto.
// Usa Reflect.getMetadata: o runner de testes precisa carregar reflect-metadata (o Nest já carrega).
import { RequestMethod, type Type } from "@nestjs/common";
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from "@nestjs/common/constants";

interface Route {
  method: RequestMethod;
  segments: string[];
  label: string;
}

/** `@Controller(["a", "b"])` e `@Get(["x", ":id"])` registram uma rota por combinação. */
function toPaths(path: string | string[] | undefined): string[] {
  if (Array.isArray(path)) return path.length ? path : [""];
  return [path ?? ""];
}

function routesOf(controller: Type): Route[] {
  const bases = toPaths(Reflect.getMetadata(PATH_METADATA, controller));
  const proto = controller.prototype;
  return Object.getOwnPropertyNames(proto).flatMap((name) => {
    const method: RequestMethod | undefined = Reflect.getMetadata(METHOD_METADATA, proto[name]);
    if (name === "constructor" || method === undefined) return [];
    const paths = toPaths(Reflect.getMetadata(PATH_METADATA, proto[name]));
    return bases.flatMap((base) =>
      paths.map((path) => {
        const segments = `${base}/${path}`.split("/").filter(Boolean);
        return { method, segments, label: `${RequestMethod[method]} /${segments.join("/")}` };
      }),
    );
  });
}

/** `earlier` captura `later` quando tem parâmetro onde `later` tem um segmento fixo. */
function shadows(earlier: Route, later: Route): boolean {
  const sameMethod =
    earlier.method === later.method ||
    earlier.method === RequestMethod.ALL ||
    later.method === RequestMethod.ALL;
  if (!sameMethod || earlier.segments.length !== later.segments.length) return false;
  let hasParamOverFixed = false;
  for (const [i, seg] of earlier.segments.entries()) {
    const other = later.segments[i];
    if (seg.startsWith(":")) hasParamOverFixed ||= !other.startsWith(":");
    else if (seg !== other) return false;
  }
  return hasParamOverFixed;
}

/**
 * Rotas fixas que nunca são alcançadas porque uma rota com parâmetro do mesmo método
 * (ou `@All`) foi registrada antes (ex.: `GET /users/:id` antes de `GET /users/export`).
 * Com um controller por rota, a ordem é a do array `controllers` do módulo.
 *
 * Cobre `:param` simples. Wildcard (`*`, `*splat`), parâmetro opcional ou com regex e
 * handler herdado de classe base não são analisados: nesses casos o helper não acusa.
 */
export function shadowedRoutes(controllers: Type[]): string[] {
  const routes = controllers.flatMap(routesOf);
  return routes.flatMap((later, j) =>
    routes
      .slice(0, j)
      .filter((earlier) => shadows(earlier, later))
      .map((earlier) => `${earlier.label} antes de ${later.label}`),
  );
}

/** Controllers do módulo, na ordem do array `controllers` do `@Module`. */
export function moduleControllers(module: Type): Type[] {
  return Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, module) ?? [];
}

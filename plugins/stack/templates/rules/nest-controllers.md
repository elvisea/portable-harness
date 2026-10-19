---
paths:
  - "src/**/*.controller.ts"
  - "src/**/docs/*.ts"
---

# Controllers e docs NestJS

Padrão completo: `stack:nestjs` → `references/architecture.md` §2. Em conflito, vale o ADR do projeto.

- **Uma rota por controller:** `controllers/<acao>-<recurso>.controller.ts`, classe `<Acao><Recurso>Controller`, método único `handle()`. Nada de um controller por módulo com todas as rotas.
- Controller fino: recebe a requisição, valida pelo DTO e chama `this.service.execute(...)` do service do caso de uso (campo `service`, ou o nome que o módulo de referência usa). Regra de negócio fica no service.
- Todo `@Body()`, `@Query()` e `@Param()` tipado por DTO com `class-validator` (ou `ParseIntPipe`/`ParseUUIDPipe` para param simples).
- Resposta por DTO de resposta ou mapper; nunca devolva o model do banco cru.
- Sem `try/catch` para traduzir erro: o service lança exceção de domínio e o filtro global mapeia para HTTP.
- Autenticação pelo guard global; rota pública só com o decorator explícito do projeto (ex.: `@Public()`). Autorização por papel ou dono do recurso declarada aqui ou garantida no service.
- Swagger: `@ApiTags` no controller. Operação, resposta de sucesso e erros que o service lança ficam em `docs/<acao>-<recurso>.docs.ts`, função que devolve `applyDecorators(...)`, reexportada em `docs/index.ts` e aplicada como `@<Acao><Recurso>Docs()` na rota. Nada de `@ApiOperation` ou `@Api*Response` solto no controller. Com contratos Zod (nestjs-zod, `monorepo:contracts`), o `@ZodResponse` fica no controller, porque também serializa a resposta; o docs leva só a operação e os erros.
- Siga os nomes e a forma do módulo de referência (`stack.reference` em `.harness/config.json`), exceto a granularidade: sem ADR, um controller por rota vence a referência que agrupa rotas.
- Todo controller novo ou alterado tem `<acao>-<recurso>.controller.spec.ts` cobrindo o repasse ao `execute()` (classe instanciada direto, service como objeto).
- Rota fixa (`/export`) registrada no módulo **antes** da rota com parâmetro (`/:id`) do mesmo prefixo, travada por `<domínio>.module.spec.ts` com o helper `shadowedRoutes` (`stack/templates/nest/route-order.ts`, copiado para `src/common/testing/`).

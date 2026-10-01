---
paths:
  - "src/**/*.controller.ts"
---

# Controllers NestJS

- Controller fino: recebe a requisição, valida pelo DTO e chama **um** service. Regra de negócio fica no service.
- Todo `@Body()`, `@Query()` e `@Param()` tipado por DTO com `class-validator` (ou `ParseIntPipe`/`ParseUUIDPipe` para param simples).
- Resposta por DTO de resposta ou mapper; nunca devolva o model do banco cru.
- Sem `try/catch` para traduzir erro: o service lança exceção de domínio e o filtro global mapeia para HTTP.
- Autenticação pelo guard global; rota pública só com o decorator explícito do projeto (ex.: `@Public()`). Autorização por papel ou dono do recurso declarada aqui ou garantida no service.
- Swagger: `@ApiTags` no controller; `@ApiOperation` e respostas (`@ApiOkResponse({ type })`, erros esperados) em cada rota.
- Siga a estrutura e os nomes do módulo de referência (`stack.reference` em `.harness/config.json`).
- Todo controller novo ou alterado tem `*.controller.spec.ts` cobrindo o caminho feliz e os erros mapeados.

---
paths:
  - "src/**/services/**/*.ts"
  - "src/**/*.service.ts"
  - "src/**/mappers/**/*.ts"
---

# Services e mappers NestJS

Padrão completo: `stack:nestjs` → `references/architecture.md`. Em conflito, vale o ADR do projeto.

- Service, guard, checker e listener **não** injetam o client do banco (`PrismaService`, `@Inject(DB)` do Drizzle): dependem do repository (classe concreta, campo com nome do domínio, ex.: `private readonly orders: OrderRepository`). Exceção só para a infraestrutura nomeada no `AGENTS.md`.
- Do ORM, o service usa só o tipo da transação para repassar `tx` (`Prisma.TransactionClient` ou o tipo do módulo de banco no Drizzle). Não importa `*.select.ts`, builder, tabela do schema nem monta consulta.
- Transação do caso de uso: `this.<domínio>.runInTransaction(async (tx) => …)`, repassando `tx` a cada repository envolvido.
- `null` do repository vira 404 no service (helper `findXOrThrow`); erro do Prisma é traduzido no lugar único que o projeto definiu.
- Resposta pelo mapper: função pura em `mappers/<entidade>.mapper.ts`, `Row` → DTO de resposta, com spec sem mock.
- Spec do service com o repository mockado (`{ findById: vi.fn() } as unknown as XRepository`); nunca imite o client do Prisma.

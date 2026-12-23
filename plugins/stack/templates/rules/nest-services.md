---
paths:
  - "src/**/services/**/*.ts"
  - "src/**/*.service.ts"
  - "src/**/mappers/**/*.ts"
---

# Services e mappers NestJS

Padrão completo: `stack:nestjs` → `references/architecture.md`. Em conflito, vale o ADR do projeto.

- **Um caso de uso por service:** `services/<acao>-<recurso>.service.ts`, classe `<Acao><Recurso>Service`, um método público `execute()`, com `<acao>-<recurso>.service.spec.ts` ao lado. Lógica comum a vários casos de uso vai para função pura em `utils/`, mapper ou repository, não para um service chamado pelos outros.
- Service, guard, checker e listener **não** injetam o client do banco (`PrismaService`, `@Inject(DB)` do Drizzle): dependem do repository (classe concreta, campo com nome do domínio, ex.: `private readonly orders: OrderRepository`). Exceção só para a infraestrutura nomeada no `AGENTS.md`.
- Do ORM, o service usa só o tipo da transação para repassar `tx` (`Prisma.TransactionClient` ou o tipo do módulo de banco no Drizzle). Não importa `*.select.ts`, builder, tabela do schema nem monta consulta.
- Transação do caso de uso: `this.<domínio>.runInTransaction(async (tx) => …)`, repassando `tx` a cada repository envolvido. O método vem da base `PrismaRepository`; o service não injeta outro provider de transação.
- `null` do repository vira 404 no service (helper `findXOrThrow`); erro do Prisma é traduzido no lugar único que o projeto definiu.
- Resposta pelo mapper: função pura em `mappers/<entidade>.mapper.ts`, `Row` → DTO de resposta, com spec sem mock.
- Spec do service com o repository mockado (`{ findById: vi.fn() } as unknown as XRepository`); nunca imite o client do Prisma.

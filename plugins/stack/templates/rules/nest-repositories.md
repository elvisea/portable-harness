---
paths:
  - "src/**/repositories/**/*.ts"
---

# Repositories NestJS + Prisma

Padrão completo: `stack:nestjs` → `references/architecture.md` (equivalentes no Drizzle na §11). Em conflito, vale o ADR do projeto.

- Arquivos por entidade: `<entidade>.repository.interface.ts` (`IXRepository` + tipos `Row` via `Prisma.XGetPayload<{ select: typeof X_SELECT }>`, params, data, result), `<entidade>.repository.ts` (`@Injectable() XRepository implements IXRepository`), `<entidade>.select.ts` e, quando o `where`/`data` tem ramificação, `<entidade>-prisma.builder.ts`.
- `select.ts`: constantes `as const satisfies Prisma.XSelect` (e `orderBy`); não importa nada do módulo.
- Builder: funções puras `buildX…` que devolvem `Prisma.XWhereInput` ou input de escrita; importa só tipos da interface; spec sem mock.
- Só o repository injeta `PrismaService`. Nada de `services/`, `dtos/` ou `mappers/` aqui.
- Devolve `Row`, `null`, `boolean` ou `{ rows, total }`. Nunca DTO, nunca exceção HTTP, nunca tradução de `P20xx`. Não encontrado é `null`.
- Multi-tenant: tenant como primeiro parâmetro e no `where` de toda leitura, `update` e `delete`. Exceção só para busca por segredo em rota anônima, nomeada na interface.
- `findManyPaginated({ skip, take, ...filtros })` com `$transaction([findMany, count])` e o mesmo `where`.
- `runInTransaction<T>(fn)`; `tx?: Prisma.TransactionClient` como último parâmetro, com `(tx ?? this.prisma)`, só em método que roda em transação; obrigatório quando a escrita nunca pode ocorrer fora dela. Sem alias de tipo por domínio.
- Lock (`FOR UPDATE`) só para regra que depende de estado concorrente.

---
paths:
  - "src/**/repositories/**/*.ts"
  - "src/common/database/*.repository.ts"
---

# Repositories NestJS + Prisma

Padrão completo: `stack:nestjs` → `references/architecture.md` (equivalentes no Drizzle na §11). Em conflito, vale o ADR do projeto.

- Arquivos por entidade: `<entidade>.repository.interface.ts` (`IXRepository` + tipos `Row` via `Prisma.XGetPayload<{ select: typeof X_SELECT }>`, params, data, result), `<entidade>.repository.ts` (`@Injectable() XRepository extends PrismaRepository implements IXRepository`), `<entidade>.select.ts`, `<entidade>-prisma.builder.ts` (quando o `where`/`data` tem regra) e, se houver SQL cru, `<entidade>.sql.ts`.
- `select.ts`: constantes `as const satisfies Prisma.XSelect` (e `orderBy`); não importa nada do módulo.
- Builder obrigatório para filtro opcional, busca, escopo de acesso, soft delete, intervalo de datas e input de escrita com `connect` ou normalização. Funções puras `buildX…` que devolvem `Prisma.XWhereInput` ou input de escrita; importa só tipos da interface; spec sem mock, um caso por ramificação. Spread condicional no repository (`...(x ? { x } : {})`) é builder faltando; spread de constante do builder (`{ id, ...ACTIVE_X_WHERE }`) é o uso esperado. Montar input do Prisma é do builder, nunca do mapper nem do service.
- Soft delete: `ACTIVE_X_WHERE` (`{ deletedAt: null }`) em toda leitura, inclusive `findById`; método que inclui removidos diz no nome; remoção por `buildXSoftDeleteInput`.
- Escopo de acesso num ponto só (`buildXScopedWhere`), reusado por lista, export e contagem, e fail-closed: escopo vazio vira `{ id: { in: [] } }`, nunca "sem filtro".
- Só o repository injeta `PrismaService`. Nada de `services/`, `dtos/` ou `mappers/` aqui.
- Devolve `Row`, `null`, `boolean` ou `{ rows, total }`. Nunca DTO, nunca exceção HTTP, nunca tradução de `P20xx`. Não encontrado é `null`.
- Multi-tenant: tenant como primeiro parâmetro e no `where` de toda leitura, `update` e `delete`. Exceção só para busca por segredo em rota anônima, nomeada na interface.
- `findManyPaginated({ skip, take, ...filtros })` com `$transaction([findMany, count])` e o mesmo `where`.
- `runInTransaction<T>(fn, options?)` herdado da base única `PrismaRepository` (`src/common/database/prisma.repository.ts`, ao lado do `PrismaService`), com o contrato `ITransactionalRepository` em `transactional-repository.interface.ts`; nenhum repository reimplementa o wrapper de `$transaction(fn)`. No Drizzle, a base é `DrizzleRepository` (`drizzle.repository.ts`), com `@Inject(DB) protected readonly db` e `this.db.transaction(fn)`. `tx?: Prisma.TransactionClient` como último parâmetro, com `(tx ?? this.prisma)`, só em método que roda em transação; obrigatório quando a escrita nunca pode ocorrer fora dela. Sem alias de tipo por domínio.
- Lock (`FOR UPDATE`) só para regra que depende de estado concorrente.
- SQL cru em `<entidade>.sql.ts`, com `Prisma.sql` parametrizado; nunca `$queryRawUnsafe` com string interpolada.

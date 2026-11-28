# Prisma com NestJS

Confira a versão (`node -p "require('prisma/package.json').version"`): o Prisma 7 mudou o gerador padrão (client gerado dentro do projeto, `output` obrigatório) e a configuração (`prisma.config.ts`). Siga a doc da versão instalada e o que o projeto já faz.

## Comandos (sempre pelo gerenciador do projeto: `pm exec prisma …` ou o script do `package.json`)

| Situação                                   | Comando                                    | Onde                      |
| ------------------------------------------ | ------------------------------------------ | ------------------------- |
| Mudou o schema, quer o client atualizado   | `prisma generate`                          | dev, CI, build do Docker  |
| Criar migration a partir do schema         | `prisma migrate dev --name <descricao>`    | **só** banco local        |
| Aplicar migrations pendentes               | `prisma migrate deploy`                    | CI, staging, produção, worktree |
| Ver estado                                 | `prisma migrate status`                    | qualquer                  |
| Formatar e validar o schema                | `prisma format` e `prisma validate`        | qualquer                  |

- `migrate dev` pode pedir para **resetar** o banco quando detecta drift: em banco compartilhado, nunca aceite.
- `migrate reset` e `db push --accept-data-loss`: só em banco local descartável.
- Worktree com banco próprio (`db.perWorktree` no `.harness/config.json`): o `wt new` já roda `generate` e `migrate deploy`.
- Scripts: um `db:generate` (`prisma generate`) separado. Em repo único, `build`, `typecheck` e `test` podem chamá-lo antes (`pm run db:generate && …`). Em monorepo com Turborepo, o `generate` vira tarefa própria da qual as outras dependem, nunca embutido em cada script: em paralelo, três `generate` na mesma pasta quebram com `ENOTEMPTY` (`monorepo:workspace` → `references/turbo.md`).

## Migrations

- Uma migration por mudança lógica, com nome descritivo.
- Leia o SQL gerado antes do PR. Atenção a: `DROP COLUMN`, mudança de tipo, `NOT NULL` sem default em tabela com dados, índice único em coluna com duplicatas.
- Mudança destrutiva em produção: faça em etapas (adiciona coluna → backfill → passa a usar → remove a antiga em outro deploy).
- Índice para toda consulta nova por coluna não indexada que vá rodar em tabela grande.
- Migration já aplicada em ambiente compartilhado **não** se edita: crie outra.
- Extensão do Postgres (`CREATE EXTENSION`) e índice que o schema não representa (HNSW do pgvector): migration criada com `migrate dev --create-only` e editada à mão antes de aplicar. O preview `postgresqlExtensions` está deprecated. A próxima migration gerada traz `DROP INDEX` desse índice: apague a linha antes de aplicar. Coluna `Unsupported("vector(N)")` fica fora do client e é lida e escrita pelo `<entidade>.sql.ts` ([ai-embeddings.md](ai-embeddings.md) §§ 2 e 3).

## No código

- `PrismaService` (ou o módulo do projeto) como provider único, com `onModuleInit` conectando.
- Só o repository injeta `PrismaService`; service, guard e listener dependem do repository. Camadas, `select`, builder, `tx` e paginação em [architecture.md](architecture.md).
- `select` explícito, em constantes de `<entidade>.select.ts`; nunca devolva o model com campos sensíveis.
- Escrita em múltiplas tabelas: `runInTransaction` do repository, herdado da base `PrismaRepository` (um ponto só), com `tx` repassado aos métodos que participam.
- Soft delete (`deletedAt`): toda consulta de leitura filtra; confira se o projeto usa extensão do client para isso.
- Erros conhecidos: `P2002` (único violado) → 409; `P2025` (registro não encontrado) → 404; mapeados num lugar só (filtro de exceções ou util do service), nunca no repository.
- Tabela com mais de um campo único: distinga o `P2002` pelo campo (`meta.target`; com driver adapter, como o do `pg`, o campo pode vir em outro lugar do erro, então confira na versão instalada e centralize num util `isUniqueViolationOn(error, campo)`). Sem isso, "e-mail já usado" e "apelido já usado" viram o mesmo 409.

## Testes

- Unitário: repository mockado no service, sem banco; builder e mapper sem mock.
- e2e: banco de teste isolado, `migrate deploy` antes, limpeza entre testes (truncate ou transação revertida).

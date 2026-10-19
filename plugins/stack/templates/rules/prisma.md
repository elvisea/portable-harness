---
paths:
  - "prisma/**"
---

# Prisma: schema e migrations

- Depois de mudar o `schema.prisma`: `prisma format`, `prisma validate` e `prisma generate`, pelo gerenciador do projeto (`pm exec prisma …` ou o script do `package.json`).
- Em monorepo com Turborepo, o `generate` é a tarefa `db:generate` da qual build, typecheck e test dependem; não o embuta em cada script (em paralelo, quebra com `ENOTEMPTY`).
- Criar migration só com `prisma migrate dev --name <descricao>` contra o banco **local**. Ambientes compartilhados (CI, staging, produção) usam `prisma migrate deploy`.
- Nunca `prisma migrate reset` nem `prisma db push --accept-data-loss` fora de banco local descartável. Se o `migrate dev` pedir reset por drift, pare e pergunte.
- Leia o SQL da migration antes do commit. Mudança destrutiva (drop de coluna, troca de tipo, `NOT NULL` sem default em tabela com dados) vai em etapas e com plano no PR.
- Migration já aplicada em ambiente compartilhado não se edita: crie outra.
- Coluna usada em filtro ou ordenação de consulta nova ganha índice (`@@index`).
- Siga as convenções de nome e os campos de auditoria do projeto (ex.: `createdAt`, `updatedAt`, `deletedAt`) conforme o `AGENTS.md`.
- Não altere o schema a partir de um scaffold: model novo é decisão explícita, em commit próprio.

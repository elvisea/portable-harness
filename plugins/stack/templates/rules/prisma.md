---
paths:
  - "prisma/**"
---

# Prisma: schema e migrations

- Depois de mudar o schema: `prisma format`, `prisma validate` e `prisma generate`, pelo gerenciador do projeto (`pm exec prisma …` ou o script do `package.json`).
- O schema é um arquivo só (`prisma/schema.prisma`) ou uma pasta com um `.prisma` por domínio (`prisma/schema/*.prisma`), com `datasource` e `generator` num arquivo base. O projeto aponta a pasta no `prisma.config.ts` ou no `package.json`.
  - Em pasta, o `output` do `generator` é relativo ao arquivo que o declara, um nível abaixo do arquivo único: ajuste o caminho ao mover o generator.
  - Comandos que recebem o schema apontam a pasta (ex.: `migrate diff --to-schema prisma/schema`). Confira na documentação da versão instalada: o Prisma 7 muda o gerador e o `output`.
- Em monorepo com Turborepo, o `generate` é a tarefa `db:generate` da qual build, typecheck e test dependem; não o embuta em cada script (em paralelo, quebra com `ENOTEMPTY`).
- Criar migration só com `prisma migrate dev --name <descricao>` contra o banco **local**. Ambientes compartilhados (CI, staging, produção) usam `prisma migrate deploy`.
- Nunca `prisma migrate reset` nem `prisma db push --accept-data-loss` fora de banco local descartável. Se o `migrate dev` pedir reset por drift, pare e pergunte.
- Leia o SQL da migration antes do commit. Mudança destrutiva (drop de coluna, troca de tipo, `NOT NULL` sem default em tabela com dados) vai em etapas e com plano no PR.
- Migration já aplicada em ambiente compartilhado não se edita: crie outra.
- Coluna usada em filtro ou ordenação de consulta nova ganha índice (`@@index`).
- Siga as convenções de nome e os campos de auditoria do projeto (ex.: `createdAt`, `updatedAt`, `deletedAt`) conforme o `AGENTS.md`.
- Não altere o schema a partir de um scaffold: model novo é decisão explícita, em commit próprio.

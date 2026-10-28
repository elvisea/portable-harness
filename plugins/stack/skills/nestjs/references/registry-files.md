# Arquivos de registro: como evitar conflito entre branches paralelas

"Arquivo de registro" é o arquivo que toda feature edita para se registrar: seed de dev, catálogo de códigos de erro, schema do Prisma, módulo raiz, módulo da CLI, lista de contas de dev. Com duas features em branches paralelas (onda do sdd, sub-issues de um épico, worktrees), cada merge da integração conflita nele. O conflito se resolve à mão e às vezes quebra teste em silêncio (duas features criam a mesma conta de dev com perfis diferentes).

A regra é a mesma para todos: **um arquivo por feature ou domínio, e um índice que só lista**. O índice muda uma linha por feature, e o git resolve linhas novas em pontos diferentes sem conflito.

Divida quando o arquivo já conflitou duas vezes ou quando a onda vai rodar features em paralelo. A divisão é uma issue própria (refactor), antes da onda e não no meio de uma feature.

## Seed de dev

```
src/infra/seed/dev/
  index.ts          // só a lista: export const seeds = [authSeed, agendaSeed, …]
  auth.seed.ts      // um arquivo por feature ou domínio
  agenda.seed.ts
```

- Cada seed é idempotente (`upsert` por chave natural) e independente da ordem, exceto pelas dependências que declara.
- O comando de seed percorre `seeds` em ordem. A feature nova só acrescenta o arquivo e uma linha no índice.

## Contas de dev

- Cada feature cria **as próprias contas**, com nome que leva o ID ou o domínio da feature (`agenda-pro@example.com`, `f03-cliente@example.com`), e nunca altera o perfil de uma conta que o contrato de outra feature usa.
- Conta compartilhada (root, admin) fica no seed da fundação, e o perfil dela não muda depois.
- O `contract.md` cita a conta pelo apelido declarado nos Pré-requisitos. O seed é a fonte do apelido.

## Catálogo de códigos de erro

```ts
// errors/codes/agenda.codes.ts
export const AGENDA_ERROR_CODES = { SLOT_TAKEN: "AGENDA_SLOT_TAKEN" } as const;

// errors/error-code.ts (índice)
export const ErrorCode = { ...AUTH_ERROR_CODES, ...AGENDA_ERROR_CODES } as const;
```

- Prefixo do domínio no valor, para duas features não criarem o mesmo código.
- Um teste do índice falha se dois domínios repetirem uma chave ou um valor.
- Catálogo compartilhado com o front (pacote de contratos): mesma divisão no pacote (`monorepo:contracts`).

## Schema do Prisma

- Prisma com schema em vários arquivos: um `.prisma` por domínio numa pasta (`prisma/schema/`), com o `datasource` e o `generator` num arquivo base. Confira na versão instalada como apontar a pasta (`prisma.config.ts` ou `package.json`); ver [prisma.md](prisma.md).
- Migrations não conflitam por nome (timestamp), mas duas branches que geram migration sobre o mesmo modelo precisam ser serializadas: a segunda regenera a sua depois do merge da primeira.

## Módulo raiz e módulos de CLI

- Um import por linha, na ordem que o arquivo usa (alfabética é a que menos conflita).
- Muitos módulos de feature: um módulo agregador por área (`FeaturesModule` com a lista) e o raiz importa só o agregador.
- Comandos de CLI: o mesmo esquema do seed, um arquivo por feature e um índice.

## Quando não dá para dividir

- Ordene as sub-issues ou as features da onda que tocam o mesmo arquivo de registro (`/flow:epic` → Regras) e liste esses arquivos no `plan.md` de cada fase ("Arquivos de registro").
- Traga a integração para a branch antes de abrir o PR, e rode `gates` depois do merge: teste quebrado por conflito resolvido "limpo" aparece ali.

# Fronteiras de camadas com Biome

Equivalente, em Biome, ao template de ESLint `stack/templates/eslint/next-layers.mjs`, mais a fronteira de dados do Nest. As regras de **o que** cada camada pode importar são as do `stack:nextjs` e do `stack:nestjs` (`references/architecture.md`); aqui está só **como** impor.

## Como o Biome combina overrides

- Cada override tem `includes` (globs, com `!` para excluir) e configura regras só para aqueles arquivos.
- Dois overrides que casam o mesmo arquivo e configuram a **mesma regra**: o **último substitui** as opções do anterior. As listas de padrões não somam (verificado com `noRestrictedImports`).
- Consequência: o bloco mais específico repete os padrões do mais geral e acrescenta os seus, e vem depois dele.
- Em `patterns[].group`, `!` exclui um caminho de um grupo (verificado: `"@/features/*/**"` com `"!@/features/*/domain/**"` libera só o `domain/`).
- As opções aceitas em cada padrão são `group`, `message`, `importNamePattern` e `invertImportNamePattern` (não há `importNames` como no ESLint).

## Next.js (MVVM por feature)

| Arquivos | Proibido |
| --- | --- |
| `features/**` | `@/app/**`; outra feature fora de `domain/` e `routes.ts` |
| `features/**/view/**`, `features/*/components/**` | tudo acima + qualquer `repository` + `@/lib/api` |
| `lib/**` | `@/app/**`, `@/features/**`, `@/components/**` |
| `components/**` | `@/app/**`, `@/features/**` inteiro (sem a exceção de `domain/` e `routes.ts`), qualquer `repository` e `@/lib/api` |

Design atômico (níveis do `stack:nextjs` §5), em `components/` e `features/*/components/`, cada override depois do da sua pasta e com os padrões dela repetidos:

| Arquivos | Proibido a mais |
| --- | --- |
| `…/components/atoms/**` | molecules, organisms e templates |
| `…/components/molecules/**` | organisms e templates |
| `…/components/organisms/**` | templates |
| `components/templates/**` | organisms (template recebe organismo por `children`) |

Cada nível proibido entra com quatro padrões, ancorados na pasta de componentes para não pegar `@/lib/email/templates` nem pacote de terceiros: `**/components/<nível>/**`, `**/components/<nível>`, `../<nível>/**` e `../<nível>` (o vizinho relativo).

- Dentro da própria feature, **import relativo**. O alias `@/features/<f>/…` fica para quem está fora (a página em `app/`, outra feature pelo `domain/`).
- A página em `app/` importa o view-model e a view da feature pelo alias: ela não está em nenhum dos blocos acima.
- O padrão `**/repository` pega também o import relativo (`../../repository`), que é como a view da própria feature tentaria. Para os níveis, `../organisms/**` pega o vizinho relativo e `**/components/organisms/**` pega o alias e o relativo mais longo, sem casar `@/lib/email/templates` (verificado no Biome 2.5).
- Imports só de tipo (`import type`) também são bloqueados. Se a view precisa de um tipo do repository, o tipo mora no `domain/` ou no model do view-model.

## NestJS (camada de dados)

| Arquivos | Proibido |
| --- | --- |
| `apps/api/src/**` menos `repositories/` e a pasta do módulo de banco | `**/prisma.service` |

- A infraestrutura que pode falar com o banco além dos repositories (health check, auditoria) entra como exclusão no `includes` do override (`"!apps/api/src/health/**"`), com o motivo no `AGENTS.md` da API, como pede o `stack:nestjs`.
- Tipos do ORM (`Prisma.TransactionClient`, tipos `Row`) continuam permitidos no service: o padrão bloqueia o **client**, não os tipos.
- Com Drizzle, troque o grupo pelo módulo que exporta o `db` (ex.: `**/database/db`).
- Quando o projeto configura `architecture.dataLayer` no `.harness/config.json`, o gate `architecture` do `gates` é a checagem de referência e o Biome só antecipa o erro no editor. Sem essa chave, o Biome é a única barreira automática.

## Testando uma fronteira nova

1. Crie dois arquivos temporários: um que **deve** ser bloqueado e um vizinho que **não deve**.
2. `pm exec biome lint <pasta> --max-diagnostics=50` e confira que só o primeiro aparece.
3. Apague os temporários. Fronteira sem esse teste costuma bloquear demais (o view-model, por exemplo) ou de menos (o import relativo).

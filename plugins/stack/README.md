# stack

Padrões para projetos Next.js (App Router) e NestJS, sem amarrar a um projeto: o padrão concreto de cada repo vem do próprio repo (módulo de referência, `AGENTS.md`, `.harness/review.md`).

Para NestJS, a estrutura do módulo é **por caso de uso**: um controller (`handle()`), um service (`execute()`) e um docs do Swagger (`applyDecorators`) por rota, cada um com spec. Com qualquer ORM, a arquitetura de acesso a dados também é **padrão do harness**, não sugestão: [skills/nestjs/references/architecture.md](skills/nestjs/references/architecture.md) (controller → service → repository → ORM, com `select`, builder e mapper; Prisma detalhado e equivalentes no Drizzle). O projeto diverge só com ADR.

Para Next.js, a arquitetura de feature (MVVM: `repository/` → `view-model/` → `view/`, rota fina, dados no servidor) e a UI 100% shadcn/ui (em projeto com `components.json`) também são padrão do harness: [skills/nextjs/references/architecture.md](skills/nextjs/references/architecture.md), com as fronteiras cobradas pelo lint ([templates/eslint/next-layers.mjs](templates/eslint/next-layers.mjs)).

| Item              | Tipo     | Quando usar                                                                       |
| ----------------- | -------- | --------------------------------------------------------------------------------- |
| `stack:scaffold`  | skill    | criar módulo/feature nova replicando o módulo de referência do projeto            |
| `stack:nextjs`    | skill    | escrever ou revisar features (repository, view-model, view), páginas, layouts, Server Actions, cache, metadata, Docker |
| `stack:nestjs`    | skill    | escrever ou revisar módulos, camadas (repository, select, builder, mapper), DTOs, erros, config, Prisma, testes, Swagger, IA com o AI SDK |
| `stack:test-guide` | skill  | gerar ou atualizar o `.harness/testing.md`: como **este** projeto testa (runner, camadas, mocks, fixtures, armadilhas), lido pelo `sdd:implement` e pelo `/flow:review` |
| `references/constants.md` | referência | constantes nomeadas em vez de números mágicos: o que vira constante, nome com unidade, onde mora. Comum a `stack:nestjs` e `stack:nextjs` |
| `templates/rules` | modelos  | regras por caminho para o projeto copiar para `.claude/rules/`                    |
| `templates/eslint/next-layers.mjs` | modelo | fronteiras entre camadas e níveis do design atômico de um front Next.js (`no-restricted-imports`), para o `eslint.config.mjs` |
| `templates/docker/nest/`, `templates/docker/next/` | modelo | imagem de produção: `Dockerfile` (+ `entrypoint.sh` com a migração na API) e `.dockerignore`. Ajustes em `skills/nestjs/references/docker.md` e `skills/nextjs/references/docker.md` |
| `templates/next/globals.css` | modelo | tema do Next.js com shadcn: tokens em camadas, paleta neutra que passa na WCAG 2.2 AA e o bloco de base (foco, campo com 16 px, alvo por ponteiro, movimento reduzido, safe areas). Regras em `skills/nextjs/references/design-system.md` |
| `templates/nest/route-order.ts` | modelo | `shadowedRoutes` (com spec): trava a ordem das rotas no `<domínio>.module.spec.ts` com um controller por caso de uso; copie para `src/common/testing/` |
| `typescript`      | LSP      | erros de tipo logo após cada edição, definição e referências em `.ts/.tsx/.js`    |

## Configuração

`.harness/config.json`:

```json
{
  "stack": {
    "reference": { "nest-module": "src/modules/<exemplar>", "next-feature": "features/<exemplar>" },
    "scaffold": { "nest-module": "node scripts/scaffold-module.mjs {Model} {plural} {singular} \"{Tag}\"" }
  }
}
```

`stack.scaffold` é opcional: quando o projeto tem gerador próprio, a skill usa ele.

## LSP de TypeScript

O plugin declara o `typescript-language-server`, mas não instala o binário (plugin do Claude Code não tem etapa de instalação). Instale uma vez por máquina, com o gerenciador que preferir:

```bash
npm i -g typescript-language-server typescript   # ou: pnpm add -g, yarn global add, bun add -g
```

O servidor usa o `typescript` do `node_modules` do projeto quando existe; o global é o fallback. Sem o binário, só o LSP fica inativo; o resto do plugin funciona. O `harness doctor` avisa quando falta.

## Regras por caminho

Plugins não carregam `.claude/rules/`. Copie os modelos que fazem sentido de `plugins/stack/templates/rules/` (no clone do agent-harness ou no cache de plugins do Claude Code) para `.claude/rules/` do projeto e ajuste os `paths:` à estrutura dele. Também dá para pedir ao Claude: "copie as regras de `stack/templates/rules` que servem para este projeto". Mantenha o nome do arquivo: o `harness doctor` avisa quando uma rule com o nome de um modelo difere do modelo atual (o frontmatter `paths:` não conta). Rule adaptada de propósito: dê outro nome a ela ou cale o aviso com `conventions.ignore: ["rules-template"]`, que vale para todas as rules de uma vez.

| Modelo                 | `paths:`                                                          |
| ---------------------- | ----------------------------------------------------------------- |
| `nest-controllers.md`  | `src/**/*.controller.ts`, `src/**/docs/*.ts`                      |
| `nest-services.md`     | `src/**/services/**`, `src/**/*.service.ts`, `src/**/mappers/**`  |
| `nest-repositories.md` | `src/**/repositories/**`                                          |
| `nest-dto.md`          | `src/**/*.dto.ts`, `src/**/dto(s)/**`                             |
| `next-app-router.md`   | `app/**/*.tsx`, `src/app/**`                                      |
| `next-ui.md`           | `components/**/*.tsx`, `features/**/*.tsx` (e com `src/`), `**/app/globals.css`, `**/src/app/globals.css` |
| `prisma.md`            | `prisma/**`                                                       |

A skill comunitária `nestjs-best-practices` (`kadajett/agent-nestjs-skills`) complementa `stack:nestjs`.

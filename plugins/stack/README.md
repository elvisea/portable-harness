# stack

Padrões para projetos Next.js (App Router) e NestJS, sem amarrar a um projeto: o padrão concreto de cada repo vem do próprio repo (módulo de referência, `AGENTS.md`, `.harness/review.md`).

| Item              | Tipo     | Quando usar                                                                       |
| ----------------- | -------- | --------------------------------------------------------------------------------- |
| `stack:scaffold`  | skill    | criar módulo/feature nova replicando o módulo de referência do projeto            |
| `stack:nextjs`    | skill    | escrever ou revisar páginas, layouts, Server Actions, cache, metadata, Docker     |
| `stack:nestjs`    | skill    | escrever ou revisar módulos, DTOs, erros, config, Prisma, testes, Swagger         |
| `templates/rules` | modelos  | regras por caminho para o projeto copiar para `.claude/rules/`                    |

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

## Regras por caminho

Plugins não carregam `.claude/rules/`. Copie os modelos que fazem sentido de `plugins/stack/templates/rules/` (no clone do agent-harness ou no cache de plugins do Claude Code) para `.claude/rules/` do projeto e ajuste os `paths:` à estrutura dele. Também dá para pedir ao Claude: "copie as regras de `stack/templates/rules` que servem para este projeto".

| Modelo                 | `paths:`                                   |
| ---------------------- | ------------------------------------------ |
| `nest-controllers.md`  | `src/**/*.controller.ts`                   |
| `nest-dto.md`          | `src/**/*.dto.ts`, `src/**/dto(s)/**`      |
| `next-app-router.md`   | `app/**/*.tsx`, `src/app/**`               |
| `prisma.md`            | `prisma/**`                                |

A skill comunitária `nestjs-best-practices` (`kadajett/agent-nestjs-skills`) complementa `stack:nestjs`.

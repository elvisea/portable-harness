# Turborepo

Confira a versão (`pm exec turbo --version`) e a doc dela antes de usar uma opção nova: o pacote traz a doc em `node_modules/turbo/docs/` (busque nela com Grep).

## `turbo.json` de referência

```json
{
  "$schema": "https://turborepo.dev/schema.json",
  "tasks": {
    "db:generate": { "inputs": ["prisma/**", "prisma.config.ts", "package.json"], "outputs": ["src/generated/**"] },
    "build": {
      "dependsOn": ["^build", "db:generate"],
      "outputs": ["dist/**", ".next/**", "!.next/cache/**"]
    },
    "typecheck": { "dependsOn": ["^build", "db:generate"] },
    "test": { "dependsOn": ["^build", "db:generate"], "outputs": ["coverage/**"] },
    "test:e2e": { "dependsOn": ["^build", "db:generate"], "env": ["DATABASE_URL"], "cache": false },
    "dev": { "dependsOn": ["^build", "db:generate"], "cache": false, "persistent": true }
  }
}
```

- `^build`: roda o `build` das **dependências** antes (o pacote compilado). Sem o `^`, seria o `build` do próprio workspace.
- `outputs`: o que o cache guarda e restaura. Tarefa que gera arquivo sem `outputs` "passa" no cache, mas não devolve o arquivo.
- `inputs` (opcional): restringe o que invalida o cache (ex.: ignorar `*.md`).
- `persistent: true` + `cache: false` em servidor de desenvolvimento.
- **Client do Prisma numa tarefa só:** o app com Prisma tem o script `"db:generate": "prisma generate"`, e `build`, `typecheck`, `test` e `dev` dependem de `db:generate`; nenhum desses scripts roda `prisma generate` por conta própria. Com o `generate` dentro de cada script, `turbo run typecheck test build` gera o client três vezes em paralelo na mesma pasta e quebra (`ENOTEMPTY: rmdir src/generated/prisma/…`) assim que há muitos models. Ajuste os caminhos ao projeto: `outputs` é o `output` do schema (troque `src/generated/**`; com caminho errado, o cache "passa" sem devolver o client) e `inputs` cobre o schema onde ele estiver. O `package.json` entra nos `inputs` para que subir a versão do `prisma` gere de novo. Workspace sem o script `db:generate` não roda a tarefa.
- Formatação e lint rodam na raiz (Biome é rápido e já percorre tudo); não precisam de tarefa no turbo.

## Variáveis de ambiente (modo estrito)

O Turbo 2 roda as tarefas com **só** as variáveis declaradas:

| Onde | Para quê |
| --- | --- |
| `tasks.<t>.env` | variáveis que mudam o resultado da tarefa (entram no hash do cache) |
| `globalEnv` | as que mudam todas as tarefas |
| `tasks.<t>.passThroughEnv` / `globalPassThroughEnv` | repassadas sem entrar no hash (tokens, caminhos de máquina) |

- Next: `NEXT_PUBLIC_*` são inferidas sozinhas no workspace Next. Variável de servidor que o `next build` lê (ex.: `API_URL`) precisa ser declarada.
- Nest e testes: nada é inferido. `DATABASE_URL`, `REDIS_URL` do e2e → `env` da tarefa.
- Sintoma: funciona com `pm run <script>` dentro do app e falha com `turbo run`. Confira com `pm exec turbo run <t> --dry=json` (lista as variáveis consideradas).
- `--env-mode=loose` resolve na hora, mas esconde o problema e quebra o cache. Não use como correção.

## Filtros

| Seletor | Seleciona |
| --- | --- |
| `--filter=web` | só o `web` |
| `--filter=web...` | o `web` e as dependências dele (o que ele usa) |
| `--filter=...shared` | o `shared` e quem depende dele |
| `--filter=./apps/*` | por pasta |
| `--filter=...[origin/main]` | o que mudou desde a `main`, mais os dependentes |
| `--affected` | atalho do anterior, comparando com a branch padrão |

No CI, `--affected` e `[origin/main]` precisam do histórico: `actions/checkout` com `fetch-depth: 0`. Workflow por app com `paths:` (veja `monorepo:deploy`) dispensa o `--affected` e deixa o histórico raso.

## Cache

- Local em `.turbo/` (no `.gitignore`). `--force` ignora o cache; útil para provar que um erro não é cache velho.
- Remote cache (Vercel ou self-hosted) só com decisão do projeto: guarda saídas de build fora da máquina.
- Diagnóstico: `--dry=json` (o que rodaria e o hash), `--summarize` (por que deu miss), `pm exec turbo ls` (workspaces que o turbo vê).

## Docker: `turbo prune`

`pm exec turbo prune <app> --docker` gera `out/json` (só os `package.json` + lockfile podado) e `out/full` (o código necessário). Permite instalar dependências numa camada que só invalida quando o lockfile muda. Alternativa mais simples com pnpm: `pnpm deploy` (veja `monorepo:deploy`).

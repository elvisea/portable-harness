# Imagem Docker de produção (NestJS)

Modelos em `plugins/stack/templates/docker/nest/`: `Dockerfile`, `entrypoint.sh` (vai em `docker/entrypoint.sh`) e `.dockerignore`. Eles seguem o que as APIs que já usam o harness convergiram, e o `harness release` publica a imagem que sai deles. Copie e ajuste os pontos marcados com `AJUSTE`. Monorepo com Turborepo segue o `monorepo:deploy`, que builda a partir da raiz e tem o próprio modelo (Alpine, sem entrypoint de migração). A divergência é deliberada: lá o deploy e as migrações são do pipeline do monorepo.

## Pré-requisitos (Prisma)

- `prisma` e `@prisma/client` em `dependencies`, e `"postinstall": "prisma generate"` no `package.json`: o install `--prod` do runner gera o client e o entrypoint roda o `migrate deploy`.
- `prisma.config.ts` que não dependa de devDependency: sem `import "dotenv/config"` no caminho do `generate`, e com `DATABASE_URL` lido de `process.env` (com fallback, porque no build a variável não existe).
- pnpm ≥ 10: os pacotes do Prisma em `onlyBuiltDependencies` (no `pnpm-workspace.yaml`), senão o postinstall deles não roda.

## O que o modelo garante

| Item | Por quê |
|---|---|
| `base → builder → runner` | o runner não leva compilador, fontes nem devDependencies |
| Debian slim com a versão exata do Node (`node:<x.y.z>-bookworm-slim`, a do `.nvmrc`) | glibc é o caminho sem surpresa para os binários nativos do Prisma (no Alpine, exige openssl e o binário musl) |
| Lockfile congelado (com `pnpm-workspace.yaml` e `.npmrc`, que levam overrides); só deps de produção no runner | imagem menor e reproduzível. O CLI do Prisma fica em `dependencies`, porque o entrypoint migra |
| `HUSKY=0 LEFTHOOK=0` | o `prepare` com hook de git não quebra o install |
| `tini` como PID 1 | repassa o SIGTERM do deploy ao Node e recolhe processos órfãos |
| Usuário `nestjs` 1001:`nodejs` 1001, sem shell | o processo não roda como root |
| `HEALTHCHECK` com `node -e fetch` em `127.0.0.1` | o deploy espera o container ficar *healthy*. `localhost` pode resolver para `::1`, e a imagem slim não tem `wget`/`curl` |
| `start-period` de 40 s | cobre o `migrate deploy` do entrypoint |
| Migração no `ENTRYPOINT`, app no `CMD`, com `exec "$@"` | trocar o `CMD` (`docker run … node dist/scripts/x.js`) não pula a migração, e erro de migração derruba o container |
| `.dockerignore` com `.env*`, chaves e pastas de ferramenta | nenhum segredo nem `.git`/`.claude` dentro da imagem |

## Versão do Node na imagem

O modelo fixa a versão exata (`node:24.22.1-bookworm-slim`), não só a major. Com `node:24-bookworm-slim`, o Node da imagem é o do Docker Hub **no dia do build**: app sem deploy há semanas segue com aquele Node, com CVE corrigido ou não, e o `pm audit` não vê essa camada. Com a versão no `FROM`, o `harness deps` (ecossistema `docker`) abre o PR do patch.

- `.nvmrc`, `engines.node`, o `FROM` e o Node do CI com a mesma versão; o patch do Node chega num PR só.
- Opcional: `@sha256:<digest>` no fim do `FROM`.
- Reconstrua e publique a imagem periodicamente (ex.: mensal), mesmo sem mudança de código, para pegar as correções da base.
- Major do Node é migração de plataforma (`qa:deps-update` → `references/major-migration.md`); o bot não a propõe.

## Ajustes por projeto

- **Porta e rota de health:** `ENV PORT`, `EXPOSE` e a URL do `HEALTHCHECK` (`/health`, `/api/health`, `/health/live`).
- **Caminho do `main.js`:** `dist/main.js`, ou `dist/src/main.js` se o build também compila pastas fora de `src/`.
- **ORM:**
  - Prisma: é o modelo.
  - Drizzle: no `entrypoint.sh`, troque o `prisma migrate deploy` pelo migrator compilado (`node dist/database/migrate.js`). Tire do Dockerfile o `prisma.config.ts`, a pasta `prisma` e o `openssl`, e o Alpine passa a ser opção.
  - Sem banco: apague o bloco de migração e o `PRISMA_HIDE_UPDATE_MESSAGE`.
- **Seed:** só com `RUN_SEEDS_ON_BOOT=true`, e de um script compilado em `dist/`. Seed que precisa de `tsx` e de `src/` não roda no runner: rode-o pelo pipeline ou à mão.
- **Gerenciador** (os comandos são os do `pm`, ver `docs/package-managers.md` do harness):

  | | builder | runner | limpeza |
  |---|---|---|---|
  | pnpm (modelo) | `pnpm install --frozen-lockfile` | `pnpm install --frozen-lockfile --prod` | `pnpm store prune` |
  | npm | `npm ci` | `npm ci --omit=dev` | `npm cache clean --force` |
  | yarn ≥ 4 | `yarn install --immutable` | `yarn workspaces focus --production` (no 2 e no 3, com o plugin workspace-tools) | `yarn cache clean` |
  | bun | `bun install --frozen-lockfile` | `bun install --frozen-lockfile --production` | — |

  Troque também o lockfile nos `COPY` e, sem pnpm/yarn, tire o `corepack enable`.

## Conferir

```bash
docker build -t app:teste .
# Sem um banco acessível, pule a migração; com banco, passe o DATABASE_URL dele e confira o migrate no log.
docker run --rm -d --name app-teste --env-file .env.example -e SKIP_MIGRATIONS=true -p 3000:3000 app:teste
docker inspect --format '{{.State.Health.Status}}' app-teste   # healthy depois do start-period
docker exec app-teste id                                       # uid=1001(nestjs)
docker stop app-teste                                          # para em segundos (tini repassa o SIGTERM)
docker run --rm -e DATABASE_URL=postgresql://x:y@127.0.0.1:1/z app:teste node -e 1; echo $?   # 1: migração falha derruba
```

O `qa:release-check` sobe a imagem e confere o healthcheck antes da release (com banco de teste, ou `SKIP_MIGRATIONS=true`).

## Repo que já tem Dockerfile

Compare com o modelo item a item e traga o que falta num PR próprio (`build(docker): …`). Os furos mais comuns são HEALTHCHECK ausente (o deploy espera para sempre), migração no `CMD` e um `.dockerignore` que deixa passar `.env`, `.git` ou `.claude`. Divergência deliberada, como Alpine com Drizzle, fica registrada num comentário do próprio Dockerfile.

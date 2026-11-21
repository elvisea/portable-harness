# Imagem Docker de produção (Next.js)

Modelos em `plugins/stack/templates/docker/next/`: `Dockerfile` e `.dockerignore`. Eles seguem o que os fronts que já usam o harness convergiram, e o `harness release` publica a imagem que sai deles. Copie e ajuste os pontos marcados com `AJUSTE`. Monorepo com Turborepo segue o `monorepo:deploy`, que builda a partir da raiz (`outputFileTracingRoot`) e embute `NEXT_PUBLIC_API_URL` por `ARG`, com uma imagem por ambiente. A divergência é deliberada: lá o front fala direto com a API pública.

## O que o modelo garante

| Item | Por quê |
|---|---|
| `output: "standalone"` no `next.config` | o runner leva só o `server.js` e as dependências que o build rastreou |
| `base → deps → dev → builder → runner` | o estágio `dev` serve o compose de desenvolvimento (`target: dev`); a produção não passa por ele |
| Alpine com a versão exata do Node (`node:<x.y.z>-alpine<3.zz>`, a do `.nvmrc`), lockfile congelado | imagem pequena e reproduzível; o Node não muda com o dia do build |
| Imagem independente do ambiente | URL de API e segredos vêm em runtime (Server Components, proxy). A mesma imagem vale para staging e produção |
| Usuário `nextjs` 1001:`nodejs` 1001 | o processo não roda como root |
| `HOSTNAME=0.0.0.0`, `PORT=3000` | o `server.js` escuta fora do container |
| `HEALTHCHECK` com `wget --spider` em `127.0.0.1` | o deploy espera o container ficar *healthy*. `localhost` pode resolver para `::1` |
| `public` e `.next/static` copiados à parte | o standalone não os inclui |
| `NEXT_TELEMETRY_DISABLED=1` | o build não manda telemetria |

## Versão do Node na imagem

O modelo fixa a versão exata (`node:24.22.1-alpine3.24`), não só a major. Com `node:24-alpine`, o Node da imagem é o do Docker Hub **no dia do build**: app sem deploy há semanas segue com aquele Node, com CVE corrigido ou não, e o `pm audit` não vê essa camada. Com a versão no `FROM`, o `harness deps` (ecossistema `docker`) abre o PR do patch.

- `.nvmrc`, `engines.node`, o `FROM` e o Node do CI com a mesma versão; o patch do Node chega num PR só.
- Opcional: `@sha256:<digest>` no fim do `FROM`.
- Reconstrua e publique a imagem periodicamente (ex.: mensal), mesmo sem mudança de código, para pegar as correções da base.
- Major do Node é migração de plataforma (`qa:deps-update` → `references/major-migration.md`); o bot não a propõe.

## Ajustes por projeto

- **Rota do healthcheck:** uma rota pública que responde 200 (`/`, `/login`). Rota que redireciona para login responde 307 e o `--spider` aceita; rota protegida que devolve 401 não serve.
- **Sem pasta `public`:** apague a linha de cópia.
- **Variável exigida no build:** se a validação de env do projeto (ex.: `config/env.server.ts`) exige a URL da API no build, passe um marcador só no `RUN` do build (`API_URL=http://api.build.invalid pnpm run build`), nunca o valor real.
  - `NEXT_PUBLIC_*` é embutido no bundle, então a imagem passa a depender do ambiente (`ARG` + uma imagem por ambiente). Prefira ler em runtime no servidor.
- **Gerenciador:** como na tabela do `stack:nestjs` → `references/docker.md` (só o install do `deps`; o runner não instala nada).
- **Runtime Bun** (projeto com `.bun-version`, `bun --bun run`): `FROM oven/bun:<versão do .bun-version>-alpine` em todos os estágios, `COPY package.json bun.lock ./` e `bun install --frozen-lockfile` no `deps`, `bun run build` no builder e `CMD ["bun", "server.js"]`. Sem `corepack enable`. O `HEALTHCHECK` com `wget` continua valendo (a imagem é Alpine).

## Conferir

```bash
docker build -t web:teste .
docker run --rm -d --name web-teste -p 3000:3000 web:teste
docker inspect --format '{{.State.Health.Status}}' web-teste   # healthy depois do start-period
docker exec web-teste id                                       # uid=1001(nextjs)
docker stop web-teste
```

## Repo que já tem Dockerfile

Compare com o modelo e traga o que falta num PR próprio (`build(docker): …`). Os furos mais comuns são HEALTHCHECK ausente, URL real embutida no build e um `.dockerignore` sem `.env*`. Divergência deliberada fica registrada num comentário do próprio Dockerfile.

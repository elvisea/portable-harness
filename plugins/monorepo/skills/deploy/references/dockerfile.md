# Dockerfiles de app do monorepo

Os dois modelos assumem pnpm (versão do `packageManager`), Turborepo e o build a partir da raiz. Troque `<app>`, a porta e a imagem do Node pela versão exata do `.nvmrc` (ver [Versão do Node na imagem](#versão-do-node-na-imagem)).

## API Node (NestJS)

```dockerfile
# docker build -f apps/api/Dockerfile -t <repo>-api .
FROM node:<x.y.z>-alpine<3.zz> AS build
RUN npm install -g pnpm@<versão do packageManager>
WORKDIR /repo
ENV LEFTHOOK=0
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=api...
RUN pnpm --filter api deploy --prod /out

FROM node:<x.y.z>-alpine<3.zz>
WORKDIR /app
ENV NODE_ENV=production PORT=3001
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1
CMD ["node", "dist/main.js"]
```

- `pnpm deploy` copia o app (com o `dist/` recém-compilado), as dependências de produção e os pacotes internos **já compilados** (por isso o `turbo run build` antes). Confirme que o `dist/` do pacote interno está em `/out/node_modules/<pacote>/`.
- Se o `package.json` do app ou do pacote tiver o campo `files`, ele precisa incluir `dist`: o `deploy` respeita essa lista.
- Versões antigas do pnpm pedem `--legacy` ou `injectWorkspacePackages: true` (erro `ERR_PNPM_DEPLOY_NONINJECTED_WORKSPACE`); no pnpm 12 não precisa.
- `LEFTHOOK=0` (ou equivalente do hook do projeto): sem `.git` no build, o postinstall do gerenciador de hooks falha.
- O endpoint `/health` é do app (um controller simples, sem dependência externa, ou com checagem do banco se o projeto quiser readiness).
- Prisma: `prisma generate` no build (antes do `deploy`) e o client gerado copiado para a imagem final, conforme o `output` do schema (Prisma 7 gera dentro do projeto).

## Next.js (standalone)

```dockerfile
# docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://api.exemplo -t <repo>-web .
FROM node:<x.y.z>-alpine<3.zz> AS build
RUN npm install -g pnpm@<versão do packageManager>
WORKDIR /repo
ENV LEFTHOOK=0 NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN pnpm install --frozen-lockfile
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN pnpm turbo run build --filter=web...

FROM node:<x.y.z>-alpine<3.zz>
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/" >/dev/null || exit 1
CMD ["node", "apps/web/server.js"]
```

`next.config.ts`:

```ts
import path from "node:path";
export default {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../../"), // raiz do monorepo: inclui os pacotes internos
};
```

- No monorepo, o standalone reproduz a árvore a partir da raiz: o servidor fica em `apps/web/server.js`, e `static`/`public` vão para `apps/web/.next/static` e `apps/web/public`.
- Sem pasta `public/` no app, remova a linha que a copia (o `COPY` falha com origem inexistente).
- `NEXT_PUBLIC_*` via `ARG` no estágio de build. O Turbo repassa essas variáveis para o `next build` sozinho (inferência de framework); variável de servidor que o build lê precisa estar no `env` da tarefa no `turbo.json`.

## Versão do Node na imagem

`FROM node:<x.y.z>-alpine<3.zz>` com a versão **exata**, por exemplo `node:24.22.1-alpine3.24`. Opcional: `@sha256:<digest>` no fim, para a imagem não mudar nem com o mesmo tag republicado.

- **Por quê:** `node:24-alpine` é uma tag flutuante. O Node da imagem é o que estava no Docker Hub **no dia do build**: uma app sem deploy há semanas segue com o Node daquele dia, com CVE corrigido ou não, e o `pm audit` não vê essa camada. Com a versão no `FROM`, o bot de dependências (`harness deps`, ecossistema `docker`) abre o PR do patch, e o Node de produção fica no diff.
- **Uma versão só:** `.nvmrc`, `engines.node`, o `FROM` dos estágios e o Node do CI (o `setup-node` lê o `.nvmrc`) andam juntos. Patch do Node vem num PR só, com os quatro.
- **Rebuild periódico:** mesmo sem mudança de código, reconstrua e publique a imagem (ex.: mensal) para pegar as correções do Alpine e das camadas de sistema.
- **Major do Node** não vem pelo bot (o `harness deps` ignora a major de `node`): é migração de plataforma, com issue própria (`qa:deps-update` → `references/major-migration.md`).

O `harness doctor` avisa quando um `FROM node:` tem só a major (convenção `node-image-pinned`).

## Camadas e cache

O `COPY . .` antes do install invalida a camada de dependências a cada mudança de código. Quando o tempo de build pesar:

- `turbo prune <app> --docker` num estágio inicial e `COPY out/json` + lockfile antes do install, `COPY out/full` depois; ou
- `pnpm fetch` com só o lockfile copiado, depois `pnpm install --offline`.

No GitHub Actions, `cache-from/cache-to: type=gha,scope=<app>` no `docker/build-push-action` já reaproveita camadas entre execuções.

## Erros comuns

| Sintoma | Causa |
| --- | --- |
| `Cannot find module '@escopo/shared'` no container da API | pacote interno não compilado antes do `deploy`, ou não declarado no `package.json` do app (`workspace-check`) |
| `Cannot find module '/app/dist/main.js'` | `files` do `package.json` do app sem `dist` |
| CSS/JS do Next em 404 | `.next/static` não copiado, ou copiado para o caminho errado no monorepo |
| Container `unhealthy` mas o app responde | healthcheck com `localhost` resolvendo `::1`; use `127.0.0.1` |
| `ERR_PNPM_IGNORED_BUILDS` no build | dependência com script de instalação fora de `allowBuilds` |
| `minimumReleaseAge` no build | lockfile com versão recém-publicada; o build no CI usa a mesma política do dev |
| `NEXT_PUBLIC_*` vazia em produção | passada como variável de runtime em vez de `--build-arg` |

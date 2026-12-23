# syntax=docker/dockerfile:1
# Modelo do agent-harness para front Next.js (stack:nextjs → references/docker.md).
# Exige `output: "standalone"` no next.config. Os pontos a ajustar estão marcados com AJUSTE.
# Este modelo usa pnpm e Node; a variante em Bun está na referência.

# AJUSTE: a versão exata do .nvmrc (e do engines e do CI). Tag só com a major = Node do dia do build
# (stack:nextjs → references/docker.md). O bot de dependências abre o PR de patch.
FROM node:24.22.1-alpine3.24 AS base
WORKDIR /app
RUN corepack enable
# Hooks de git (husky, lefthook) no `prepare` não têm o que instalar na imagem.
ENV NEXT_TELEMETRY_DISABLED=1 HUSKY=0 LEFTHOOK=0

FROM base AS deps
# O pnpm-workspace.yaml (e o .npmrc) levam overrides e configurações do pnpm; o `*` deixa passar quando não existem.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml* .npmrc* ./
RUN pnpm install --frozen-lockfile

# Estágio do compose de desenvolvimento (`target: dev`); a imagem de produção não passa por ele.
FROM deps AS dev
COPY . .
CMD ["pnpm", "run", "dev"]

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Imagem independente do ambiente: URL de API e segredos vêm em runtime (Server Components, proxy).
# AJUSTE: se a validação de env do projeto exige uma variável no build, passe um marcador só neste RUN
# (ex.: API_URL=http://api.build.invalid pnpm run build), nunca o valor real.
RUN pnpm run build

FROM base AS runner
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
# AJUSTE: apague a linha do public se o app não tem a pasta.
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
# 127.0.0.1 e não localhost (que pode resolver para ::1). AJUSTE: uma rota pública que responde 200.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -q --spider "http://127.0.0.1:${PORT}/" || exit 1
CMD ["node", "server.js"]

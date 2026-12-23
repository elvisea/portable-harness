# syntax=docker/dockerfile:1
# Modelo do agent-harness para API NestJS (stack:nestjs → references/docker.md).
# Os pontos a ajustar estão marcados com AJUSTE. Este modelo usa pnpm; npm, yarn e bun estão na referência.

# AJUSTE: a versão exata do .nvmrc (e do engines e do CI). Tag só com a major = Node do dia do build
# (stack:nestjs → references/docker.md). Debian slim (glibc): o caminho sem surpresa para os binários nativos do Prisma.
FROM node:24.22.1-bookworm-slim AS base
WORKDIR /app
RUN corepack enable
# Hooks de git (husky, lefthook) no `prepare` não têm o que instalar na imagem.
ENV HUSKY=0 LEFTHOOK=0

FROM base AS builder
# O postinstall roda `prisma generate`: schema e config entram antes do install. O pnpm-workspace.yaml
# (e o .npmrc) levam overrides e configurações do pnpm; o `*` deixa o COPY passar quando não existem.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml* .npmrc* prisma.config.ts ./
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm run build

FROM base AS runner
# openssl: Prisma CLI. ca-certificates: TLS de serviços externos. tini: PID 1 (abaixo).
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates tini \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --gid 1001 nodejs \
  && useradd --uid 1001 --gid nodejs --shell /usr/sbin/nologin --create-home nestjs
# AJUSTE: a porta da API.
ENV NODE_ENV=production \
    PORT=3000 \
    PRISMA_HIDE_UPDATE_MESSAGE=1
# Só deps de produção: o CLI do Prisma fica em `dependencies` (o entrypoint roda o `migrate deploy`).
COPY --chown=nestjs:nodejs package.json pnpm-lock.yaml pnpm-workspace.yaml* .npmrc* prisma.config.ts ./
COPY --chown=nestjs:nodejs prisma ./prisma
RUN pnpm install --frozen-lockfile --prod && pnpm store prune && chown -R nestjs:nodejs /app
COPY --from=builder --chown=nestjs:nodejs /app/dist ./dist
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/docker-entrypoint.sh
USER nestjs
EXPOSE 3000
# 127.0.0.1 e não localhost (que pode resolver para ::1). O start-period cobre o `migrate deploy`.
# AJUSTE: a rota de health da API.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# tini como PID 1 repassa os sinais (SIGTERM do deploy) ao Node e recolhe processos órfãos.
ENTRYPOINT ["/usr/bin/tini", "--", "docker-entrypoint.sh"]
# AJUSTE: dist/src/main.js se o build também compila pastas fora de src/ (ex.: scripts/).
CMD ["node", "dist/main.js"]

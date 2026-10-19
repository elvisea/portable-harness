#!/bin/sh
# Modelo do agent-harness (stack:nestjs → references/docker.md). Vai em docker/entrypoint.sh.
# Migra antes de subir. Erro de migração derruba o container: o deploy não fica healthy e volta a versão.
set -e

if [ "${SKIP_MIGRATIONS:-false}" != "true" ]; then
  # AJUSTE: Drizzle → node dist/database/migrate.js; API sem banco → apague este bloco.
  node_modules/.bin/prisma migrate deploy
fi

# Seed no boot só quando pedido (ambiente novo). AJUSTE: o seed compilado do projeto, ou apague.
if [ "${RUN_SEEDS_ON_BOOT:-false}" = "true" ]; then
  node dist/scripts/run-seeds.js
fi

# exec: o Node assume o processo, e o tini repassa os sinais direto para ele.
exec "$@"

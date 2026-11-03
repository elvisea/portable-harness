#!/bin/sh
# Publica um serviço do compose numa tag e volta para a anterior se não ficar saudável.
# Uso (na pasta do docker-compose.yml, no servidor): sh ./deploy.sh <serviço> <tag>
# A tag de cada serviço fica no .env como <SERVIÇO>_TAG (api → API_TAG).
# Deploys simultâneos (api e web ao mesmo tempo) esperam um pelo outro: o .env é compartilhado.
set -eu

svc="${1:?uso: deploy.sh <serviço> <tag>}"
tag="${2:?uso: deploy.sh <serviço> <tag>}"
timeout="${DEPLOY_WAIT_TIMEOUT:-120}"
lock_wait="${DEPLOY_LOCK_TIMEOUT:-600}"
var="$(printf '%s' "$svc" | tr 'a-z-' 'A-Z_')_TAG"
lock=".deploy.lock"

# Trava portátil (mkdir é atômico): um deploy por vez nesta pasta.
waited=0
until mkdir "$lock" 2> /dev/null; do
  if [ "$waited" -ge "$lock_wait" ]; then
    echo "deploy: outro deploy segura $lock há ${lock_wait}s; se não houver nenhum rodando, apague a pasta" >&2
    exit 1
  fi
  sleep 2
  waited=$((waited + 2))
done
trap 'rmdir "$lock" 2> /dev/null || true' EXIT INT TERM

touch .env
prev="$(grep -E "^${var}=" .env | tail -n 1 | cut -d= -f2- || true)"

# Reescreve o .env sem a linha do serviço e, se houver valor, com a nova. Escreve num arquivo ao
# lado (mesmo disco, mesmo modo) e troca com mv: o .env nunca fica pela metade.
set_tag() {
  tmp="$(mktemp ./.env.XXXXXX)"
  cp -p .env "$tmp"
  {
    grep -vE "^${var}=" .env || true
    if [ -n "$1" ]; then printf '%s=%s\n' "$var" "$1"; fi
  } > "$tmp"
  mv "$tmp" .env
}

up() {
  docker compose up -d --wait --wait-timeout "$timeout" "$svc"
}

# Depois de um deploy saudável, o host guarda duas versões do serviço: a atual e a anterior ($prev), que o
# rollback usa sem pull. As outras tags do mesmo repositório de imagem saem; imagens de outros repositórios
# não são tocadas (por isso não `prune -a`). Premissa: o repositório da imagem é deste serviço neste stack
# (outro stack no host com o mesmo repositório perde as tags que não estiverem em uso). O que fica é decidido
# pelo ID da imagem, não pelo nome (docker.io/acme/api e acme/api são a mesma). Imagem em uso, o rmi recusa.
# Redeploy da mesma tag ($prev = $tag): guarda só ela.
prune_old() {
  image="$(docker compose config --images "$svc" 2> /dev/null | head -n 1)" || return 0
  case "$image" in "" | *@*) return 0 ;; esac  # sem imagem ou fixada por digest: nada a escolher
  case "${image##*/}" in *:*) ;; *) return 0 ;; esac # sem tag explícita (o ":" antes da última "/" é da porta)
  repo="${image%:*}"
  keep="$(docker image inspect -f '{{.Id}}' "$image" 2> /dev/null)" || return 0
  [ -n "$keep" ] || return 0
  if [ -n "$prev" ] && [ "$prev" != "$tag" ]; then
    keep="$keep $(docker image inspect -f '{{.Id}}' "$repo:$prev" 2> /dev/null || true)"
  fi
  # O ID de cada candidato vem do mesmo `inspect` (o formato do ID da listagem muda com o image store).
  docker images "$repo" --format '{{.Repository}}:{{.Tag}}' 2> /dev/null |
    while IFS= read -r ref; do
      case "$ref" in "" | *":<none>") continue ;; esac
      id="$(docker image inspect -f '{{.Id}}' "$ref" 2> /dev/null)" || continue
      case " $keep " in *" $id "*) continue ;; esac
      docker rmi "$ref" > /dev/null 2>&1 || true
    done
  docker image prune -f > /dev/null 2>&1 || true
}

set_tag "$tag"
if docker compose pull "$svc" && up; then
  echo "deploy: $svc em $tag (antes: ${prev:-nenhuma})"
  prune_old || true
  exit 0
fi

echo "deploy: $svc não ficou saudável em $tag" >&2
docker compose logs --tail 50 "$svc" >&2 || true

if [ -z "$prev" ]; then
  echo "deploy: primeiro deploy de $svc; nada para voltar (a tag $tag saiu do .env)" >&2
  set_tag ""
elif [ "$prev" = "$tag" ]; then
  echo "deploy: $svc já estava em $tag; não há versão diferente para voltar" >&2
else
  echo "deploy: voltando $svc para $prev" >&2
  set_tag "$prev"
  # Sem pull: a imagem anterior já está no servidor (o registry pode ser justamente o problema).
  up || echo "deploy: a versão anterior também não ficou saudável; intervenção manual" >&2
fi
exit 1

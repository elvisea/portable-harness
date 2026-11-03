# Deploy em VPS com Docker Compose

## `deploy/docker-compose.yml`

```yaml
# Roda no servidor em /opt/<repo>. As tags vêm do .env, gravado pelo deploy.sh.
services:
  api:
    image: ${IMAGE_PREFIX:?}-api:${API_TAG:-nenhuma}
    restart: unless-stopped
    env_file: [.env.api]
    environment:
      PORT: 3001
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:3001/health >/dev/null || exit 1"]
      interval: 15s
      timeout: 3s
      start_period: 20s
      retries: 3

  web:
    image: ${IMAGE_PREFIX:?}-web:${WEB_TAG:-nenhuma}
    restart: unless-stopped
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:3000/ >/dev/null || exit 1"]
      interval: 15s
      timeout: 3s
      start_period: 20s
      retries: 3

  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports: ["80:80", "443:443", "443:443/udp"]
    environment:
      WEB_DOMAIN: ${WEB_DOMAIN:?}
      API_DOMAIN: ${API_DOMAIN:?}
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config

volumes:
  caddy_data:
  caddy_config:
```

- As tags usam `:-nenhuma`, não `:?`: o compose interpola o arquivo inteiro mesmo num `pull api`, e uma tag obrigatória do `web` ainda não publicado faria o primeiro deploy da `api` falhar.
- Sem `depends_on` entre os apps: cada um é publicado sozinho e o proxy tolera um deles fora do ar por instantes.
- Os apps não publicam porta; só o Caddy expõe 80/443.
- `.env` (tags, domínios, prefixo das imagens) e `.env.<app>` (segredos de cada app) ficam só no servidor, fora do repo. O repo traz `.env.example`.

## `deploy/Caddyfile`

```
{$WEB_DOMAIN} {
	reverse_proxy web:3000
}

{$API_DOMAIN} {
	reverse_proxy api:3001
}
```

O Caddy emite e renova os certificados sozinho, desde que os domínios apontem para o IP do servidor (registro DNS tipo A) e as portas 80 e 443 estejam livres no firewall.

## `deploy/deploy.sh`

Modelo em [`templates/deploy/deploy.sh`](../../../templates/deploy/deploy.sh). O que ele faz, nesta ordem:

1. Espera a trava `.deploy.lock` (deploys da API e do front ao mesmo tempo não se atropelam no `.env`).
2. Lê a tag atual do serviço no `.env` (`<SERVIÇO>_TAG`), para poder voltar.
3. Grava a tag nova (escrita atômica: arquivo ao lado + `mv`).
4. `docker compose pull <serviço>` e `docker compose up -d --wait --wait-timeout 120 <serviço>`: o `--wait` só retorna quando o healthcheck passa.
5. Saudável: apaga as outras tags do repositório de imagem do serviço, guardando só a atual e a anterior (a do rollback), limpa as imagens órfãs e sai com 0. Imagens de outros repositórios ficam: o filtro é pelo repositório da imagem, não `prune -a`, e o que fica é decidido pelo ID da imagem. Premissa: o repositório da imagem é deste serviço neste stack; outro stack no mesmo host com o mesmo repositório (staging, por exemplo) perde as tags que não estiverem em uso. Imagem sem tag explícita ou fixada por digest não é tocada. Cada deploy puxa uma tag nova (o SHA), e sem isso as tags antigas se acumulam (18 GB numa VPS com dois projetos).
6. Não saudável: grava a tag anterior e sobe de novo **sem pull** (a imagem anterior já está no servidor, e o registry pode ser a causa da falha). Primeiro deploy, sem anterior: tira a tag do `.env`. Sai com 1 (o job do GitHub fica vermelho).

**Rollback manual:** `sh ./deploy.sh api <sha anterior>` no servidor (o histórico de tags está nos workflows do GitHub). A tag anterior à atual está no host e sobe sem pull; uma mais antiga foi apagada e vem do registry.

## Preparar o servidor (uma vez)

1. Docker e o plugin compose (`docker compose version`).
2. Usuário de deploy no grupo `docker`, com uma chave SSH só para o CI (a privada vai no secret `VPS_SSH_KEY`).
3. `mkdir -p /opt/<repo>` com dono no usuário de deploy; criar `.env` e `.env.<app>` a partir dos exemplos.
4. Imagens privadas no GHCR: `docker login ghcr.io` uma vez, com token de leitura de pacotes.
5. Firewall: 22 (restrito, se possível), 80 e 443.

Antes do primeiro deploy, passe a pasta `deploy/` pelo `/infra:review` (plugin `infra`).

## Banco no mesmo servidor

Se o banco rodar no mesmo compose: volume nomeado, sem porta publicada, backup agendado fora do servidor e o serviço da API com a `DATABASE_URL` apontando para o nome do serviço. A migration roda como passo do deploy da API, antes do `up` da versão nova (ex.: `docker compose run --rm api node dist/migrate.js`), e precisa ser compatível com a versão anterior do código.

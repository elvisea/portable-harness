---
paths:
  - "**/docker-compose*.yml"
  - "**/docker-compose*.yaml"
  - "**/compose*.yml"
  - "**/compose*.yaml"
---

# Docker Compose de servidor

- **Imagem com versão fixa** (pelo menos o major: `postgres:18`, `nginx:1.29`); `latest` é regressão.
- **Porta publicada só em `127.0.0.1`** (`"127.0.0.1:8080:80"`). Exposição pública é do proxy ou do túnel; `0.0.0.0` fura o firewall do host.
- **Nenhum `privileged`**, `network_mode: host`, `pid: host` nem montagem de `/`, `/etc` ou do socket do Docker sem uma decisão registrada (ADR) e o motivo no compose.
- **`mem_limit`** em todo serviço (e `cpus` no que for pesado): sem limite, um serviço derruba a máquina.
- **Segredo só no `.env`** do projeto (fora do repo, permissão 600) ou em `secrets:`; no compose, `${VAR}`. No repo, só o `.env.example` com placeholders, uma chave por linha.
- **Redes por função:** datastore numa rede interna (`internal: true` quando possível), separada da rede exposta ao proxy. Rede compartilhada entre projetos é `external: true`, criada fora do compose.
- **Dados em bind mount explícito** (ou volume nomeado), num caminho que o backup cobre. Nada de dado importante em volume anônimo.
- `restart: unless-stopped` e `healthcheck` nos serviços de que outros dependem.
- Validar com `docker compose config --quiet` (o gate `compose`); nunca `docker compose config` sem `--quiet`, que imprime o `.env` interpolado.

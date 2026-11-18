# Comandos de triagem

Troque os nomes (`<container>`, `<rede-de-borda>`, montagens, volume LUKS) pelos do projeto.

## Site fora

1. De fora: `curl -sS -o /dev/null -w '%{http_code} %{ssl_verify_result}\n' -m 10 https://<host>/`.
   - `530`/`1033` (Cloudflare): túnel caído → logs do container do túnel (`Registered tunnel connection` = ok); internet do host (`ping -c2 <ip-externo-conhecido>`, `resolvectl query <domínio-externo>`).
   - `521`/`522`: a origem não responde: proxy parado ou firewall.
   - `502`/`504`: o proxy não alcança o container → teste de dentro do proxy: `sudo docker exec <proxy> wget -qS -O /dev/null http://<container>:<porta>` (ou `curl -sI`, se a imagem do proxy tiver), sem baixar imagem durante a pane.
   - `404` do proxy: rota ou site faltando na config do proxy.
   - Erro de certificado: logs do proxy (ACME), DNS apontando para o IP certo (`dig +short <host>`), limite do Let's Encrypt.
   - `302` para a página de login da camada de acesso: normal.
2. Container: `sudo docker ps -a --filter name=<c>`, `sudo docker logs --tail 100 <c>`, `sudo docker inspect --format '{{json .State.Health}}' <c>`.

## Container em loop / unhealthy

- `sudo docker inspect --format '{{.RestartCount}} {{.State.OOMKilled}} {{.State.ExitCode}}' <c>`.
- `OOMKilled=true`: `mem_limit` baixo para o uso real → aumentar no repo e deploy do alvo.
- Variável faltando: chave nova no `.env.example` sem valor no `.env` (`sudo grep -c '^CHAVE=' <.env>`).
- Banco recusando conexão: seção Banco. Depois de corrigido, acompanhe até `healthy`.

## Banco fora

`sudo docker logs --tail 80 <banco>`; `sudo docker exec <banco> pg_isready -U postgres`; `df -h` da montagem do banco (Postgres para com disco cheio). Apps sem `depends_on` voltam sozinhas quando o banco volta: confira depois com `docker ps`.

## Disco cheio

- Raiz: `sudo du -xh -d1 /var/lib/docker /opt /var/log 2>/dev/null | sort -h | tail`; `sudo docker system df`; `sudo journalctl --disk-usage`.
- Limpeza (pergunte antes, com o tamanho): `docker image prune -a`, `docker builder prune`, `journalctl --vacuum-time=14d`.
- Disco de dados: `sudo du -sh <montagem>/*/ | sort -h`. Dado de usuário não se apaga sem o dono.

## Volume não montou

`findmnt <montagem>`; `sudo cryptsetup status <volume>`; `sudo journalctl -b -u 'systemd-cryptsetup@*'`; `lsblk -f`. Siga o runbook de recuperação do projeto; header e keyfile do LUKS não se mexem.

## Lento

`uptime`; `cat /proc/pressure/{cpu,memory,io}`; `sudo docker stats --no-stream`; `sensors` (throttling); `sudo smartctl -A <disco>` (disco morrendo deixa I/O lento); `iostat -x 1 3` se instalado.

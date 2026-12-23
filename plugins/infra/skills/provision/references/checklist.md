# Checklist do que foi provisionado

Antes do `/infra:review`. Cada item com evidência (arquivo:linha ou saída de comando).

## Arquivos

- [ ] Imagem com tag exata (nunca `latest`), vinda da release do upstream.
- [ ] Nenhuma porta fora de `127.0.0.1`; exposição só pelo proxy ou túnel.
- [ ] Nenhum `privileged`, `network_mode: host`, `docker.sock` ou montagem de `/`, `/etc`.
- [ ] `mem_limit` (e `cpus` se pesado).
- [ ] Redes: datastore só na interna; borda só para quem o proxy alcança.
- [ ] Dados em bind mount ou volume nomeado, no caminho do backup.
- [ ] `.env.example` com todas as chaves e placeholders; nenhum valor real no repo.
- [ ] Ansible: segredo como `vault_*` no vault, `no_log: true`, `changeme` + `fail` em default de role.
- [ ] `gates` verde (compose, shell, ansible, secrets).

## Runtime

- [ ] `.env` gerado no destino, permissão restrita, chaves conferidas com `grep -c`.
- [ ] Container `healthy`, logs sem erro, consumo de memória dentro do limite.
- [ ] `curl -I https://<hostname>` com TLS válido e o status esperado; painel administrativo atrás da camada de acesso.

## Docs

- [ ] Doc do serviço (o que é, versão, onde ficam os dados, como atualizar, como restaurar).
- [ ] Tabelas do projeto: portas, domínios, redes, segredos (só os nomes), orçamento de recursos.
- [ ] Backup cobre o novo dado e o novo banco.
- [ ] Pendências do dono listadas no PR.

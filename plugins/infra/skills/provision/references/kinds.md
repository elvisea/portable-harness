# Roteiros por tipo

Genéricos. O roteiro do projeto (doc apontada no `AGENTS.md`) vence onde disser algo.

## Serviço de terceiros

1. Leia a doc oficial de instalação com Docker: imagem, portas internas, volumes, variáveis obrigatórias, healthcheck, se precisa de banco/Redis, se exige superusuário no banco, usuário do processo (UID).
2. Scaffold pelo mecanismo do repo: pasta a partir do `_template` (Compose GitOps) ou role/entrada nova (Ansible). Nome do serviço = nome do container = nome usado no proxy.
3. Compose: imagem com tag exata; sem `ports:` se o proxy alcança pela rede (senão `127.0.0.1:<porta>`); redes certas (borda só se o proxy precisa; datastore na interna); `mem_limit`; healthcheck com `127.0.0.1`; `restart: unless-stopped`; bind mount de dados no caminho que o backup cobre; `.env.example` com cada chave e placeholder.
4. Banco, se preciso: [§ Banco](#banco). Hostname, se exposto: [§ Hostname](#hostname).
5. `.env` gerado no destino, deploy só do alvo, verificação.

## App própria

A imagem vem do CI do repo da app (registry). Aqui só se declara onde ela roda.

1. Confirme o nome da imagem e a tag publicada; o deploy de versões seguintes costuma ser pelo CI da app (bump de tag): siga o que o projeto documenta e não faça bump manual se o CI faz.
2. Pasta/entrada a partir do template de app; variáveis de runtime no `.env.example`; segredos da app onde o projeto guarda (no host, no vault ou nos secrets do repo da app, se o deploy do CI regrava o `.env`).
3. Banco e hostname pelos roteiros abaixo; migração do banco é da app (entrypoint ou job), não do repo de infra.
4. Primeiro deploy pelo mecanismo do projeto; daí em diante, o CI da app.

## Banco

1. Banco e usuário próprios no Postgres compartilhado (padrão): pelo script ou role do projeto (`new-db`, lista `postgres_apps`), que deve ser idempotente. Script de init do container só roda com o diretório de dados vazio: não serve para banco novo.
2. Dono do schema ≠ usuário de runtime quando o projeto separa (migração com o dono, app com o de runtime).
3. Senha gerada no destino e gravada nos dois lados (banco e app) sem passar pelo chat.
4. App conectando: pela rede interna do datastore, host = nome do container do banco.
5. Backup: o banco novo entra no dump do projeto.

## Hostname

1. Convenção de domínios do projeto (infra × produto × pessoal). DNS **antes** de declarar o site quando o certificado é por HTTP-01, para não gastar o limite de falhas do Let's Encrypt.
2. Proxy: entrada nova (site no Caddyfile/lista declarativa, proxy host pela API do proxy, rota do túnel) apontando para `<container>:<porta interna>`.
3. Camada de acesso: painel administrativo sempre atrás dela (Access, VPN, IP permitido); clients de sync, webhooks, callbacks OAuth e mídia pública não passam por ela.
4. Verificar: `curl -I https://<hostname>` (status, TLS, redirect), cabeçalhos de segurança se o proxy os põe.

## Rede

1. Rede compartilhada nova só se mais de um projeto precisa; rede de uma app só fica no compose dela (`internal: true` quando não sai para a internet).
2. Declarar onde o projeto cria as compartilhadas (script de redes, role `docker_network`), com sub-rede fixa e sem sobrepor as existentes; nos composes, `external: true`.
3. Mudar a sub-rede de uma rede existente exige parar os containers ligados: é decisão do dono.

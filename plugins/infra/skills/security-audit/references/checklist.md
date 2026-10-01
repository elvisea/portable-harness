# Checklist da auditoria de infra

Ajuste os diretórios (`roles/ inventory/ playbooks/ compose/ configs/ scripts/ terraform/ .github/ .gitea/`) ao repo. Regra do `docs/SECURITY.md` do projeto vence esta lista.

## 1. Segredos

```bash
# Literais com cara de segredo, fora de referências a cofre/variável
git grep -InE '(password|passwd|secret|token|api[_-]?key|admin[_-]?token)\s*[:=]\s*["'"'"']?[A-Za-z0-9/+._-]{8,}' \
  | grep -vE '\$\{|\{\{|!vault|<[A-Z_]+>|changeme|CHANGE|REPLACE|example|placeholder|your[_-]|secrets\.|lookup\('

# URLs com credencial embutida
git grep -InE '://[^/[:space:]]+:[^/@[:space:]]+@'

# Chaves privadas e arquivos sensíveis versionados
git grep -In 'BEGIN [A-Z ]*PRIVATE KEY'
git ls-files | grep -E '(^|/)\.env($|\.)|\.pem$|\.key$|id_(rsa|ed25519)|\.tfstate|credentials.*\.json$|vault[-_]?pass' | grep -v '\.example$'
```

- Ansible: todo segredo como `!vault` no arquivo de vault do inventário; role com default placeholder (`changeme`) e task `fail` quando o valor ainda é placeholder; `no_log: true` em task com segredo.
- Compose: valores via `${VAR}`; `.env.example` só com placeholders; `.env` real fora do repo (com permissão restrita no servidor, como o projeto documentar).
- Histórico: `gitleaks detect` na pasta principal. Segredo que já esteve no histórico precisa de rotação.
- `.gitignore` cobre `.env`, arquivo de senha do vault, `*.pem`, `*.key`, `id_*`, `*.tfstate*`, `secrets/`, `*.retry`.

## 2. Exposição de rede

```bash
# Portas publicadas sem 127.0.0.1 (Compose e Ansible docker_container)
git grep -InE '^\s*-\s*"?[0-9]+:[0-9]+' -- '*compose*.y*ml' '*.yml' '*.j2'
git grep -In '0\.0\.0\.0'
git grep -InE 'published_ports|ports:' -- roles/ playbooks/ 2>/dev/null
```

- Todo bind de porta em `127.0.0.1` (ou rede interna via `expose:`), salvo exceção documentada. Docker fura o firewall do host: bind público vaza mesmo com deny-default.
- Publicação direta em IP de VPN/overlay: só pelo mecanismo documentado no projeto.
- Datastores sem porta publicada e só em rede interna.
- Firewall deny-default com a lista mínima do projeto; portas abertas batem com o doc de portas do projeto.
- Exposição externa só pelo caminho documentado (proxy reverso com TLS, túnel).

## 3. Imagens, healthchecks e limites

```bash
git grep -InE 'image:\s*[^:]+$|image:.*:latest'          # sem tag ou latest
git grep -InE 'healthcheck|HEALTHCHECK' -A4 | grep -n localhost
```

- Imagens pinadas por versão ou digest.
- Healthcheck com `127.0.0.1`; imagem distroless usa o healthcheck nativo dela.
- Limites de memória/CPU onde o projeto exige; conferir contra o orçamento de recursos documentado.
- Containers `privileged`, `network_mode: host` ou com `/var/run/docker.sock` montado: só os que o projeto justifica, isolados de datastores.

## 4. Hardening de host (Ansible ou docs de provisionamento)

- SSH: sem login de root, sem autenticação por senha, `MaxAuthTries` baixo.
- `fail2ban` (ou equivalente) cobrindo SSH e serviços expostos.
- `sudo`/NOPASSWD restrito ao usuário de automação; sem expansão.
- Atualizações automáticas de segurança, se o projeto adota.
- Permissões: `.env` e chaves com `600`, diretórios de runtime sem escrita para outros; nada de `777`.

## 5. TLS, domínios e painéis

- Todo vhost público com TLS e renovação automática.
- Domínios e DNS coerentes com o doc de domínios do projeto; serviço "só interno" sem registro público.
- Painéis administrativos atrás da camada de acesso definida (VPN, SSO, allowlist).

## 6. Ansible: correção e idempotência

```bash
git grep -InE '^\s*(ansible\.builtin\.)?(shell|command):' -- roles/ playbooks/
```

- `shell`/`command` com `creates:`/`removes:`/`changed_when:`.
- FQCN coerente; handlers notificados; vars de inventário em vez de valores fixos (host, UID, caminho).

## 7. Deploy e drift

- Config versionada que precisa ir para o runtime está no mecanismo de deploy (lista de arquivos do script, template de role, sync). Faltar = drift.
- Scripts com `set -euo pipefail`, sem imprimir segredo.

## 8. CI

```bash
git grep -InE 'uses:\s*[^@]+@(main|master|latest)' -- .github .gitea
git grep -In 'pull_request_target' -- .github .gitea
git grep -InE 'echo .*secrets\.' -- .github .gitea
```

- Actions pinadas; `permissions:` mínimas; sem PAT sem justificativa.
- Runner privilegiado isolado.

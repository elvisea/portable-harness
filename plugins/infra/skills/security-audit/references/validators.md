# Validadores por tipo de repo

Todos são **só leitura**. Rode o que existir no PATH (`command -v <ferramenta>`); ferramenta ausente vira "não instalada" no relatório, nunca motivo para instalar algo sem o OK do usuário. Se o projeto tiver um script de validação próprio (`make lint`, `scripts/validate.sh`, job de CI), ele vence esta lista.

## Ansible

```bash
command -v ansible-lint >/dev/null && ansible-lint
for p in playbooks/*.yml site.yml; do [ -f "$p" ] && ansible-playbook "$p" --syntax-check; done
for i in inventory/*/; do ansible-inventory -i "$i" --list >/dev/null; done
# Molecule, só se houver cenários (roles/*/molecule ou molecule/) e Docker disponível:
ls -d roles/*/molecule molecule 2>/dev/null && echo "molecule test disponível: rode por role com o OK do usuário (sobe containers)"
```

- `--syntax-check` não executa tasks: mudança de comportamento real precisa de Molecule, `--check --diff` contra um host de teste ou apply em ambiente de desenvolvimento.
- Var de vault: confirme que a chave existe (`ansible-vault view` só com o OK do usuário e sem colar valores no relatório).
- **Apply em produção** nunca durante a revisão.

## Docker Compose

```bash
for f in $(git ls-files '*compose*.yml' '*compose*.yaml'); do
  docker compose -f "$f" config --quiet && echo "ok $f"
done
```

- `config` valida estrutura e resolução de `${VAR}`. Var obrigatória sem valor falha: use um `.env` de exemplo (`--env-file .env.example`), nunca o real.
- Portas publicadas, de uma vez: `docker compose -f "$f" config --format json | jq -r '.services | to_entries[] | "\(.key): \(.value.ports // [] | map("\(.host_ip // "0.0.0.0"):\(.published)->\(.target)") | join(", "))"'`.

## Dockerfile

```bash
command -v hadolint >/dev/null && git ls-files '*Dockerfile*' | xargs -r hadolint
```

## Shell

```bash
command -v shellcheck >/dev/null && git ls-files '*.sh' | xargs -r shellcheck -x
```

## Terraform

```bash
command -v terraform >/dev/null && terraform fmt -check -recursive && terraform validate
command -v tflint >/dev/null && tflint --recursive
```

`terraform validate` exige `init`; rode `terraform init -backend=false` se ainda não houver `.terraform/`.

## Proxy

```bash
command -v nginx >/dev/null && nginx -t -c "$PWD/<caminho do nginx.conf>"   # quando a config é autocontida
command -v caddy >/dev/null && caddy validate --config Caddyfile --adapter caddyfile
```

Configs que dependem de certificados ou includes do servidor podem não validar localmente: diga isso em vez de reportar falha.

## CI

```bash
command -v actionlint >/dev/null && actionlint
```

Funciona para `.github/workflows`; para `.gitea/workflows` (mesma sintaxe), `actionlint .gitea/workflows/*.yml`.

## Segredos

```bash
# Na pasta principal do repo (em worktree o .git é um arquivo e o gitleaks não lê o histórico)
command -v gitleaks >/dev/null && gitleaks detect --source . --no-banner \
  || docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest detect --source /repo --no-banner
```

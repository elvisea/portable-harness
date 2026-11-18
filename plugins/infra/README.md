# infra

Revisão de infraestrutura e auditoria de segurança de configuração, para repos de Ansible, Docker Compose, Dockerfile, Terraform, nginx/Caddy, scripts de shell e CI (homelab, VPS, servidores de app).

| Item                      | Tipo    | Quando usar                                                                 |
| ------------------------- | ------- | --------------------------------------------------------------------------- |
| `/infra:review`           | command | antes do PR de infra: revisa o diff contra `origin/<production>`            |
| `infra-reviewer`          | agent   | revisor read-only usado pelo command e pela skill (diff ou modo auditoria)  |
| `infra:security-audit`    | skill   | varredura do repo inteiro, periódica ou antes de mudança estrutural         |
| `infra:provision`         | skill   | serviço, app, banco, hostname ou rede novos, de ponta a ponta, pelo mecanismo do repo (Compose GitOps ou Ansible declarativo) |
| `infra:checkup`           | skill   | relatório de saúde de um servidor, só leitura (OK / Atenção / Problema) |
| `infra:incident`          | skill   | triagem de pane por sintoma, de fora para dentro, causa com evidência antes da correção mínima |
| `infra:host-update`       | skill   | `apt upgrade`, kernel e reboot com o checklist do projeto, com dois OKs |
| `infra:rotate-secret`     | skill   | rotação de segredo em uso sem o valor passar pelo chat: `.env` no host, Ansible Vault (por valor ou por arquivo), GitHub secrets |
| guard de infra            | hook    | `PreToolUse`: ask/deny em Docker, Compose, Ansible, host e ssh; config em `infra.guard` ([docs/hooks.md](../../docs/hooks.md#pretooluse-guard-de-infra-plugin-infra)) |

## Regras vêm do projeto

Nada de IP, domínio, porta, rede ou topologia fica no plugin. O revisor lê do projeto:

- `docs/SECURITY.md` — threat model e checklist (recomendado; sem ele, a revisão fica só com o checklist genérico);
- `AGENTS.md` e `.harness/review.md` — regras e gotchas;
- docs de portas, domínios e arquitetura que eles citarem;
- `.harness/config.json` → `branches.production` (base do diff, padrão `main`).

## Validadores

Rodados quando instalados, sempre só leitura: `ansible-lint`, `ansible-playbook --syntax-check`, Molecule (se houver cenário), `docker compose config`, `hadolint`, `shellcheck`, `terraform validate`, `actionlint`, `gitleaks`. Lista e comandos em `skills/security-audit/references/validators.md`.

A revisão e a auditoria não aplicam mudança: sem apply, deploy ou merge. `provision`, `incident` e `host-update` aplicam, com o OK que o projeto exige. O guard de infra protege as sessões que aplicam: pede confirmação antes de `ansible-playbook` sem `--check`, reboot, firewall, disco e do que expõe segredo.

## Regras por caminho

Plugins não carregam `.claude/rules/`. Copie os modelos de `plugins/infra/templates/rules/` que servem ao projeto para `.claude/rules/` e ajuste os `paths:` à estrutura dele (ou peça ao Claude: "copie as regras de `infra/templates/rules` que servem para este repo"). Mantenha o nome: o `harness doctor` avisa quando a cópia diverge do modelo.

| Modelo | `paths:` | O que cobra |
| --- | --- | --- |
| `ansible-roles.md` | `roles/**`, `playbooks/**` | idempotência, `no_log`, `changeme` + `fail`, Docker em `127.0.0.1`, `become` explícito, `validate:` em sshd/sudoers, handlers |
| `ansible-vault.md` | `inventory/**/group_vars/**`, `host_vars/**`, `roles/*/defaults/**` | segredo só no vault, vault por valor, prefixo `vault_`, nunca imprimir |
| `compose.md` | `**/docker-compose*.yml`, `**/compose*.yaml` | versão fixa, porta em `127.0.0.1`, sem `privileged`, `mem_limit`, segredo no `.env`, redes por função |
| `shell-scripts.md` | `**/*.sh`, `scripts/**`, `bin/**` | `set -euo pipefail`, idempotência, `--dry-run`/`--yes` no destrutivo, segredo gerado no destino e nunca impresso |

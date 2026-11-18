# infra

Revisão de infraestrutura e auditoria de segurança de configuração, para repos de Ansible, Docker Compose, Dockerfile, Terraform, nginx/Caddy, scripts de shell e CI (homelab, VPS, servidores de app).

| Item                      | Tipo    | Quando usar                                                                 |
| ------------------------- | ------- | --------------------------------------------------------------------------- |
| `/infra:review`           | command | antes do PR de infra: revisa o diff contra `origin/<production>`            |
| `infra-reviewer`          | agent   | revisor read-only usado pelo command e pela skill (diff ou modo auditoria)  |
| `infra:security-audit`    | skill   | varredura do repo inteiro, periódica ou antes de mudança estrutural         |
| guard de infra            | hook    | `PreToolUse`: ask/deny em Docker, Compose, Ansible, host e ssh; config em `infra.guard` ([docs/hooks.md](../../docs/hooks.md#pretooluse-guard-de-infra-plugin-infra)) |

## Regras vêm do projeto

Nada de IP, domínio, porta, rede ou topologia fica no plugin. O revisor lê do projeto:

- `docs/SECURITY.md` — threat model e checklist (recomendado; sem ele, a revisão fica só com o checklist genérico);
- `AGENTS.md` e `.harness/review.md` — regras e gotchas;
- docs de portas, domínios e arquitetura que eles citarem;
- `.harness/config.json` → `branches.production` (base do diff, padrão `main`).

## Validadores

Rodados quando instalados, sempre só leitura: `ansible-lint`, `ansible-playbook --syntax-check`, Molecule (se houver cenário), `docker compose config`, `hadolint`, `shellcheck`, `terraform validate`, `actionlint`, `gitleaks`. Lista e comandos em `skills/security-audit/references/validators.md`.

Nada aqui aplica mudança: sem apply, deploy ou merge. O guard de infra protege as sessões que aplicam: pede confirmação antes de `ansible-playbook` sem `--check`, reboot, firewall, disco e do que expõe segredo.

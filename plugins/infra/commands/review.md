---
description: Revisa o diff da branch com foco em infraestrutura e segurança (Ansible, Compose, Docker, Terraform, proxy, scripts, CI) delegando ao agente infra-reviewer, mais os validadores disponíveis.
argument-hint: "[base do diff; padrão: origin/<branches.production>]"
---

# Infra review

Revisão de infraestrutura **antes do PR**. Para varrer o repo inteiro (não só o diff), use a skill `infra:security-audit`.

## Fontes de regra

1. `docs/SECURITY.md` do projeto (threat model e checklist). Se não existir, avise: a revisão fica só com o checklist genérico, e os fatos do ambiente (portas permitidas, entrada de tráfego, onde ficam os segredos) não podem ser conferidos.
2. `AGENTS.md` e `.harness/review.md`.
3. O checklist do agente `infra-reviewer`.

## Workflow

1. **Contexto:** `cat .harness/config.json 2>/dev/null`. A base vem de `$ARGUMENTS` ou de `origin/<branches.production>` (padrão `main`; repos de infra costumam ter só a `main`).
2. **Confira que há diff:** `git fetch origin <base> && git diff --stat origin/<base>...HEAD`. Vazio: diga e pare. Na própria `main` sem branch de trabalho: lembre que mudança estrutural ou arriscada deve ir por branch + PR, salvo regra diferente no `AGENTS.md`.
3. **Delegue** ao agente `infra-reviewer` (Agent tool, `subagent_type: infra-reviewer`), passando a base e a lista de arquivos tocados. Ele lê o diff, aplica as regras e roda os validadores só leitura que existirem.
4. **Apresente o relatório** sem aplicar correções.
5. **Crítico** bloqueia o PR: corrija antes de seguir para `/flow:pr`. Aviso e Sugestão: decida com o usuário.

## Validadores

O agente roda o que estiver instalado. A lista completa, por tipo de repo, está em `skills/security-audit/references/validators.md` deste plugin:

| Tipo        | Comando                                                              |
| ----------- | -------------------------------------------------------------------- |
| Ansible     | `ansible-lint`, `ansible-playbook <p> --syntax-check`, Molecule se houver cenário |
| Compose     | `docker compose -f <arquivo> config --quiet`                         |
| Dockerfile  | `hadolint`                                                           |
| Shell       | `shellcheck -x`                                                      |
| Terraform   | `terraform fmt -check`, `terraform validate`, `tflint`               |
| CI          | `actionlint`                                                         |

## Proibido durante a revisão

- Apply: `ansible-playbook` sem `--syntax-check`/`--check`, `docker compose up`, `terraform apply`, scripts de deploy.
- Ler o `.env` real ou descriptografar o vault para exibir valores.
- `forge pr merge`.

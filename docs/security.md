# Segurança: as camadas e quando cada uma roda

O harness não tem uma ferramenta de segurança só. São camadas, da mais barata e contínua à mais cara e pontual. Uma não substitui a outra.

| Camada | Quando roda | O que pega | Custo |
| --- | --- | --- | --- |
| **`security-guidance`** (plugin oficial da Anthropic) | a cada edição do Claude, sozinho | padrões vulneráveis no código que o agente escreve (injeção, XSS, SSRF, segredo fixo, mais de 25 classes), com revisão do diff ao fim do turno e uma revisão mais funda no commit; o agente corrige na mesma sessão | contínuo; usa modelo nas revisões de diff e commit |
| **guard do `flow`** e **guard do `infra`** (hooks) | antes de cada comando | ação destrutiva, leitura de segredo, push direto, merge sem OK, Docker privilegiado, `ansible-playbook` sem `--check`, reboot, firewall ([hooks.md](hooks.md)) | nenhum |
| **`gates`** (`security`, `secrets`) | antes de declarar pronto e na CI | dependência vulnerável (audit), segredo na árvore (gitleaks em repo de infra) | segundos |
| **`/security-review`** (comando do Claude Code) | sob demanda, numa branch | passada única de segurança sobre o diff da branch | uma sessão |
| **`qa:security`** | sob demanda ou periódica | auditoria da aplicação inteira: dependências, segredos no histórico, variáveis públicas, auth/autorização, entrada e saída, headers, Dockerfile e CI do app | uma sessão longa |
| **`infra:security-audit`** e **`/infra:review`** | repo de infra: periódica / antes do PR | segredo em claro, porta exposta, hardening, idempotência, guiado pelo `docs/SECURITY.md` do projeto | uma sessão |
| **`qa:release-check`** | antes da release | gitleaks no histórico com triagem, checagens da release | uma sessão |

## `security-guidance`

Os perfis de app (`next`, `nest`) do `harness init` ativam o plugin: declaram o marketplace `claude-plugins-official` (repo `anthropics/claude-plugins-official`) e o `enabledPlugins` `security-guidance@claude-plugins-official` no `.claude/settings.json`. Para um projeto existente, acrescente as duas chaves à mão ou instale na sessão:

```text
/plugin install security-guidance@claude-plugins-official
```

- Requisitos: Claude Code recente (a documentação oficial pede a 2.1.144 ou mais nova) e Python 3 no `PATH`. Doc: <https://code.claude.com/docs/en/security-guidance>.
- Ele não bloqueia escrita nem commit: mostra o achado e o agente corrige na conversa. Variáveis de ambiente desligam partes dele (`ENABLE_CODE_SECURITY_REVIEW=0` tira as revisões com modelo; `SECURITY_GUIDANCE_DISABLE=1`, tudo).
- O `harness doctor` avisa quando um projeto com `package.json` não tem o plugin ativo. Opt-out deliberado: `conventions.ignore: ["security-guidance"]` no `.harness/config.json`, com o motivo num ADR.
- Repo de infra (perfil `infra`) não ativa: o que ele revisa é código de aplicação. Lá, a camada contínua é o guard do `infra`.

## Ordem prática num projeto de app

1. Enquanto o agente escreve: `security-guidance` + guard do `flow`.
2. Antes do PR: `gates` (com `security`) e `/flow:review`; se a mudança mexe em auth, entrada de usuário ou segredos, também `/security-review`.
3. Periodicamente e antes de mudança estrutural de deploy: `qa:security --repo`.
4. Antes da release: `qa:release-check`.

## Runner self-hosted e repo público

Um PR de fora roda código na CI. Num runner hospedado, a máquina é descartada; num self-hosted, é a sua. O `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}` que o `harness ci` gera serve para repo **privado**. Em repo público:

- não registre runner self-hosted no repo e não crie `CI_RUNNER` nem `AGENT_RUNNER`. Fixar `ubuntu-latest` no workflow ajuda a não errar, mas não protege: no evento `pull_request`, vale o workflow do próprio PR;
- em Settings → Actions, exija aprovação para rodar workflow de qualquer colaborador externo.

O `harness doctor` avisa quando um repo público tem runner registrado ou uma dessas variáveis. Sem permissão de admin, ele não diz nada. Ele também não vê runner de organização compartilhado com o repo.

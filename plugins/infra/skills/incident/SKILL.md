---
name: incident
description: Triagem de pane operacional num servidor, com sintoma concreto — site fora do ar, erro 502/503/504/521/530, certificado inválido, container reiniciando ou unhealthy, banco caído, disco cheio, volume que não montou, servidor lento — do mais externo (DNS, borda) para o mais interno (proxy, container, banco, disco), com a causa provada por evidência antes da correção mínima. Use quando pedirem "o site caiu", "X não abre", "deu 502", "o container fica reiniciando", "o Postgres caiu", "disco cheio", "o servidor está lento". NÃO use para checkup de rotina sem sintoma (infra:checkup), para atualizar pacotes (infra:host-update), para bug de código da aplicação (flow:debug), para falha de CI (flow:pr-watch) nem para suspeita de invasão ou credencial vazada (runbook de resposta a incidente de segurança do projeto e infra:security-audit).
argument-hint: "<sintoma> [host]"
---

# Incidente

**Sem causa provada, sem correção.** Diagnostique de fora para dentro, mostre a evidência da causa (linha de log, código HTTP, contador) e só então aplique a correção **mínima**. Reiniciar o container de uma app é livre; reiniciar datastore compartilhado, proxy ou túnel (derruba todos os apps, e o túnel pode cortar o próprio SSH) pede OK; mudar config vai pelo repo (branch, deploy do alvo); reboot, firewall, `apt`, apagar dados e mexer em volume criptografado pedem OK (o guard do plugin `infra` também pede).

Alvo e fatos (host, borda, proxy, banco compartilhado, montagens, runbooks): `AGENTS.md` e `docs/` do projeto. **Runbook do projeto para o sintoma vence este roteiro.**

## Roteiro por sintoma

Detalhe dos comandos em [references/playbook.md](references/playbook.md).

| Sintoma | Comece por |
| --- | --- |
| Site fora, erro HTTP | código de fora (`curl -sS -o /dev/null -w '%{http_code}'`) → DNS → borda (túnel, proxy, certificado) → container → app |
| Container em loop ou unhealthy | `RestartCount`, `OOMKilled`, `ExitCode`, últimas linhas do log, healthcheck |
| Banco fora | log do banco, `pg_isready`, disco do banco; depois os apps que dependem dele |
| Disco cheio | qual montagem; maiores pastas; imagens e logs do Docker; journal |
| Volume não montou | `findmnt`, estado do LUKS, journal do `systemd-cryptsetup`; runbook do projeto |
| Lento | carga, memória e pressão (PSI), `docker stats`, temperatura, SMART, I/O |

## Regras

- Uma hipótese por vez, confirmada ou descartada com um comando. Anote as descartadas.
- Não apague dados para liberar espaço sem o dono (mídia, backup, volume, banco). Limpeza de imagens, cache e journal: mostre quanto libera e pergunte.
- Container que escreveu no disco errado enquanto um volume estava fora: não apague nada, avise.
- Nunca imprima segredo para diagnosticar: chave faltando confere-se com `grep -c '^CHAVE=' <.env>`.
- Correção que muda arquivo do repo (limite de memória, variável nova): branch de issue + deploy só do alvo, e registre no relatório que precisa de PR.

## Relatório

```
Sintoma: …
Causa (evidência): …
Feito: …
Falta / precisa de mudança no repo: …
Prevenção sugerida: … (alerta, limite, runbook novo)
```

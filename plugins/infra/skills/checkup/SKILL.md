---
name: checkup
description: Relatório de saúde de um servidor (VPS, homelab, host de CI), sem sintoma específico e só leitura — sistema, discos e SMART, memória e carga, containers, borda/proxy, firewall e fail2ban, atualizações pendentes, backup e estado do repo no host — numa tabela OK / Atenção / Problema com o número que justifica. Use quando pedirem "faz um checkup", "como está o servidor?", "tá tudo bem com a VPS?", "saúde dos discos", "relatório da máquina". NÃO use para investigar algo que já está fora do ar (infra:incident), para atualizar pacotes ou reiniciar (infra:host-update) nem para auditar a configuração do repo (infra:security-audit).
argument-hint: "[host ou alias ssh; padrão: o do AGENTS.md]"
---

# Checkup do servidor

**Só leitura.** Nada de restart, limpeza, `apt upgrade` ou edição aqui: o que precisar de ação vira sugestão no fim.

## Alvo e fatos do ambiente

- Host: `$ARGUMENTS`, ou o declarado no `AGENTS.md` (tabela de alvos/SSH). Com mais de um e nenhum indicado, pergunte qual. Na própria máquina (Claude rodando no host), rode local.
- Do projeto (`AGENTS.md`, `docs/`): pontos de montagem de dados, discos, volumes LUKS, serviço de borda (túnel, proxy), URL pública para testar, onde fica o backup, onde está o repo no host e limites conhecidos (ex.: "disco de dados a 62%, decisão de não trocar"). Achado já registrado como decisão não vira Problema.
- Comandos remotos em uma chamada por bloco: `ssh <host> 'bash -s' <<'EOF' … EOF`.

## Coleta

Rode os blocos de [references/collect.md](references/collect.md) que se aplicam (sem SMART em VPS; sem LUKS se o projeto não usa). Comando que falha ou não existe: anote e siga.

## Limiares

| Item | Atenção | Problema |
| --- | --- | --- |
| Disco (`/`, dados, `/boot`) | > 80% | > 90% |
| SMART | `UDMA_CRC` subindo, temperatura > 50 °C | `Reallocated`/`Pending`/`Uncorrectable` > 0, resultado ≠ `PASSED` |
| Memória | `available` < 10% da RAM | swap crescendo, OOM no journal |
| Carga | > 75% dos threads sustentado | > 100% dos threads |
| Serviços do systemd | — | algum em `failed` |
| Containers | reinício recente | `unhealthy`, `Restarting`, `Exited` de serviço que deveria estar de pé |
| Montagem de dados | — | não montada (volume não destravou) → `infra:incident` |
| Borda | erros recentes no log do túnel/proxy | URL pública fora do status esperado |
| Segurança | muitos bans recentes, login de origem estranha | firewall inativo, fail2ban parado |
| Atualizações | pacotes pendentes há semanas | reboot pendente com kernel de segurança |
| Backup | último com mais de 2 dias | sem backup ou falhando |
| Repo no host | — | mudança local sem commit (bloqueia deploy por CI, quando o projeto usa) |

## Relatório

```
| Item | Estado | Evidência |
|---|---|---|
| Disco / | OK | 41% (38G/94G) |
| Container x | Problema | unhealthy há 3h (RestartCount 12) |
…
Ações sugeridas (não executadas):
1. … (infra:incident para os Problemas; infra:host-update se houver reboot ou kernel pendente)
```

Tabela completa, mesmo com tudo OK. Termine com uma linha de veredito e, se houver Problema, aponte a skill que trata.

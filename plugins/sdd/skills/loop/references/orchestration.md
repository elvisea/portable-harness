# Orquestração: <F03> <Nome da feature>

*Gerado por `/sdd:loop`. Atualizado depois de cada etapa; um arquivo por execução. Não edite à mão.*

**Execução:** `<2026-05-02T14-30-00Z>` · **Início:** `<ISO>` · **Fim:** `<ISO | em andamento>`
**Pasta:** `docs/features/<F03>-<slug>/` · **Branch:** `<feat/42>` · **Worktree:** `<caminho | checkout principal>`
**Orçamento:** <3> ciclos de correção · **Circuit breaker:** mesma falha em 2 avaliações seguidas
**Status:** `running | success | manual-pending | stuck | exhausted | aborted | phase-failed | review-blocked | awaiting-visual-approval`

## Linha do tempo

| # | Etapa | Status | Resumo | Artefato |
| - | ----- | ------ | ------ | -------- |
| 0 | implement | `success` | fases 3/3 commitadas | `a1b2c3d..0b1c2d3` |
| 0 | evaluate | `failure` | PASS 9 · FAIL 2 · BLOCKED 1 · MANUAL 0 | `eval-report-<ts1>.md` |
| 1 | fix | `fixed` | itens API-UPLOAD-02, UI-UPLOAD-03 | `d4e5f6a` |
| 1 | evaluate | `success` | PASS 12 · Δ +3 PASS, −2 FAIL | `eval-report-<ts2>.md` |
| – | visual | `aprovada` | 3 telas · 360 px e 1440 px · claro e escuro · OK em <data> | `screens/<ISO>/` |
| – | pr | `aberto` | PR #57 para `develop` | `<url>` |

## Fases (só com `--by-phase`)

| Fase | Sub-issue | Implement | Review | Sub-PR |
| ---- | --------- | --------- | ------ | ------ |
| 1/3 | #51 | `phase-done` (`a1b2c3d`) | 0 bloqueantes · 2 avisos → `fix` `b2c3d4e` | #60 mesclada |

## Ciclos

### Ciclo 0

- **implement:** <status, fases, desvios e pendências relevantes>
- **evaluate:** <status, FAIL/BLOCKED/MANUAL com 1 linha cada, relatório>

### Ciclo 1

- **fix:** <status, itens tratados, arquivos, commit, pendências>
- **evaluate:** <status, o que passou a passar, o que continua falhando>

## Resultado

- **Status final:** <status> — <motivo em uma linha: "contrato honrado no ciclo 1", "API-UPLOAD-02 falhou igual nos ciclos 1 e 2">
- **Último relatório:** `<eval-report-…md>`
- **Aprovação visual:** <data e telas | aguardando: `screens/<ISO>/` | sem tela>
- **PR:** <#57 | não aberto: motivo>
- **Pendências humanas:** <itens MANUAL, conflitos, decisões>

---
description: Encadeia o fluxo completo — issue, branch/worktree, implementação, commit, gates, review, PR, CI e merge — executando só as etapas que faltam.
argument-hint: "[o que fazer, ou a etapa de onde continuar]"
---

# Ship (fluxo completo)

Orquestra os commands do plugin **em sequência**. Em cada etapa, **abra o command canônico e siga o workflow dele**. Não resuma de memória.

## Como agir

1. **Inspecione o estado:**
   - `forge info`
   - `git status`
   - `git worktree list` (ou `wt ls`)
   - PR aberto da branch: `forge pr view`
2. Execute só as etapas que faltam (tabela no fim). Ao reportar cada etapa, cite o command e a seção que seguiu.
3. Peça confirmação onde o command exige: mensagens de commit, criação do PR e **merge** (com `merge.approval: "all"`, o padrão, todo merge; com `"release-only"`, só release e hotfix). "Autorizar o fluxo completo" cobre commits e PR, **não** o merge nem a aprovação visual (diff com tela: os prints esperam o OK do dono antes do PR, `/flow:pr` § Aprovação visual). Na etapa 10, mostre o resumo e pergunte no chat "posso mesclar o #N?"; mescle só depois do OK (veja `/flow:merge`).

## Etapas

| # | Etapa          | Canônico                                  | Saída esperada                                   |
| - | -------------- | ----------------------------------------- | ------------------------------------------------ |
| 1 | Issue e branch | `/flow:start` (paralelo: `/flow:worktree`) | issue #N, branch `tipo/N`                        |
| 2 | Spec (opcional)| `/sdd:spec` quando a issue é uma feature com critérios de aceite | `docs/features/<id>/{spec,plan,contract}.md` |
| 3 | Implementação  | `AGENTS.md`; com spec: `/sdd:implement`   | código + testes                                  |
| 4 | Commit         | `/flow:commit`                            | commits convencionais, `gates --fast` verde      |
| 5 | Gates          | `/flow:gates`                             | `GATES OK`                                       |
| 6 | Review         | `/flow:review` / agente `code-reviewer`   | 0 crítico                                        |
| 7 | Verificação    | `qa:smoke` (UI) / `sdd:evaluate` (contrato) | relatório sem falha                            |
| 7b| Aprovação visual | `/flow:pr` § Aprovação visual (diff com tela) | OK do dono aos prints (sem usuário: `awaiting-visual-approval`, sem PR) |
| 8 | Pull request   | `/flow:pr`                                | PR #M com `Closes #N`                            |
| 9 | CI             | skill `pr-watch`                          | CI verde                                         |
| 10| Merge          | `/flow:merge`                             | mesclado, issue fechada, worktree removido       |

## Ordem típica

| Momento                       | Etapas                  |
| ----------------------------- | ----------------------- |
| Trabalho novo                 | 1 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 |
| Feature com critérios de aceite | 1 → 2 → 3 … 10        |
| Código pronto, falta fechar   | 4 → 5 → 6 → 8 → 9 → 10  |
| PR aberto com CI falhando     | 9 → 10                  |
| Lote de sub-issues de um épico | `/flow:epic` (sub-PRs sem CI + um PR final) |

## Regras

- "Pronto" = `gates` verde. Não declare etapa concluída com gate vermelho, nem crie um gate substituto.
- Etapa que depende de decisão humana (produto, segredo, permissão): pare e pergunte.

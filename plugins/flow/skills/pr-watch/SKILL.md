---
name: pr-watch
description: Acompanha a CI de um pull request (GitHub Actions) até ficar verde — espera os checks, lê o log do job que falhou, separa falha da branch de instabilidade externa, corrige, faz push e repete (até 3 ciclos). Use logo depois de abrir ou atualizar um PR, ou quando pedirem para "acompanhar a CI", "ver por que o PR falhou", "deixar o PR verde". NÃO use para revisar código (use flow:review) nem para mesclar (use /flow:merge).
argument-hint: "[número do PR; padrão: o da branch atual]"
---

# PR watch

Mantém o PR em acompanhamento até a CI passar ou até surgir um bloqueio que exija decisão humana. Não pare enquanto houver check `pending`.

O `forge` normaliza os checks do PR (workflows do Actions e checks externos) em `success`, `failure`, `pending`, `cancelled` e `skipped`.

## Procedimento

1. **Resolva o PR:** use `$ARGUMENTS` ou `forge pr view` (PR aberto da branch atual).

2. **Espere a CI.** Rode em segundo plano no Claude Code (`run_in_background`) e siga com outra coisa:
   ```bash
   forge ci wait <N> --interval 20
   ```
   - exit 0: verde. Informe. O merge é outra etapa (`/flow:merge`), que por padrão **espera o OK do usuário** (`merge.approval`).
   - exit 1: falhou. A saída lista os checks com `run=<id>`. Vá ao passo 3.
   - exit 4: só falhas de **infraestrutura** (o `forge` marca o check com `[causa]`, ex.: cota do Actions, workflow que não iniciou). Não há o que corrigir na branch: não mude código, não faça commit nem `rerun`. Repasse ao usuário a causa impressa na marca, com o link do run, e pare.
   - exit 3: nenhuma CI foi disparada. Checks de apps externos (ex.: GitGuardian), que rodam mesmo assim, não contam como CI: o `wait` espera os workflows aparecerem e lista os externos na saída. Os motivos comuns são o PR tocar só `.claude/**`, `AGENTS.md` ou `*.md` (`paths-ignore`), o topo ter `[skip ci]` ou o workflow não existir. Se o diff toca código, rode `gates` localmente e registre o resultado num comentário (`forge pr comment`).

3. **Leia o log do que falhou:**
   ```bash
   forge ci logs <run-id> --tail 150
   ```

4. **Classifique a falha.** Check marcado com `[causa]` pelo `forge` é sempre infraestrutura, mesmo que pareça externa ou do runner: não conta como ciclo, não leva `rerun` e vai no relato ao usuário. Classifique só os checks sem marca:
   - **Da branch**: lint, formato, tipos, teste ou build em arquivo tocado, auditoria por dependência adicionada no PR.
     1. Reproduza localmente com `gates --only <gate>`.
     2. Corrija a causa. Não óbvia pelo log, ou passa local e falha na CI: siga a skill `flow:debug` antes de mexer no código.
     3. Rode `gates`.
     4. Faça o commit (`fix(<escopo>): …`, `test: …`, `chore(deps): …`).
     5. `git push`.
     6. Volte ao passo 2.
   - **Externa ou instável**: rede, indisponibilidade do forge, runner sem recurso, CVE nova numa dependência transitiva que o PR não trouxe.
     - Não faça mudança ampla para contornar.
     - No máximo **um** `forge ci rerun <run-id>`, e **só com o OK do usuário** (mostre o trecho do log que indica instabilidade).
     - Se persistir, reporte o trecho do log ao usuário.
   - **Ambiente do runner**: segredo ausente, permissão, registry. Pare e peça ação humana.

5. **Review no PR** (pessoa ou bot): um comentário acionável e correto vem antes de qualquer rerun. Antes de aplicar, **confira cada comentário contra o código**, como em "Ao receber os achados" do `/flow:review`: confirmado, corrija; sem fundamento, não aplique e mostre a evidência ao usuário; ambíguo ou contrário ao `AGENTS.md`/ADR, pergunte. Não responda comentário de pessoa sem confirmação do usuário.

6. **Orçamento:** no máximo **3 ciclos** de correção. Ao estourar, pare com um resumo do que tentou e do que falta.

7. **Pare quando:**
   - a CI ficar verde (siga para `/flow:merge`: resumo e "posso mesclar o #N?" no chat);
   - o PR for mesclado ou fechado;
   - houver um bloqueio humano;
   - só restarem falhas de infraestrutura (exit 4);
   - o usuário interromper.

## Proibido

- `git push --force` para "limpar" o histórico durante o acompanhamento.
- Desativar check, pular teste ou adicionar `continue-on-error` para ficar verde.
- Formatar o repo inteiro. Use o formatter só nos arquivos do PR.

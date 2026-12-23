---
description: Garante a issue e cria a branch de trabalho (na pasta atual ou num worktree irmão), a partir da branch de integração atualizada no remoto.
argument-hint: "[número da issue | resumo do trabalho] [--worktree] [--hotfix] [--epic N]"
---

# Start

Toda mudança começa por uma **issue**, e a branch leva o número dela. Não existe PR sem issue.

Antes de começar, leia o contexto com `forge info` e `cat .harness/config.json 2>/dev/null`. Daí saem o repo, as branches (`branches.integration`, `branches.production`), o padrão de nome (`branches.pattern`) e o board.

> Os comandos `forge`, `pm`, `gates` e `wt` vêm do plugin `flow`. Se o shell não os encontrar, use `node "${CLAUDE_PLUGIN_ROOT}/scripts/<nome>.mjs"`.

## Tipo e nome

| Tipo       | Uso                                    |
| ---------- | -------------------------------------- |
| `feat`     | funcionalidade nova                    |
| `fix`      | correção de bug                        |
| `refactor` | reorganização sem mudar comportamento  |
| `perf`     | desempenho                             |
| `test`     | testes                                 |
| `docs`     | documentação                           |
| `chore`    | manutenção, dependências, configuração |
| `ci`       | pipelines                              |

- O nome segue `branches.pattern`, que por padrão é `{type}/{issue}`: `feat/42`, `fix/108`.
- Só `[a-z0-9/-]`.
- O tipo da branch define o tipo dos commits (`feat/42` → `feat(...)`).

## Base

| Situação                    | Parte de                                    | PR para                                         |
| --------------------------- | ------------------------------------------- | ----------------------------------------------- |
| Trabalho normal             | `origin/<integration>` (ex.: `develop`)     | `<integration>`                                 |
| Repo só com `main`          | `origin/<production>`                       | `<production>`                                  |
| Correção urgente (hotfix)   | `origin/<production>`                       | `<production>`, depois sincroniza a integração  |
| Subissue de épico (`/flow:epic`) | `origin/<epicPrefix><nº>`              | `<epicPrefix><nº>`                              |

O `forge start` parte **sempre do remoto** (`origin/...`) recém-buscado, nunca da branch local, que pode estar atrasada. Se a integração não existir no remoto, ele parte da produção.

## Workflow

1. **Issue.** Se o número não veio em `$ARGUMENTS`, procure uma issue existente antes de criar outra. Para criar:

   ```bash
   forge issue create --title "feat(escopo): descrição curta" --body-file - <<'EOF'
   ## Contexto
   Por que isso importa e para quem.
   ## Escopo
   O que entra e o que fica de fora.
   ## Aceite
   - [ ] critério verificável 1
   - [ ] critério verificável 2
   EOF
   ```

   Corpo com várias linhas sempre por heredoc ou arquivo (`--body-file`); `\n` dentro de `--body "…"` aparece literal no forge. Vale também para PR e comentário.

   Use o número devolvido e **nunca invente um**. O `forge` aplica o assignee configurado e adiciona ao board, se houver um.
   Para trabalho com spec (plugin `sdd`), a issue aponta para `docs/features/<id>-<slug>/`.

   **O número da branch é a issue que o PR resolve.** No merge, ela é fechada pelo `/flow:merge` e, com a branch ligada pelo `forge start`, pelo GitHub, mesmo que o corpo do PR diga só `Refs #N`. Trabalho que só **referencia** uma issue que deve seguir aberta (a spec, o plano ou o contrato de uma feature ainda não implementada; um documento sobre a issue) ganha **issue própria**, como `docs(F03): spec de <título>` com a linha `Parte de #<issue da feature>` no corpo, e a branch leva o número dela (`docs/<nº novo>`). Nunca use o número da issue da feature numa branch que não a conclui.

   **Issue existente: o PR a conclui?** Antes de criar a branch com o número dela, confirme que o trabalho a conclui. Só referencia (a spec de uma feature ainda não implementada): crie a issue própria, como acima.

   **Issue existente: procure um handoff.** `forge issue view <nº> --json` e pegue o **último** comentário (a lista vem em ordem cronológica) cujo corpo começa com `<!-- harness-handoff -->`, publicado pelo `/flow:handoff`. Achou: leia antes de começar e diga ao usuário de onde está retomando. Ele é o retrato de outro momento: confira o que afirma contra o estado real (branch no remoto, commits, PR, CI), e o que diverge vale pelo estado real. Os próximos passos dele são ponto de partida, não ordem.

2. **Confirme o tipo** com o usuário quando ele não estiver óbvio pela issue.

3. **Onde trabalhar.** Na dúvida, veja `/flow:worktree`.
   - **Branch da issue já existe no remoto** (retomada, com ou sem handoff): `git fetch origin` e procure-a com `git branch -r --list 'origin/*/<nº>'`. Existe: **retome nela**, sem criar outra, e continue a implementação.
     - Pasta atual: `git switch <tipo>/<nº>` (cria a local seguindo a remota). Se o git disser que ela já está em outro worktree, trabalhe naquele worktree (`wt ls` mostra o caminho).
     - Worktree irmão: `wt new <tipo>/<nº>`, com o tipo **da branch remota**. Só o número faria o `wt` deduzir o tipo pelo título da issue, e um tipo diferente criaria outra branch.
   - Não existe: **crie a branch** com o `forge start`. Ele confere se a issue existe e está aberta, busca a base no remoto, cria a branch pelo `branches.pattern`, liga à issue e publica com `push -u`:
   ```bash
   forge start <nº> --type <tipo>                 # na pasta atual (recusa com mudanças sem commit)
   forge start <nº> --type <tipo> --worktree      # worktree irmão via wt new (deps, porta e env próprios)
   forge start <nº> --type fix --hotfix           # parte da produção
   forge start <nº> --type <tipo> --epic <nº-épico>   # subissue: parte da epic branch
   ```
   Se a ligação com a issue falhar, ele só avisa e segue. Use `--worktree` quando outro agente trabalha no checkout principal ou para um segundo dev server; na dúvida, veja `/flow:worktree`. Depois, continue **dentro** do worktree, com `cd` absoluto em todo comando. A ligação faz o GitHub fechar a issue quando um PR dessa branch é mesclado na branch padrão; por isso a branch leva só o número da issue que o trabalho conclui (passo 1).

## Regras

- Nada de commit direto em `develop` ou `main`. O hook do harness bloqueia.
- Hotfix usa `forge start <nº> --type fix --hotfix`, que parte de `origin/<production>`, nunca da integração.
- Uma branch só pode estar em um worktree por vez.

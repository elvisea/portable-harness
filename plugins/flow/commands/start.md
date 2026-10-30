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

2. **Confirme o tipo** com o usuário quando ele não estiver óbvio pela issue.

3. **Crie a branch** com o `forge start`. Ele confere se a issue existe e está aberta, busca a base no remoto, cria a branch pelo `branches.pattern`, liga à issue e publica com `push -u`:
   ```bash
   forge start <nº> --type <tipo>                 # na pasta atual (recusa com mudanças sem commit)
   forge start <nº> --type <tipo> --worktree      # worktree irmão via wt new (deps, porta e env próprios)
   forge start <nº> --type fix --hotfix           # parte da produção
   forge start <nº> --type <tipo> --epic <nº-épico>   # subissue: parte da epic branch
   ```
   Se a ligação com a issue falhar, ele só avisa e segue. Use `--worktree` quando outro agente trabalha no checkout principal ou para um segundo dev server; na dúvida, veja `/flow:worktree`. Depois, continue **dentro** do worktree, com `cd` absoluto em todo comando.

## Regras

- Nada de commit direto em `develop` ou `main`. O hook do harness bloqueia.
- Hotfix usa `forge start <nº> --type fix --hotfix`, que parte de `origin/<production>`, nunca da integração.
- Uma branch só pode estar em um worktree por vez.

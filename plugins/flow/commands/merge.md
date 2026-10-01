---
description: Mescla o PR com CI verde (merge commit), fecha as issues resolvidas, limpa branch e worktree locais e mantém a release em dia.
argument-hint: "[número do PR]"
disable-model-invocation: true
---

# Merge e pós-merge

## Quem autoriza

| PR                                                  | Merge                                                      |
| --------------------------------------------------- | ---------------------------------------------------------- |
| Branch de trabalho → integração (ou `main` em repo de branch única) | `merge.approval: "all"` (padrão): **só com OK explícito**. `"release-only"`: autorizado assim que a CI passa |
| Sincronização `production` → `integration`          | `all`: OK explícito, com a validação local registrada no PR. `release-only`: autorizado com a validação registrada (o `[skip ci]` da release impede a CI) |
| Release `integration` → `production`                | **só com OK explícito** (gera tag, release, imagem, deploy) |
| Hotfix → `production`                               | só com OK explícito                                        |

Sem CI verde ou com conflito, não se mescla em nenhum caso.

A regra vem de `.harness/config.json` → `merge.approval` (padrão `"all"`) e é **garantida pelo hook**: com `all`, todo `forge pr merge`/`gh pr merge` abre a confirmação para o usuário.

**Uma pergunta só.** Com `all`, **não** pergunte no chat "posso mesclar?": mostre o resumo (número, título, base, URL, estado da CI e o que o merge dispara, como release, tag ou deploy) e **rode o `forge pr merge`**. A confirmação do hook é o OK do usuário: "Yes" mescla e "No" cancela; nesse caso, pare e pergunte o que ele quer. Se o usuário já autorizou no chat, o hook pergunta do mesmo jeito, e isso é esperado. Com `release-only`, o hook não intercepta: peça o OK no chat para release e hotfix.

## Workflow

1. **Working tree limpo** (`git status`). Mudança local pendente: commite, guarde ou pare.
2. **Localize e confira o PR.** O número vem em `$ARGUMENTS` ou da branch atual:
   ```bash
   forge pr view [N]            # state, base, head, mergeable
   forge ci status N            # precisa estar "success" (ou "none" quando paths-ignore)
   ```
   Aborte se o PR não estiver `open`, se `mergeable` for `false` ou se a CI não estiver verde.

3. **Resumo antes do merge:** número, título, base, URL, CI e o que o merge dispara. Com `merge.approval: "all"`, o OK é a confirmação do hook no passo seguinte (não pergunte no chat também). Com `release-only`, peça o OK no chat quando a tabela exigir.

4. **Mescle** com merge commit. `--squash` ou `--rebase` só se o usuário pedir:
   ```bash
   forge pr merge N            # apaga a branch remota; mantém automaticamente develop/main de origem
   ```

5. **Limpe o ambiente local.** Remova o worktree **antes** de apagar a branch:
   ```bash
   git switch <integration> && git pull --ff-only origin <integration>
   wt rm <nº>                    # se o trabalho foi num worktree (cuida de banco/porta/compose)
   git branch -d <branch>        # -d só apaga o que foi mesclado; "not fully merged" → investigar, não -D
   ```

6. **Feche as issues.** Comece com `forge pr refs N`, que lista os números da branch e das linhas `Closes #N` com o estado de cada um.
   - Se a base do PR é a **branch padrão** do repo (`forge info` → `defaultBranch`), o forge fecha as issues sozinho. Só confira.
   - Se não é, por exemplo um PR para `develop` com padrão `main`, feche aqui:
     - Issue vinda da **branch** (`source: branch`), aberta e não PR: `forge issue close <n> --comment "Concluída no PR #N, mesclado na <base>. Chega à <production> com a próxima release."`
     - Issue vinda do **corpo** (`source: body`): **confirme com o usuário** antes de fechar.
     - Item com `isPr: true` ou já fechado: ignore. Issues e PRs compartilham a numeração.

7. **Release aberta:** se existir um PR `integration → production`, acrescente o PR mesclado à lista e o `Closes #<issue>` na descrição dele (`forge pr edit-body`).

8. **Relate:** branch atual, commit de merge, issues fechadas, branch e worktree removidas.

## Release (`integration` → `production`)

1. **Antes de pedir o OK:** rode `qa:release-check` (plugin `qa`) na integração e registre o resultado na descrição do PR. Se a integração mudar depois, refaça a checagem ou mostre com `git diff --stat` que o diff novo não toca código, build nem dependências.
2. **Com OK explícito:** `forge pr merge N`. O `forge` mantém a branch de integração.
3. **Acompanhe o workflow de release** (tag, changelog, imagem) com `forge ci status`/`forge ci logs` no commit de merge.
4. **Sincronize a integração** com a produção, que ficou à frente com o commit de release:
   - abra o PR `production → integration`:
     ```bash
     forge pr create --base <integration> --head <production> --title "chore(release): sincroniza <integration> com a <production> após a v<versão>"
     ```
   - Se o topo tiver `[skip ci]`, valide num worktree destacado e registre o resultado num comentário:
     ```bash
     W="$(mktemp -d)/sync"; git worktree add --detach "$W" origin/<production>
     (cd "$W" && pm install && gates); git worktree remove --force "$W"
     ```
   - mescle com `forge pr merge N`, que mantém a branch de origem;
   - confira: `git rev-list --left-right --count origin/<integration>...origin/<production>` deve dar `1 0`.

## Regras

- ❌ Nunca `push --force` nem commit direto em `develop`/`main`. O hook bloqueia.
- ❌ Nunca mesclar release ou hotfix sem OK explícito.
- ❌ Nunca usar `--admin` para pular a proteção de branch.

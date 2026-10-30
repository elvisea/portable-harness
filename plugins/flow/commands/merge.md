---
description: Mescla o PR com CI verde (merge commit), fecha as issues resolvidas, limpa branch e worktree locais e mantém a release em dia.
argument-hint: "[número do PR]"
disable-model-invocation: true
---

# Merge e pós-merge

## Quem autoriza

| PR                                                  | Merge                                                      |
| --------------------------------------------------- | ---------------------------------------------------------- |
| Sub-PR → `epic/<nº>` (`forge pr merge N --base epic/<nº>`) | sem OK: o `forge` confere a base e o PR final da epic é que passa pela regra abaixo |
| Branch de trabalho → integração (ou `main` em repo de branch única) | `merge.approval: "all"` (padrão): **só com OK explícito**. `"release-only"`: autorizado assim que a CI passa |
| Sincronização `production` → `integration`          | `all`: OK explícito, com a validação local registrada no PR. `release-only`: autorizado com a validação registrada (o `[skip ci]` da release impede a CI). Exceção: com `release.syncAutoMerge: true`, o job `sync` do `release.yml` mescla sozinho quando a integração só está atrás, por decisão do dono registrada na config |
| Release `integration` → `production`                | **só com OK explícito** (gera tag, release, imagem, deploy) |
| Hotfix → `production`                               | só com OK explícito                                        |

Sem CI verde ou com conflito, não se mescla em nenhum caso.

A regra vem de `.harness/config.json` → `merge.approval` (padrão `"all"`) e é **garantida pelo hook**: com `all`, todo `forge pr merge`/`gh pr merge` abre a confirmação para o usuário.

**O OK é no chat.** Mostre o resumo (número, título, base, URL, estado da CI e o que o merge dispara, como release, tag ou deploy) e **pergunte** "posso mesclar o #N?". Espere a resposta. Com o OK ("pode mesclar o #N", "sim"), rode o `forge pr merge N`: o hook lê a última mensagem do usuário e, se ela autoriza **aquele** PR, libera sem perguntar de novo. Sem OK no chat, o hook abre a confirmação do Claude Code como rede de segurança. Não tente mesclar antes da resposta. Com `release-only`, PR para a integração com CI verde não precisa de OK; release e hotfix sim, no chat.

## Workflow

1. **Working tree limpo** (`git status`). Mudança local pendente: commite, guarde ou pare.
2. **Localize e confira o PR.** O número vem em `$ARGUMENTS` ou da branch atual:
   ```bash
   forge pr view [N]            # state, base, head, mergeable
   forge ci status N            # precisa estar "success" (ou "none" quando paths-ignore)
   ```
   Aborte se o PR não estiver `open`, se `mergeable` for `false` ou se a CI não estiver verde.

3. **Resumo e OK no chat:** número, título, base, URL, CI e o que o merge dispara; pergunte "posso mesclar o #N?" e espere a resposta (com `release-only`, só quando a tabela exigir).

4. **Mescle** com merge commit. `--squash` ou `--rebase` só se o usuário pedir:
   ```bash
   forge pr merge N            # apaga a branch remota; mantém automaticamente develop/main de origem
   ```

5. **Pós-merge** com o `forge pr finish`, a partir do checkout principal:
   ```bash
   forge pr finish N
   ```
   Ele volta à base com `pull --ff-only`, remove o worktree (`wt rm`) antes da branch e apaga a branch local com `git branch -d`. Se aparecer "not fully merged", investigue em vez de usar `-D`. Também:
   - fecha as issues que vieram da **branch**;
   - não mexe nas do **corpo** (`Closes #N`) quando a base é a branch padrão: o GitHub as fecha. Se alguma seguir aberta, ela aparece como `pendente`;
   - atualiza o PR de release aberto (`integration → production`) com o PR e os `Closes`.

   As que aparecerem como `pendente` vieram do corpo do PR. **Confirme com o usuário** e, com o OK, rode `forge pr finish N --close-body`.

6. **Repo de branch única** (`branches.integration: null`): o merge na `main` já é release. Acompanhe o release/deploy do commit de merge com `forge release watch --pr N` e, se o `AGENTS.md` documentar um health check de produção, rode-o no fim. Relate a versão publicada.
7. **Relate:** branch atual, commit de merge, issues fechadas, branch e worktree removidas.

## Release (`integration` → `production`)

1. **Antes de pedir o OK:** rode `qa:release-check` (plugin `qa`) na integração e registre o resultado na descrição do PR. Se a integração mudar depois, refaça a checagem ou mostre com `git diff --stat` que o diff novo não toca código, build nem dependências.
2. **Com OK explícito:** `forge pr merge N`. O `forge` mantém a branch de integração.
3. **Acompanhe o workflow de release** (tag, changelog, imagem). Ele roda por push na produção e não aparece no `forge ci status`, que lê os checks do PR:

   ```bash
   forge release watch --pr N   # run do release.yml no commit de merge do PR; --workflow <arquivo> se for outro
   ```

   Ele espera o run **do commit de merge**, não o de uma release anterior nem o commit `[skip ci]` que a release cria, e mostra a última tag. Saída 0 = release ok; 1 = o run falhou (`forge ci logs <run>`); 3 = nenhum run para o commit (paths-ignore ou workflow ausente). Confira também o que o `AGENTS.md` ou o `.harness/` do projeto disserem sobre imagem e deploy.
4. **Sincronize a integração** com a produção, que ficou à frente com o commit de release:

   ```bash
   forge release sync           # in-sync | behind | diverged, com a contagem e o PR de sincronização aberto
   ```

   Saída 0 só em `in-sync`; 1 em `behind` e `diverged` é o estado esperado antes da sincronização, não erro do comando.

   - **`in-sync`** (contagem `N 0`, normalmente `1 0`): o job `sync` do `release.yml` já mesclou (`release.syncAutoMerge`). Encerre.
   - **`behind`** (`0 N`) com PR aberto: valide como abaixo e mescle com OK.
   - **`behind`** sem PR (job com aviso, sem permissão do Actions, ou repo sem o `release.yml` gerado): abra o PR:
     ```bash
     forge pr create --base <integration> --head <production> --title "chore(release): sincroniza <integration> com a <production> após a v<versão>"
     ```
     Rode de um checkout que não esteja na produção: com o `--head` igual à branch atual, o `forge pr create` aplica a pré-checagem.
   - **`diverged`**: a integração tem commits próprios, e o PR de sincronização leva também um merge normal. Precisa de CI ou validação.
   - Se o topo tiver `[skip ci]`, valide num worktree destacado e registre o resultado num comentário:
     ```bash
     W="$(mktemp -d)/sync"; git worktree add --detach "$W" origin/<production>
     (cd "$W" && pm install && gates); git worktree remove --force "$W"
     ```
   - Mescle com `forge pr merge N`, que mantém a branch de origem, e confirme com `forge release sync`, que deve dar `in-sync`.

## Regras

- ❌ Nunca `push --force` nem commit direto em `develop`/`main`. O hook bloqueia.
- ❌ Nunca mesclar release ou hotfix sem OK explícito.
- ❌ Nunca usar `--admin` para pular a proteção de branch.

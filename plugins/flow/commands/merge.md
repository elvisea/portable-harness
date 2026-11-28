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

A regra vem de `.harness/config.json` → `merge.approval` (padrão `"all"`) e é **garantida pelo hook**: com `all`, todo `forge pr merge`/`gh pr merge` abre a confirmação para o usuário, menos o sub-PR mesclado pelo `forge` com `--base` na epic branch. Rode o merge **num comando só dele**: encadeado com outros (`git commit … && git push && forge pr merge N`), qualquer trecho que peça confirmação (o merge, ou o commit e o push antes dele) segura a linha inteira.

**O OK é no chat.** Mostre o resumo (número, título, base, URL, estado da CI e o que o merge dispara, como release, tag ou deploy) e **pergunte** "posso mesclar o #N?". Espere a resposta. Com o OK ("pode mesclar o #N", "sim"), rode o `forge pr merge N`: o hook procura no chat a mensagem mais recente do usuário sobre o merge **daquele** PR e, se ela autoriza, libera sem perguntar de novo. Sem OK no chat, o hook abre a confirmação do Claude Code como rede de segurança. Não tente mesclar antes da resposta.

- **O primeiro OK nunca é dispensado.** Sem um OK do usuário para este PR que você consiga apontar na conversa, pergunte. Na dúvida (contexto compactado, por exemplo), pergunte uma vez: quem decide é o hook, não a sua lembrança.
- **Dado o OK, ele vale até o merge**, mesmo com outras mensagens depois ("ok, quando a CI ficar verde pode mesclar o #N"). Não repita a pergunta.
- **O OK não dispensa as checagens.** CI verde e `mergeable` (passos 1 e 2 do Workflow) continuam valendo. Se o PR mudou depois do OK (commits novos, outra base), mostre o resumo de novo e pergunte outra vez.
- **"Espera" ou "cancela"** sobre o PR ou sobre o merge desfaz o OK: não mescle e peça um OK novo antes de seguir.
- **Mais de um repo na sessão** (`autonomy.roots`): o OK é por número de PR. Diga o repo no resumo e na pergunta ("posso mesclar o #N de <repo>?").

Com `release-only`, PR para a integração com CI verde não precisa de OK; release e hotfix sim, no chat.

## Workflow

1. **Working tree limpo** (`git status`). Mudança local pendente: commite, guarde ou pare.
2. **Localize e confira o PR.** O número vem em `$ARGUMENTS` ou da branch atual:
   ```bash
   forge pr view [N]            # state, base, head, mergeable
   forge ci status N            # precisa estar "success" (ou "none" quando paths-ignore)
   ```
   Aborte se o PR não estiver `open`, se `mergeable` for `false` ou se a CI não estiver verde.
   **Aprovação visual** (PR para a integração ou a produção; sub-PR da epic não): `git fetch origin <base> <head>` e o comando de "Diff com tela" do `/flow:pr` (§ Aprovação visual) com `origin/<base>...origin/<head>`. Listou arquivo e o corpo do PR (`body` no `forge pr view N --json`) não tem a linha `Aprovação visual:`: ponha um **aviso** no resumo do passo 3 ("PR com tela sem aprovação visual registrada"). Não bloqueia: quem dá o OK do merge é o dono, e ele decide se vê os prints antes.

3. **Resumo e OK no chat:** número, título, base, URL, CI, o que o merge dispara e o aviso de aprovação visual, se houver; pergunte "posso mesclar o #N?" e espere a resposta (com `release-only`, só quando a tabela exigir).

4. **Mescle** com merge commit. `--squash` ou `--rebase` só se o usuário pedir:
   ```bash
   forge pr merge N            # tenta apagar a branch remota; mantém automaticamente develop/main de origem
   ```
   Se a saída disser `branch remota … mantida (<motivo>)`, o merge saiu, mas a branch ficou no remoto: não tente apagá-la por fora do `forge`; repasse o motivo no relato (passo 9) e deixe a decisão ao usuário. "(branch de origem mantida)" não é aviso: é develop/main ou `--keep-branch`.

5. **Limpe o ambiente local.** Remova o worktree **antes** de apagar a branch:
   ```bash
   git switch <integration ou production> && git pull --ff-only origin <integration ou production>
   wt rm <nº>                    # se o trabalho foi num worktree (cuida de banco/porta/compose)
   git branch -d <branch>        # -d só apaga o que foi mesclado; "not fully merged" → investigar, não -D
   ```

6. **Feche as issues.** Comece com `forge pr refs N`, que lista os números da branch e das linhas `Closes #N` com o estado de cada um.
   - **PR que não conclui a issue da branch.** O número da branch conta como resolvido, mas um PR só de documentação de uma feature aberta (branch `docs/<nº>`, corpo com só `Refs #<nº>` ou `Parte de #<nº>`, sem `Closes` para ela) não a conclui. Nesse caso, **não feche** a issue `source: branch`: ela deve seguir aberta. Se o GitHub já a fechou no merge (branch ligada pelo `forge branch-link`), avise e pergunte "reabro a #<n>?"; com OK: `forge issue reopen <n> --comment "Reaberta: fechada pelo merge do PR #N, que só a referenciava."`
   - Se a base do PR é a **branch padrão** do repo (`forge info` → `defaultBranch`), o forge fecha sozinho só as issues do **corpo** (`Closes #N`). Confira; a issue vinda só da **branch** (`source: branch`) que seguir aberta e não for PR, feche (salvo o caso acima): `forge issue close <n> --comment "Concluída no PR #N."`
   - Se não é, por exemplo um PR para `develop` com padrão `main`, feche aqui:
     - Issue vinda da **branch** (`source: branch`), aberta e não PR (salvo o caso acima): `forge issue close <n> --comment "Concluída no PR #N, mesclado na <base>. Chega à <production> com a próxima release."`
     - Issue vinda do **corpo** (`source: body`): **confirme com o usuário** antes de fechar.
     - Item com `isPr: true` ou já fechado: ignore. Issues e PRs compartilham a numeração.
   - **Confira as referências.** Leia o corpo (`forge pr view N --json`, campo `body`): issue citada só como referência (`Refs #n`, `Parte de #n`, sem `Closes`) deve seguir aberta. Veja o estado com `forge issue view <n>`; se fechou no merge, avise no relato e reabra como acima, com OK.

7. **Release aberta:** se existir um PR `integration → production`, acrescente o PR mesclado à lista e o `Closes #<issue>` na descrição dele (`forge pr edit-body`).

8. **Repo de branch única** (`branches.integration: null`): o merge na `main` já é release. Acompanhe o workflow de release/deploy do commit de merge: `MERGE=$(forge pr view N --json | jq -r .mergeCommit)` e `forge ci wait --ref "$MERGE" --workflow <release.yml> --appear 300` (exit 3: o workflow não rodou nesse commit; confira com `forge release view`) e, se o `AGENTS.md` documentar um health check de produção, rode-o no fim. Relate a versão publicada.
9. **Relate:** branch atual, commit de merge, issues fechadas (e as reabertas no passo 6), branch e worktree removidas e, se o passo 4 avisou, a branch remota mantida com o motivo.

## Release (`integration` → `production`)

1. **Antes de pedir o OK:** rode `qa:release-check` (plugin `qa`) na integração e registre o resultado na descrição do PR. Se a integração mudar depois, refaça a checagem ou mostre com `git diff --stat` que o diff novo não toca código, build nem dependências.
2. **Com OK explícito:** `forge pr merge N`. O `forge` mantém a branch de integração.
3. **Acompanhe o workflow de release** (tag, changelog, imagem). Ele roda por push na produção, então não aparece nos checks do PR (`forge ci status N`). Espere o run **do commit de merge**, não o de uma release anterior:

   ```bash
   MERGE=$(forge pr view N --json | jq -r .mergeCommit)
   forge ci wait --ref "$MERGE" --workflow <release.yml> --appear 300   # falhou: forge ci logs <run>
   git fetch origin --tags && git describe --tags --abbrev=0
   ```

   Exit 3 do `ci wait`: o workflow não rodou nesse commit (`paths-ignore`, `[skip ci]`, nome errado). Confira a release publicada (`forge release view v<versão>`) e o que o `AGENTS.md` ou o `.harness/` do projeto disserem sobre imagem e deploy.
4. **Sincronize a integração** com a produção, que ficou à frente com o commit de release. Com o `release.yml` do `harness release`, o job `sync` já cuidou disso. Procure o PR na linha `<production> → <integration>` do `forge pr list --base <integration> --state all`:
   - **mesclado pelo job** (`release.syncAutoMerge`): só confira o `1 0` abaixo e encerre;
   - **aberto com comentário** (a integração tem commits próprios): valide como abaixo e mescle com OK;
   - **nenhum** (job com aviso, sem permissão do Actions, ou repo sem o `release.yml` gerado): siga os itens abaixo.

   Antes, `git rev-list --left-right --count origin/<integration>...origin/<production>` deve dar `0 N` (integração só atrás); se a integração tiver commits próprios, o PR de sincronização leva também um merge normal e precisa de CI ou validação.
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

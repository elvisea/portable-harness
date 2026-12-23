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
   Se a saída disser `branch remota … mantida (<motivo>)`, o merge saiu, mas a branch ficou no remoto: não tente apagá-la por fora do `forge`; repasse o motivo no relato (passo 7) e deixe a decisão ao usuário. "(branch de origem mantida)" não é aviso: é develop/main ou `--keep-branch`.

5. **Pós-merge** com o `forge pr finish`, a partir do checkout principal:
   ```bash
   forge pr finish N
   ```
   Ele volta à base com `pull --ff-only`, remove o worktree (`wt rm`) antes da branch e apaga a branch local com `git branch -d`. Se aparecer "not fully merged", investigue em vez de usar `-D`. Também:
   - fecha as issues que vieram da **branch**;
   - não mexe nas do **corpo** (`Closes #N`) quando a base é a branch padrão: o GitHub as fecha. Se alguma seguir aberta, ela aparece como `pendente`;
   - atualiza o PR de release aberto (`integration → production`) com o PR e os `Closes`.

   As que aparecerem como `pendente` vieram do corpo do PR. **Confirme com o usuário** e, com o OK, rode `forge pr finish N --close-body`.
   - **PR que não conclui a issue da branch** (só `Refs #n` ou `Parte de #n`, sem `Closes` para ela): ela deve seguir aberta. O `finish` fecha a issue da branch; se for o caso, pergunte "reabro a #<n>?" e, com OK, `forge issue reopen <n> --comment "Reaberta: o PR #N só a referenciava."`
   - **Confira as referências** no corpo (`forge pr view N --json`, campo `body`): issue citada sem `Closes` que tenha fechado, avise no relato e reabra como acima, com OK.

6. **Repo de branch única** (`branches.integration: null`): o merge na `main` já é release. Acompanhe o release/deploy do commit de merge com `forge release watch --pr N` e, se o `AGENTS.md` documentar um health check de produção, rode-o no fim. Relate a versão publicada.
7. **Relate:** branch atual, commit de merge, issues fechadas (e as reabertas no passo 5), branch e worktree removidas e, se a branch remota foi mantida, o motivo.

## Release (`integration` → `production`)

1. **Antes de pedir o OK:** rode `qa:release-check` (plugin `qa`) na integração e registre o resultado na descrição do PR. Se a integração mudar depois, refaça a checagem ou mostre com `git diff --stat` que o diff novo não toca código, build nem dependências.
2. **Com OK explícito:** `forge pr merge N`. O `forge` mantém a branch de integração.
3. **Acompanhe o workflow de release** (tag, changelog, imagem). Ele roda por push na produção e não aparece no `forge ci status`, que lê os checks do PR:

   ```bash
   forge release watch --pr N   # run do release.yml no commit de merge do PR; --workflow <arquivo> se for outro
   ```

   Ele espera o run **do commit de merge**, não o de uma release anterior nem o commit `[skip ci]` que a release cria, e mostra a última tag. Saída 0 = release ok; 1 = o run falhou (`forge ci logs <run>`); 3 = nenhum run para o commit (paths-ignore ou workflow ausente). Confira também o que o `AGENTS.md` ou o `.harness/` do projeto disserem sobre imagem e deploy.
4. **Sincronize a integração** com a produção, que ficou à frente com o commit de release. Com o `release.yml` do `harness release`, o job `sync` já cuidou disso. Procure o PR na linha `<production> → <integration>` do `forge pr list --base <integration> --state all`:
   - **mesclado pelo job** (`release.syncAutoMerge`): só confira o `1 0` abaixo e encerre;
   - **aberto com comentário** (a integração tem commits próprios): valide como abaixo e mescle com OK;
   - **nenhum** (job com aviso, sem permissão do Actions, ou repo sem o `release.yml` gerado): siga os itens abaixo.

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

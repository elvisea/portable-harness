---
description: Integra um lote de sub-issues de um épico numa branch epic/<nº> — sub-PRs sem CI (gates locais como rede) e um único PR final para a integração, com uma CI e um deploy.
argument-hint: "<nº do épico> [abrir | sub <nº-issue> | fechar]"
---

# Épico (epic branch + sub-PRs)

Concentra num **único PR final** a CI e o deploy de um lote de sub-issues do mesmo épico.

## Quando usar

- Várias sub-issues do mesmo épico que só fazem sentido juntas (refatoração em camadas, migração, feature grande quebrada em partes).
- Minutos de CI limitados (cota do GitHub Actions) ou runner self-hosted com pouca capacidade (jobs em fila).
- Cada merge na integração dispara deploy de staging e você não quer N deploys intermediários.

Feature do sdd fatiada em uma sub-issue por fase (`/sdd:spec` § 6): o `/sdd:loop --by-phase` segue este fluxo e acrescenta o review por fase e a avaliação do contrato no fim.

**Não use** para trabalho avulso ou com poucas issues independentes. Nesse caso, use o fluxo normal (`/flow:ship`).

## Como funciona

A CI só dispara em PR cuja base é a integração ou a produção (`on.pull_request.branches`, como no CI gerado pelo `harness ci`). Por isso, sub-PRs com base em `epic/<nº>` **não rodam CI nem deploy**. A rede de qualidade deles é o `gates` local, mais o review.

> Confira o workflow do projeto: se ele dispara em `pull_request` sem filtro de branch, os sub-PRs também rodam CI. A estratégia continua valendo para agrupar o trabalho e o deploy, mas não economiza minutos.

## Abrir

```bash
git fetch origin <integration>
git switch -c epic/<nº> origin/<integration> && git push -u origin epic/<nº>
```

O prefixo vem de `branches.epicPrefix` no `.harness/config.json` (padrão `epic/`). A epic branch é criada à mão: o `forge start` cria só as branches das sub-issues. Registre na issue do épico a lista de sub-issues e a ordem planejada:

```bash
forge issue comment <épico> --body-file - <<'EOF'
Sub-issues, na ordem: #12 (schema), #13 (API), #14 (tela).
EOF
```

## Cada sub-issue

Disparar o `/flow:epic` autoriza o fluxo das sub-issues e do PR final: commits e PRs saem sem pedir OK a cada um. O merge das sub-PRs na epic também não pede OK quando sai com `forge pr merge <N> --base epic/<nº>`: o `forge` confere a base e falha se não for a epic, e o hook libera. O PR final `epic → integração` segue o `merge.approval`: **peça o OK no chat** (`/flow:merge`). Uma vez dado, ele vale até o merge, mesmo com outras mensagens depois, sem pedir de novo. Com a autonomia ligada (padrão), os comandos e edições dentro do repo e dos worktrees também não pedem confirmação (seção "Autonomia no workspace" do `docs/hooks.md` do harness).

1. Worktree a partir da epic branch, nunca da integração: `forge start <nº-sub> --type <tipo> --epic <nº> --worktree`.
2. Implementação e **`gates` completo local**. Não há CI neste PR: os gates locais **são** o gate.
3. Review local: `/flow:review` ou o agente `code-reviewer`.
4. PR com base na epic branch: `forge pr create --base epic/<nº> …`, com `Closes #<nº-sub>` no corpo.
5. Encerre o dev da sub-issue enquanto o worktree existe, antes do merge (que pode remover o worktree): `wt stop <nº-sub>` no checkout principal, mesmo que o agente diga que já encerrou. Dev órfão segura memória e porta.
6. Merge na epic branch: `forge pr merge <N> --base epic/<nº>` (sem pedir OK; apaga a sub-branch). Rode o merge num comando só dele, sem encadear com commit, push ou `forge pr create`: se qualquer trecho da linha pedir confirmação (o commit, o push ou o `forge pr create` encadeado), a cadeia inteira para. **Pule o `pr-watch`**, porque não há CI para acompanhar (`forge ci wait` sairia com 3).
7. Antes da próxima sub-issue: `git fetch origin epic/<nº>`. O próximo worktree parte da epic atualizada.

A issue da sub-PR **não** fecha nesse merge. O auto-close do GitHub só dispara na branch padrão.

## Fechar

1. Faça o fechamento num worktree da epic branch criado pelo `wt`: `wt new <epicPrefix><nº>` (ex.: `wt new epic/12`, que cria `../<repo>-12` seguindo a branch remota, com portas, env e compose próprios; o `wt` lê o que vem antes da primeira `/` como tipo, então o prefixo precisa ser `<palavra>/`). Nunca `git worktree add` à mão: sem o estado do `wt`, o compose que o `gates` sobe fica com o nome da pasta e escapa da limpeza. Lá dentro, traga a integração para a epic (`git merge origin/<integration>`) e rode `gates`.
2. Abra um PR único `epic/<nº> → <integration>` que **acumula os `Closes #N` de todas as sub-issues** no corpo, mais a do épico se for o caso. Diff com tela: antes, a aprovação visual do `/flow:pr` (§ Aprovação visual), que vale para este PR e não para os sub-PRs.
3. Esse PR roda a CI: use o `pr-watch` normalmente.
4. Volte ao checkout principal (`cd` para a raiz dele) e mescle com `/flow:merge`, que remove o worktree da epic (`wt rm <nº>`, com o compose dele). De dentro do worktree, o `wt rm` recusa apagar a pasta atual. O `forge` mantém branches de integração e produção, mas apaga a `epic/<nº>`, que é branch de trabalho. Use `--keep-branch` se ainda for usá-la.
5. O `/flow:merge` já roda o `forge pr finish <N>`, que fecha a issue do épico (o número da branch) e lista como `pendente` as do corpo que o GitHub não fechou. Com o OK do usuário, feche-as com `forge pr finish <N> --close-body`. Se o épico ainda tem sub-issue aberta, ele deve seguir aberto: reabra com `forge issue reopen <nº>`.

## Regras

- Nunca pule o `gates` local nos sub-PRs. Até o PR final, ele é a única rede.
- Mudança de workflow (`.github/workflows`) só passa a valer quando chega na integração.
- Sub-issues paralelas tocando os mesmos arquivos (rotas, módulo raiz, índice) geram conflito. Ordene a sequência ou serialize esses pontos.
- Épico parado por muito tempo: traga a integração para a epic com frequência, para o PR final não virar um merge gigante.

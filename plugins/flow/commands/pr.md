---
description: Valida (gates + review), abre o pull request com resumo, verificação e Closes #N, e passa para o pr-watch acompanhar a CI.
argument-hint: "[base; padrão: branch de integração]"
---

# Pull request

## Pré-requisitos

1. Branch de trabalho com commits em Conventional Commits (`/flow:commit`).
2. **Gates verdes.** Rode `gates`, completo, com build.
3. **Review** sem crítico em aberto (`/flow:review` ou agente `code-reviewer`).
4. **Verificação no navegador**, quando houver mudança visual ou de rota: `qa:smoke` (plugin `qa`). Para feature com contrato: `sdd:evaluate`.
5. **Branch atualizada** com a base: `git fetch origin && git merge origin/<base>`. Se entrou algo novo, rode `gates` de novo.

## Base

| PR                         | Base                                       |
| -------------------------- | ------------------------------------------ |
| Trabalho normal            | `branches.integration` (ou `production` se não houver integração) |
| Release                    | `production`, a partir da integração       |
| Hotfix                     | `production`                               |
| Subissue de épico          | `<epicPrefix><nº>`                         |

## Descrição

Se o repo tem template de PR (`.github/pull_request_template.md`, `.github/PULL_REQUEST_TEMPLATE.md`), **siga o template do repo** e preencha as seções dele com o conteúdo abaixo. Sem template, use este:

O título segue o formato de um Conventional Commit: `tipo(escopo): descrição`.

```markdown
## Resumo
O que muda e por quê, em 2–4 linhas.

## Para revisar
Decisão que o dono precisa confirmar, risco conhecido, texto público novo. (Omitir se não houver.)

## O que muda
- Bullets por área, com os arquivos principais.

## Verificação
- Gates: <saída resumida do `gates`>.
- O que foi conferido no navegador, na API ou no build de produção.

<seção "Achados do harness (N)", se houver; veja abaixo>

Closes #N
```

- Só registre a verificação que foi realmente executada.
- `Closes #N` vai numa linha própria, só para as issues que o PR resolve. O `/flow:merge` lê essas linhas para saber o que fechar. Para citar a palavra como exemplo, coloque-a entre crases.
- O número da branch também conta como resolvido: o merge fecha essa issue. Se o PR não a conclui (só a spec de uma feature aberta, com `Refs #N`), avise o usuário antes de abrir: o caminho é uma issue própria e uma branch com o número dela (`/flow:start`, passo 1).
- Termine com a assinatura de agente quando o PR vier de um agente.

## Achados do harness

Confira se a tarefa deixou achados do harness (skill `harness-feedback`):

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" list --md
```

Se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use o caminho absoluto deste command + `../scripts/findings.mjs`.

- Saída vazia: siga.
- Com achados e usuário presente: **antes do push**, leia o command `harness-report.md` deste plugin (`/flow:harness-report`, ao lado deste arquivo) e siga-o. Ele pergunta **uma vez** se registra no harness, busca duplicata, cria ou comenta e preenche os marcadores `harness-workaround:` (commit pelo `/flow:commit`). Depois rode o `list --md` de novo e acrescente a seção impressa ao corpo do PR, antes do `Closes`. Registro já esvaziado: cite as issues criadas ou comentadas numa linha da seção.
- Sem usuário presente (`/flow:epic` ou `/flow:ship` autônomos): só a seção no PR. Nada é criado em outro repo. O registro fica para o usuário decidir depois, e os marcadores `harness-workaround: pending:<id>` vão no PR como estão (o `<id>` é o da seção).

## Confirmação

Mostre título e descrição ao usuário e **crie o PR só depois do OK**, a menos que ele tenha autorizado o fluxo completo (`/flow:ship` ou `/flow:epic`).

## Comandos

```bash
git push -u origin "$(git branch --show-current)"
forge pr create --base <base> --title "feat(escopo): descrição" --body-file - <<'EOF'
…
EOF
```

O `forge` cuida do `gh`, do assignee e do board configurado.

Para editar a descrição depois, use `forge pr edit-body <N> --body-file -`. Ele funciona inclusive em repos com Projects clássico, onde o `gh pr edit` falha.

## Depois de abrir

Siga a skill **`pr-watch`**: ela acompanha a CI até ficar verde, corrige o que for da branch e repete.

## Regras

- Nada de `.env`, segredo ou dado pessoal na descrição.
- Descrição curta: o quê, por quê e como foi verificado.

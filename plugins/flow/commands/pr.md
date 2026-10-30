---
description: Valida (gates + review), abre o pull request com resumo, verificação e Closes #N, e passa para o pr-watch acompanhar a CI.
argument-hint: "[base; padrão: branch de integração]"
---

# Pull request

## Pré-requisitos

1. Branch de trabalho com commits em Conventional Commits (`/flow:commit`).
2. **Gates verdes no último commit.** Rode `gates`, completo, depois do último commit.
3. **Review** sem crítico em aberto (`/flow:review` ou agente `code-reviewer`).
4. **Verificação no navegador**, quando houver mudança visual ou de rota: `qa:smoke` (plugin `qa`). Para feature com contrato: `sdd:evaluate`.
5. **Branch atualizada** com a base: `git fetch origin && git merge origin/<base>`. Se entrou algo novo, rode `gates` de novo.

O `forge pr create` confere sozinho os itens 2 e 5, a branch publicada (`git push` antes), o título e o `Closes #N`. Se faltar algo, sai com 1 e lista os motivos: corrija e repita. O `--skip-checks "motivo"` grava o motivo na descrição e só vale com OK do usuário; no Claude Code, o hook pede a confirmação. A pré-checagem vale para o PR da branch atual. O PR de release (`integration → production`) também passa por ela, então rode `gates` na integração antes.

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

## Notas
Decisões e o que não deu certo, do diário da issue. (Omitir se não houver diário.)

Closes #N
```

- Só registre a verificação que foi realmente executada.
- **Notas:** com `.harness/journal/<nº da issue>.md`, resuma em até ~5 bullets as decisões tomadas e o que não deu certo; ignore passos já concluídos. O diário não passou por revisão: confira contra as Regras abaixo (sem segredo nem dado pessoal). Com template do repo, ponha as Notas na seção mais próxima ou ao fim, antes do `Closes #N`.
- `Closes #N` vai numa linha própria, só para as issues que o PR resolve. O `/flow:merge` lê essas linhas para saber o que fechar. Para citar a palavra como exemplo, coloque-a entre crases.
- Termine com a assinatura de agente quando o PR vier de um agente.

## Confirmação

Mostre título e descrição ao usuário e **crie o PR só depois do OK**, a menos que ele tenha autorizado o fluxo completo (`/flow:ship` ou `/flow:epic`).

## Comandos

```bash
git push                     # a branch já foi publicada pelo forge start; a pré-checagem exige o HEAD no remoto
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

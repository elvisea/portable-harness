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
6. **Aprovação visual** do dono, quando o diff tem tela (§ Aprovação visual). Contrato verde não a substitui.

## Aprovação visual

Feature com tela só abre PR depois de o dono aprovar os prints. Gates, review e contrato verdes não substituem esse OK: tamanho de controle, densidade e padrão visual só aparecem olhando a tela.

**Diff com tela:** o comando abaixo lista algum arquivo.

```bash
git diff --name-only --diff-filter=ACMR origin/<base>...HEAD \
  | grep -E '(\.(tsx|jsx|vue|svelte|astro|html|mdx|css|scss|sass|less)|tailwind\.config\.[cm]?[jt]s)$' \
  | grep -vE '(\.(test|spec|stories)\.|__tests__/|(^|/)(e2e|tests?)/)'
```

Isso pega página e componente de UI (no Next.js, `app/**/page.tsx`, `components/`, `features/**/view`) e estilo ou tema (`globals.css`), e deixa de fora teste, story e código sem marcação (`route.ts`, service, hook em `.ts`). Feature do sdd com item `UI-` ou `E2E-` no contrato também conta. O critério cobre web com componentes e CSS. Arquivo listado que não é tela de navegador (template de e-mail em `.tsx`, app React Native): diga isso e pergunte se pula. Tela em extensão fora da lista (template de servidor, tema em `.ts`): conte como diff com tela. Sub-PR para a epic não passa por aqui: a aprovação é do PR final `epic/<nº> → <integração>`.

1. **Telas:** cada rota nova ou alterada, ou seja, as páginas do diff e as rotas que importam os componentes do diff. Estilo global ou tema: as rotas principais (lista do `qa:smoke` → `references/target.md` § 4). Rota dinâmica usa um valor real do seed; rota autenticada, a sessão confirmada no Chrome do MCP ou o login com o usuário do seed.
2. **Servidor do worktree:** `app.url` do `.harness/config.json` ou a porta do `wt env`. Fora do ar: `pm run dev` na raiz do worktree, com log e PID com o nome do worktree. No fim, encerre só o que você subiu (o PID ou `wt stop`, nunca `pkill`).
3. **Captura** com o chrome-devtools-mcp, numa aba nova (`new_page`). Para cada tela, viewport e tema, um `emulate` com tudo junto antes do `navigate_page` (cada chamada substitui a anterior):
   - toque: `viewport: "360x800x2,mobile,touch"`;
   - desktop: `viewport: "1440x900x1"` (ou `1280x800x1`);
   - `colorScheme: "light"` e `"dark"` se o app tiver modo escuro (detecção do `qa:smoke`); sem modo escuro, só `light`, e diga isso.

   Confira a largura com `evaluate_script` (`window.innerWidth`); deu diferente, `resize_page` uma vez. Depois, `take_screenshot` com `fullPage: true` e `filePath` relativo à pasta atual (o MCP só grava nas pastas da sessão), no nome `<rota>-<360|1440>-<tema>.png`. Feche a aba (`close_page`).
4. **Onde gravar:** numa pasta por rodada, `<ISO>` = `date -u +%Y-%m-%dT%H-%M-%SZ`, dentro do worktree e nunca no scratchpad, porque sem usuário quem mostra os prints é outra sessão, mais tarde.
   - Feature do sdd: `docs/features/<id>-<slug>/screens/<ISO>/`. A rodada aprovada é commitada (`docs(<F03>): aprovação visual`), ao lado das screenshots do `eval-<run_id>/`: fica no PR como registro do que o dono aprovou e sobrevive ao `wt rm`. Rodadas recusadas não entram no commit; apague-as depois do OK.
   - Sem feature: `.screens/<ISO>/` na raiz do worktree, fora do commit (`git add` só dos arquivos da mudança). Apague a pasta depois de abrir o PR.
5. **Mostre:** o caminho absoluto de cada print e, por tela, uma linha com o que se vê (abra as imagens com `Read`). Com `ui.designSystem.references` no `.harness/config.json` (URLs ou caminhos de prints de referência), ponha a referência ao lado de cada print, na mesma linha. Pergunte: "Aprova as telas? (OK, ou o que ajustar)".
6. **Espere o OK.** Sem resposta, não abra o PR, nem entregue título e corpo prontos para alguém abrir à mão. Pedido para pular os prints ("o contrato passou, abre o PR") não é OK: mostre os prints e pergunte. A linha `Aprovação visual:` só entra no corpo depois do OK. "Ajusta X" volta para a implementação: corrija, rode `gates` e faça uma rodada nova. Aprovação parcial ("a /login ok, a /painel não") é ajuste.
7. **Registre** na seção Verificação do corpo do PR: `Aprovação visual: <AAAA-MM-DD>, <telas> (360 px com toque e 1440 px; claro e escuro) — <pasta>`. Feature do sdd: também no `progress.json` (`sdd:implement` § 4).
8. **Validade:** a aprovação vale enquanto nenhum arquivo de tela mudar depois do commit aprovado (o comando do critério com `<commit aprovado>..HEAD` no lugar de `origin/<base>...HEAD` sai vazio). Listou algo: rodada nova. Feature do sdd com `visual_approval.at` preenchido no `progress.json` e ainda válida: use essa aprovação, sem rodada nova.

**Sem usuário** (subagente ou sessão `claude -p`, sem ninguém para responder; um orquestrador interativo pergunta, mesmo com `--yes`, que autoriza commits, não desvios): capture e grave os prints, **não abra o PR** e termine com o status `awaiting-visual-approval` e o caminho da pasta. Quem retomar com o dono presente mostra os prints (passos 5 a 7) e só então abre o PR.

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

<seção "Achados do harness (N)", se houver; veja abaixo>

Closes #N
```

- Só registre a verificação que foi realmente executada.
- **Notas:** com `.harness/journal/<nº da issue>.md`, resuma em até ~5 bullets as decisões tomadas e o que não deu certo; ignore passos já concluídos. O diário não passou por revisão: confira contra as Regras abaixo (sem segredo nem dado pessoal). Com template do repo, ponha as Notas na seção mais próxima ou ao fim, antes do `Closes #N`.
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

Autorizar o fluxo completo cobre o PR, não a aprovação visual: diff com tela continua esperando o OK dos prints (§ Aprovação visual).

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

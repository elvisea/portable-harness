# Playbook: o que fazer com cada atualização

As regras e o porquê estão na [política](policy.md). Overlay do projeto (`.harness/deps-policy.md`) vence este documento.

## Como ler o título do PR

- `bump the patch-minor group with N updates` (Dependabot) ou `Update ... (minor/patch)` agrupado (Renovate) → grupo de **patch/minor**.
- `bump the actions-patch-minor group …` → grupo de **actions**.
- `bump <pacote> from X.a.b to Y.c.d` com **X ≠ Y** (Renovate: `Update dependency <pacote> to vY`) → **major**. Em `0.x`, mudança do segundo número também é major.
- `bump <pacote> from X.a.b to X.c.d` fora do grupo → patch/minor de pacote excluído do grupo (normalmente o formatador).

## Árvore de decisão

| #   | Situação                                                                 | Ação                                                                                                                                                                         |
| --- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Grupo patch/minor, **CI verde**                                          | Ler a lista de pacotes no corpo do PR. Mesclar (`forge pr merge <N> --method merge`).                                                                                        |
| 2   | CI vermelho **só por lockfile** (instalação congelada acusa dessincronia) | Consertar o lockfile no próprio PR (receita abaixo), esperar o CI e voltar ao caso 1.                                                                                        |
| 3   | Patch/minor com CI vermelho em tipos, lint, format, teste ou build       | **Não mesclar.** Descobrir o pacote culpado (corpo do PR + log). Conserto pequeno: commit no PR. Senão: fechar, issue `fix(deps): <pacote> X.Y quebra <o quê>` e `ignore` da versão. |
| 4   | Formatador sozinho, CI vermelho em format/lint                           | Esperado: a versão nova reformata. No PR, rodar o script de format (ou `lint --fix`), commitar o reformat, esperar o verde e mesclar.                                       |
| 5   | **Major** de pacote                                                      | Fechar com o comentário padrão. `ignore` de major na config do bot com o nº da issue. Criar (ou reaproveitar) a issue de migração. Ver [major-migration.md](major-migration.md). |
| 6   | **Major** de action de CI                                                | Ler o changelog e procurar quebras. **Não feche sozinho:** proponha ao usuário o PR manual `chore(ci)` (em cada repo que compartilha as actions, na mesma leva) e deixe-o decidir quando fazer. |
| 7   | Alerta de segurança alto/crítico                                         | Mesmo dia. Com PR do bot, casos 1–3. Sem PR: bump manual `fix(deps)` do pacote; se for transitivo, `overrides` (npm/bun), `pnpm.overrides` ou `resolutions` (yarn).          |
| 8   | PR com conflito ou desatualizado                                         | Dependabot: comentar `@dependabot rebase`. Renovate: marcar a caixa de rebase no PR. Se já houve commit manual, o bot não mexe mais: resolver à mão ou fechar e comentar `@dependabot recreate`.      |
| 9   | Migração de major concluída                                              | O PR da migração **remove a própria linha de `ignore`** e fecha a issue.                                                                                                     |

**Nunca:** mesclar com check `failure` ou `skipped`; usar auto-merge; mesclar major pelo PR do bot; regenerar o lockfile com versão de gerenciador diferente do `packageManager`.

## Receita: consertar o lockfile num PR do bot

A causa quase sempre é a versão do gerenciador do bot diferente da do CI. O lockfile tem que ser gerado com a do `packageManager`.

```bash
PR=<nº>
BR=<headRefName do PR>
git fetch origin "$BR"
git worktree add -B "$BR" ../conserto-$PR "origin/$BR"
cd ../conserto-$PR
PMV=$(node -p "require('./package.json').packageManager.split('+')[0]")   # ex.: pnpm@9.12.0 (sem o hash)
```

Regere **só o lockfile**, com a versão pinada:

| Gerenciador | Comando                                                                 |
| ----------- | ----------------------------------------------------------------------- |
| npm         | `npx -y "$PMV" install --package-lock-only --ignore-scripts`            |
| pnpm        | `npx -y "$PMV" install --lockfile-only --ignore-scripts`                |
| yarn (berry)| `corepack "$PMV" install --mode update-lockfile`                        |
| bun         | `bunx "$PMV" install --lockfile-only` (ou a versão de `bun` igual à pinada) |

```bash
git diff --stat            # só o lockfile deve mudar
git commit -am "chore(deps): re-sincroniza o lockfile com o gerenciador do CI"
git push
cd - && git worktree remove ../conserto-$PR
forge ci wait $PR
```

Depois do push manual o bot deixa de rebasear esse PR. Tudo bem: mescle assim que o CI ficar verde (com nova confirmação).

## Comentário padrão ao fechar um major

```text
Fechado na triagem de dependências: é um major e exige migração, não um merge.

- Migração: #<issue>
- `ignore` de major adicionado na config do bot (sai no PR da migração).
```

Fechar PR: `forge pr close <N> --comment "…"`.

## Entrada de `ignore`

**Com o agent-harness, a config do bot é gerada:** adicione o `ignore` em `.harness/config.json` → `deps.ignoreMajors` e rode `harness deps --yes`. Não edite o `dependabot.yml`/`renovate.json` à mão.

```json
{ "name": "<pacote>", "reason": "<major novo>: <por que exige migração, em 1 linha>", "issue": "#<issue>" }
```

O que o `harness deps` gera, para referência. Dependabot:

```yaml
ignore:
  # <pacote> <major novo>: <por que exige migração, em 1 linha>. #<issue>
  - dependency-name: "<pacote>"
    update-types:
      - "version-update:semver-major"
```

Renovate:

```json
{ "matchPackageNames": ["<pacote>"], "matchUpdateTypes": ["major"], "enabled": false, "description": "<motivo>. #<issue>" }
```

O `ignore` vale para o ecossistema onde foi escrito. Pacotes que migram juntos (ex.: `react` + `react-dom` + `@types/react*`) apontam para a mesma issue.

## Modo manual (sem bot)

1. Liste o que está desatualizado com o gerenciador do projeto: `npm outdated`, `pnpm outdated`, `yarn upgrade-interactive` (berry) ou `bun outdated` (`pm cmd` mostra qual é).
2. Separe patch/minor de major.
3. Patch/minor: uma branch `chore/<nº-issue>` (`/flow:start`), atualize em lote, `pm install --no-frozen` para regenerar o lockfile, `gates`, PR.
4. Major: uma issue de migração por pacote ou cadeia acoplada ([major-migration.md](major-migration.md)).
5. `pm audit --all` no fim (inclui dev; o CI só barra produção, então alerta alto em dev vira issue, não bloqueio).

## Depois da triagem

Comente o resumo na issue de acompanhamento: data, PRs mesclados, PRs fechados → issues, pendências. É o histórico que responde "por que esse pacote está parado?".

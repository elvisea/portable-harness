# Playbook: o que fazer com cada atualização

As regras e o porquê estão na [política](policy.md). Overlay do projeto (`.harness/deps-policy.md`) vence este documento.

## Como ler o título do PR

- `bump the patch-minor group with N updates` (Dependabot) ou `Update ... (minor/patch)` agrupado (Renovate) → grupo de **patch/minor**.
- `bump the actions-patch-minor group …` → grupo de **actions**.
- `bump <pacote> from X.a.b to Y.c.d` com **X ≠ Y** (Renovate: `Update dependency <pacote> to vY`) → **major**. Em `0.x`, mudança do segundo número também é major. Em `0.0.x`, mudança do terceiro também.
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
| 7   | Alerta de segurança alto/crítico                                         | Primeiro a [triagem de alerta](#triagem-de-alerta): ela decide se é mesmo dia ou cadência normal. Com PR do bot, casos 1–3. Sem PR, siga a [ordem de correção](#ordem-de-correção), do menos ao mais invasivo. Node ou imagem base: `FROM`, `.nvmrc`, `engines` e CI no mesmo PR ([policy.md](policy.md), "Runtime e imagem base"). |
| 8   | PR com conflito ou desatualizado                                         | Dependabot: comentar `@dependabot rebase`. Renovate: marcar a caixa de rebase no PR. Se já houve commit manual, o bot não mexe mais: resolver à mão ou fechar e comentar `@dependabot recreate`.      |
| 9   | Migração de major concluída                                              | O PR da migração **remove a própria linha de `ignore`** e fecha a issue.                                                                                                     |

**Nunca:** mesclar com check `failure` ou `skipped`; usar auto-merge; mesclar major pelo PR do bot; regenerar o lockfile com versão de gerenciador diferente do `packageManager`; rodar `npm audit fix --force` ou equivalente que aplica major ou downgrade sem revisão (`bun audit fix --latest`). O `--force` instala fora do range declarado: troca de major às cegas e pode escolher uma versão mais antiga que a atual, só porque ela não tem o aviso. O guard do `flow` bloqueia os dois.

## Triagem de alerta

O `audit` só compara versões com uma base de advisories. Ele não sabe se o código vulnerável é alcançável nesta aplicação. Antes de agir num alerta alto ou crítico (caso 7, ou o passo 2 do `qa:security`), responda quatro perguntas:

1. **Roda em produção?** Compare `pm audit` (só produção) com `pm audit --all`. O alerta que só aparece no segundo é de dev ou build: cadência normal, não emergência.
2. **De onde vem?** Direta ou transitiva, e por qual pai. O `pm` não tem verbo para isso; use o do gerenciador: `npm explain <pkg>` (ou `npm why`), `pnpm why <pkg>`, `yarn why <pkg>` (yarn 1 e berry) ou `bun why <pkg>`.
3. **É alcançável?** Leia o advisory: qual função, opção ou formato de entrada dispara a falha. Procure o uso no código. A entrada controlada por terceiros (request, upload, webhook, mensagem de fila) chega até ela? Uma lib de parsing que recebe o corpo do request é alcançável; a mesma lib lendo só um arquivo de config no build, não.
4. **Qual a correção?** A [ordem de correção](#ordem-de-correção) abaixo.

| Produção | Alcançável ou explorável                          | Ação                                                                                     |
| -------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| sim      | sim (RCE, bypass de auth, KEV da CISA)            | **mesmo dia**. Sem correção publicada: mitigar (desligar a feature, validar a entrada).  |
| sim      | não, ou só com condição improvável                | próxima triagem semanal, com a conclusão anotada no PR ou na issue.                      |
| não (dev/build) | (não se aplica)                            | cadência normal; se a correção for major, vira migração (caso 5).                        |

Exploração pública conhecida ou presença na [KEV da CISA](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) sobe sempre para "mesmo dia" quando o pacote roda em produção, mesmo que a análise de alcance seja incerta. Na dúvida sobre o alcance, trate como alcançável.

Registre a conclusão (produção, origem, alcance, ação) no PR da correção ou na issue de acompanhamento. É ela que explica, meses depois, por que um alerta esperou.

## Ordem de correção

Do menos ao mais invasivo. Pare no primeiro passo que resolve:

1. **`audit fix` sem force** (ou o PR do bot): só aplica o que cabe nos ranges do `package.json`. Comando por gerenciador em [docs/package-managers.md](https://github.com/elvisea/agent-harness/blob/main/docs/package-managers.md) (linha "Correção automática do audit").
2. **Bump da dependência direta** que puxa a vulnerável, num `fix(deps)`. Patch ou minor seguem o caso 1; se o bump for major, é o passo 4.
3. **`overrides` escritos à mão** (`overrides` no npm e no bun, `overrides` do pnpm, `resolutions` no yarn), para transitiva com o pai parado. Cada entrada leva o GHSA, a issue e a regra de remoção. Em YAML (`pnpm-workspace.yaml`), num comentário na linha: `# GHSA-xxxx-xxxx-xxxx (#<issue>): remova quando <pai> trouxer <pacote> >= <versão>`. Em JSON não há comentário: registre o mesmo texto na issue e na mensagem do commit.
4. **Major** → migração (caso 5).

Sem versão corrigida em nenhum passo: receita [Alerta sem correção](#alerta-sem-correção).

**`pnpm audit --fix`:** permitido, com revisão. Ele escreve os `overrides` sozinho, sem comentário, e com `minimumReleaseAge` ligado acrescenta a versão corrigida ao `minimumReleaseAgeExclude` (pula o cooldown para ela). Depois de rodar: complete o comentário de cada override gerado (GHSA, issue, regra de remoção), apague o que não for necessário e confira o `minimumReleaseAgeExclude` no diff. Override sem comentário não entra no commit. Prefira antes `pnpm audit --fix=update`, que atualiza o lockfile sem criar override.

## Alerta sem correção

O advisory não tem versão corrigida (ou só num major que exige migração) e o audit do CI fica vermelho em todo PR. Não desligue nem rebaixe o step de audit, e não crie `override` para uma versão que não corrige.

1. **Triagem** ([Triagem de alerta](#triagem-de-alerta)): produção? de onde vem? alcançável? A conclusão vai na issue.
2. **Mitigação:** alcançável em produção é "mesmo dia" mesmo sem correção: desligue a feature, valide ou restrinja a entrada que chega à função vulnerável.
3. **Exceção com issue:** só com a triagem concluída (não alcançável, ou mitigado). Abra a issue de acompanhamento (`fix(deps): <pacote> <GHSA> sem correção`) e acrescente em `.harness/config.json`:

   ```json
   { "deps": { "auditIgnore": [
     { "id": "GHSA-xxxx-xxxx-xxxx", "reason": "<por que não é explorável aqui, ou a mitigação>", "issue": "#<issue>", "until": "<AAAA-MM-DD>" }
   ] } }
   ```

   `until` curto (30 a 90 dias): é a data de revisão, não de esquecimento. Rode `harness ci --yes` para o passo Audit do CI levar a lista, `pm audit` para conferir e commite junto (`fix(deps)`). Sem issue, a exceção não entra.

   **Correção só num major** que exige migração: em vez de uma issue nova, reaproveite a issue da migração (caso 5) como a de acompanhamento. O `until` segue curto (até 90 dias) e é renovado na revisão enquanto a migração não sai. Alcançável em produção: a mitigação do passo 2 é do mesmo dia, e a migração sai da fila do backlog mensal.
4. **Vencida:** o `pm audit`, o CI e o `harness doctor` falham. Revise: saiu a correção, passo 5; não saiu, refaça a triagem, anote na issue e renove o `until`.
5. **Remover quando sair a correção:** aplique pela [ordem de correção](#ordem-de-correção), apague a entrada do `deps.auditIgnore`, `harness ci --yes` e feche a issue no mesmo PR. O `pm audit` avisa quando uma exceção não aparece mais no relatório.

O `override` de segurança (passo 3 da ordem de correção) segue a mesma exigência: GHSA e issue no comentário (`# GHSA-… (#<issue>): …`).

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

**Pacote 0.x no anel Experimentar** ([adoption.md](adoption.md)): a mesma entrada com `updateTypes`, porque a minor (e, em 0.0.x, o patch) pode quebrar a API. A atualização sobe à mão, como uma major.

```json
{ "name": "<pacote>", "reason": "0.x em Experimentar: minor pode quebrar a API; sobe à mão", "issue": "#<issue>", "updateTypes": ["major", "minor", "patch"] }
```

Em 0.y.z (y ≥ 1), `["major", "minor"]`. O Dependabot recebe uma linha `version-update:semver-<tipo>` por tipo; o Renovate, `matchUpdateTypes` com os mesmos tipos.

O `ignore` vale para o ecossistema onde foi escrito. Pacotes que migram juntos (ex.: `react` + `react-dom` + `@types/react*`) apontam para a mesma issue.

## Modo manual (sem bot)

1. Liste o que está desatualizado com o gerenciador do projeto: `npm outdated`, `pnpm outdated`, `yarn upgrade-interactive` (berry) ou `bun outdated` (`pm cmd` mostra qual é).
2. Separe patch/minor de major.
3. Patch/minor: uma branch `chore/<nº-issue>` (`/flow:start`), atualize em lote, `pm install --no-frozen` para regenerar o lockfile, `gates`, PR.
4. Major: uma issue de migração por pacote ou cadeia acoplada ([major-migration.md](major-migration.md)).
5. `pm audit --all` no fim (inclui dev; o CI só barra produção, então alerta alto em dev vira issue, não bloqueio).

## Depois da triagem

Comente o resumo na issue de acompanhamento: data, PRs mesclados, PRs fechados → issues, pendências. É o histórico que responde "por que esse pacote está parado?".

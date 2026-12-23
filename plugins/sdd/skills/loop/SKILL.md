---
name: loop
description: Orquestra implement → evaluate → fix → evaluate de uma feature até o contrato passar, com orçamento de ciclos (padrão 3), circuit breaker (mesma falha em 2 avaliações seguidas para tudo), cada etapa num subagente com contexto próprio e journal orchestration-<ISO>.md; abre o PR via /flow:pr só com status success. Com --by-phase (feature fatiada em sub-issues pelo sdd:spec), implementa e revisa uma fase por vez, cada uma numa sub-PR para a epic branch, e avalia no fim. Também roda em paralelo, um worktree por feature, as features prontas (dependências diretas done, sem esperar a onda) ou uma onda. Use quando pedirem para "entregar F03 de ponta a ponta", "rodar o loop", "tocar a onda 2" ou "rodar tudo que está pronto". NÃO use para uma etapa isolada (use sdd:implement, sdd:evaluate ou sdd:fix), sem spec pronta (use sdd:spec) nem para bug ou chore (use /flow:ship).
argument-hint: "<F03 | #42 | prontas | onda N | F04 F05> [--by-phase] [--max-cycles 3] [--no-pr] [--yes]"
disable-model-invocation: true
---

# Loop

Leva uma feature de `spec + plan + contract` até um PR com avaliação `success`, sem precisar de alguém entre os ciclos. O orquestrador (esta sessão) **não escreve código**: delega cada etapa a um subagente, lê o resultado compacto, decide o próximo passo e registra tudo no journal.

## 1. Preparar

1. **Resolver** a feature (`F03`, `#42` via `docs/features/progress.json`, ou pasta). Faltou `spec.md`, `plan.md` ou `contract.md`: pare e indique `/sdd:spec <id>`. `prontas`, `onda N` ou lista (`F04 F05`) → vá para § Em paralelo. `--by-phase`, ou entrada com `phases` no `progress.json` → vá para § Por fase (sem `phases`, peça antes o fatiamento ao `/sdd:spec`, § 6).
2. **Estado** no `progress.json`: `parked` (parada de propósito pela pessoa) → pare e informe; quem tira do `parked` é a pessoa, editando a entrada. `done` → avise que vai reavaliar; `eval-failed` → retoma pelo fix; `awaiting-visual-approval` → retoma pela aprovação visual (§ 4, passo 3), com os prints de `visual_approval.dir`, se nenhum arquivo de tela mudou desde `visual_approval.commit` (mudou: avalie antes); `in-progress` com commits de fase → o implement pula as fases já commitadas.
3. **Branch**: não pode ser a de integração nem a de produção. Sem branch da feature: rode `/flow:start <issue>` (ou `forge start <issue> --type feat --worktree`) antes.
4. **Autorização única**: "Vou implementar F03 (N fases, um commit por fase), avaliar, corrigir até 3 ciclos com um commit por ciclo e, se der `success`, abrir o PR. Sigo?". Com `--yes`, a pessoa já autorizou. Essa autorização vale para os commits do implement e do fix nesta execução.
5. **Lock**: `<pasta>/.loop.lock` com `PID run_id`. Existe e o PID está vivo (`kill -0`): pare (outra execução em andamento). PID morto: sobrescreva e anote no journal. Remova o lock no fim, em qualquer caminho.
6. **Journal**: `run_id` = `date -u +%Y-%m-%dT%H-%M-%SZ`. Crie `<pasta>/orchestration-<run_id>.md` a partir de [references/orchestration.md](references/orchestration.md) e atualize **depois de cada etapa** (se a execução cair, o journal parcial conta o que houve).

## 2. Etapas

Cada etapa roda num subagente com contexto próprio. Subagente não abre outro subagente, então:

| Etapa | Como chamar | O que volta |
| ----- | ----------- | ----------- |
| implement | Agent `general-purpose` | bloco JSON abaixo |
| evaluate | Agent `sdd:evaluator` **direto** (mesmo input do `/sdd:evaluate` § 3) | bloco `STATUS/REPORT/COUNTS/…` |
| fix | Agent `general-purpose` | bloco JSON abaixo |

**Prompt do implement** (ciclo 0):
```
Invoque a skill sdd:implement com "<pasta> --yes" (se a Skill tool não estiver disponível,
leia ${CLAUDE_PLUGIN_ROOT}/skills/implement/SKILL.md e siga). Trabalhe em <caminho absoluto do repo>.
Framework primeiro: siga o § 3 do sdd:implement (você está sem usuário).
Aprovação visual: pule o § 4, passo 5, do sdd:implement; o loop cuida dela antes do PR.
Ao terminar, devolva só:
{"status":"success|incomplete|regressions|stopped-at-phase-N|aborted","phases":"X/Y",
 "commits":["sha"],"pending":["…"],"deviations":["…"],"reason":null}
```

**Prompt do fix** (ciclo N ≥ 1):
```
Invoque a skill sdd:fix com "<pasta> --report <relatório> --cycle <N>" (fallback:
${CLAUDE_PLUGIN_ROOT}/skills/fix/SKILL.md). O commit já está autorizado.
<para cada falha que pede infraestrutura: "<ID>: use <solução oficial pelo nome>, como indica <doc ou tabela da stack>.">
Framework primeiro: siga o § 4 do sdd:fix (você está sem usuário). Ao terminar, devolva só:
{"status":"fixed|gates-failed|aborted","commit":"sha|null","items":["ID"],
 "files":["…"],"pending":["…"],"reason":null}
```

**Ao montar o prompt de correção** (fix do ciclo ou do review da fase): cite a solução oficial pelo nome (a que o achado, a doc oficial ou a tabela da skill de stack indicam, como `@nestjs/throttler` no lugar de um `RateLimitGuard` próprio) e **nunca** ofereça a implementação própria como alternativa equivalente ("ou faça um guard próprio", "o que for mais rápido"), mesmo que a pessoa peça pressa. Desviar da solução oficial é decisão da pessoa: com ela presente, pergunte antes de disparar o subagente; **sem usuário** (subagente ou sessão `claude -p`, sem ninguém para responder; um orquestrador interativo pergunta, mesmo com `--yes`, que autoriza commits, não desvios), registre como hipótese no journal e pare a fase (`review-blocked`) ou o ciclo (`aborted`).

**Feature de IA** (itens com **Roteiro** no contrato): o roteiro e o mecanismo do modelo falso são pré-requisitos do contrato, entregues pelo implement. Itens `BLOCKED — modelo falso não ativo` vão ao fix como pré-requisito que falta, e o prompt cita o mecanismo pelo nome (no NestJS, `stack:nestjs` → `references/ai-eval-fake.md`). Item `[provedor-real]` `SKIPPED` não é falha e não entra no circuit breaker.

**Depois de cada evaluate**, faça o que o `/sdd:evaluate` § 4 faz: encerre os processos que o agente deixou no `.pids` (o `.pids` do `run_id` desta avaliação), confira o relatório e atualize a entrada da feature no `progress.json` (`done` ou `eval-failed`, `last_report`, `updated_at`).

## 3. Decisão

Depois de cada avaliação, nesta ordem:

1. `STATUS: success` → **success**. Vá para § PR, que começa pela aprovação visual em feature com tela: o contrato verde não a substitui.
2. `failure` com FAIL e BLOCKED vazios (só MANUAL) → **manual-pending**. Pare: revisão humana.
3. `aborted` (contrato malformado, pasta errada) → **aborted**.
4. **Circuit breaker**: o conjunto de IDs FAIL ∪ BLOCKED (ou o gate vermelho) é **igual ao da avaliação anterior** e nada passou a PASS → **stuck**. A mesma falha duas vezes seguidas significa que mais ciclos não convergem.
5. **Orçamento**: já foram `--max-cycles` correções (padrão 3) → **exhausted**.
6. Senão → próximo ciclo: **fix**, depois **evaluate**.

Resultado do fix:
- `fixed` → avalie de novo.
- `gates-failed` → conta como ciclo, sem avaliação nova. Dois `gates-failed` seguidos → **stuck**.
- `aborted` (exigiria mudar contrato ou escopo) → **aborted**, com o motivo.

Em `stuck`, `exhausted` e `aborted`, a feature fica `eval-failed` (ou como estava) no `progress.json`, e o relatório final aponta o último eval-report e a falha que travou.

## 4. PR (só com success)

Com `--no-pr`, pare em success e informe.

1. **Artefatos**: commit dos relatórios e do journal (`docs(<F03>): avaliação e journal do loop`), seguindo `/flow:commit`.
2. **Sincronizar com a base**: `git fetch origin && git merge origin/<base>` (base conforme `/flow:pr`).
   - Já atualizada: siga.
   - Merge limpo com novidades: rode `gates` e **uma** avaliação a mais (não conta no orçamento). Falhou: volte para § 3 como um ciclo normal.
   - **Conflito**: `git merge --abort`, pare com status `pr-blocked` e liste os arquivos. Resolver conflito é decisão humana (ou `/flow:pr` depois de resolver).
3. **Aprovação visual** (feature com tela: item `UI-` ou `E2E-` no contrato, ou diff com tela pelo critério do `/flow:pr` § Aprovação visual). Contrato `success` não a substitui. O orquestrador captura os prints (`/flow:pr` § Aprovação visual, passos 1 a 4, em `<pasta>/screens/<ISO>/`; capturar não é escrever código) e:
   - **com usuário:** mostra e espera o OK (passos 5 e 6). Pedido para pular os prints não é OK, e nem o corpo do PR nem a linha `Aprovação visual:` saem antes dele. OK → commit `docs(<F03>): aprovação visual` com a rodada, `visual_approval` no `progress.json` (formato do `sdd:implement` § 4, passo 5) e uma linha `visual` na Linha do tempo do journal. "Ajusta X" → um subagente `general-purpose` faz o ajuste com o prompt do review da fase (§ Por fase, passo 3.4), com o pedido do usuário no lugar dos achados e o commit `fix(<F03>): ajuste visual — <resumo>` (em `--by-phase`, numa sub-branch da epic, como o fix); depois, uma avaliação a mais (não conta no orçamento; falhou, volte para § 3) e uma rodada nova de prints;
   - **sem usuário** (subagente ou sessão `claude -p`, sem ninguém para responder; um orquestrador interativo pergunta, mesmo com `--yes`, que autoriza commits, não desvios): grave os prints, ponha a entrada em `awaiting-visual-approval` com `visual_approval.at: null`, registre a pasta no journal e termine com o status `awaiting-visual-approval`, **sem PR**. Quem retomar com o usuário presente volta direto a este passo (§ 1, passo 2).
4. **Abrir o PR**: invoque `/flow:pr` e siga o command. Na descrição:
   - **Verificação**: `gates` OK; "Contrato: X/X itens PASS, Y/Y critérios ✓ — `<último eval-report>`"; `Aprovação visual: <data>, <telas> — <pasta>` (feature com tela); ciclos usados; dependências simuladas do relatório, se houver, inclusive `não determinado`.
   - **Para revisar**: itens `MANUAL`, desvios e hipóteses da spec.
   - `Closes #<issue>` com o `issue` do `progress.json`.
5. Depois de abrir, o `/flow:pr` passa para a skill `pr-watch`.

## 5. Relatório final

```
F03 Upload de vídeo — success | manual-pending | stuck | exhausted | aborted | pr-blocked | phase-failed | review-blocked | awaiting-visual-approval
Ciclos de correção: 1/3
  0 implement success (3/3 fases) · evaluate failure (FAIL 2, BLOCKED 1)
  1 fix fixed (d4e5f6a) · evaluate success
Último relatório: docs/features/F03-…/eval-report-<ts>.md
Journal: docs/features/F03-…/orchestration-<run_id>.md
Aprovação visual: <data e telas | aguardando: <pasta dos prints> | sem tela>
PR: #57 (ou o motivo de não abrir)
```

## Por fase (`--by-phase`)

Feature fatiada em sub-issues (uma por fase, em `phases` no `progress.json`; a ordem também fica comentada na issue da feature). Cada fase vira uma sub-PR pequena para `epic/<issue da feature>`, revisada antes da próxima, e o contrato é avaliado uma vez, no fim. A mecânica de branches e sub-PRs é a do `/flow:epic` (§ Abrir, § Cada sub-issue, § Fechar); aqui fica só o que o loop acrescenta. Vale por feature: em paralelo, cada sessão da onda decide pela própria entrada `phases`.

1. **Autorização única** (§ 1.4, mais): "Vou implementar F03 em N sub-PRs para `epic/42`, com review por fase, avaliar no fim, corrigir até 3 ciclos e abrir um PR final para a integração. Sigo?". As sub-PRs entram na epic sem pedir OK (`--base`); o PR final para a integração segue o `merge.approval` do `/flow:merge`.
2. **Epic:** não existe no remoto → `/flow:epic` § Abrir. Existe → `git fetch origin epic/<n>`.
3. **Para cada fase**, em ordem. Fase já entregue (`git log origin/epic/<n> --oneline --grep "(<F03>): fase <N>/"` acha o commit) → pule. Sub-branch da fase já existe com commits (execução anterior parada) → retome nela.
   1. Sub-branch a partir da epic, como no `/flow:epic` § Cada sub-issue, passo 1.
   2. **implement** (Agent `general-purpose`): prompt de § 2 com `"<pasta> --phase <N> --yes"`, o caminho da sub-branch e o status do JSON ampliado para `"phase-done|success|incomplete|regressions|stopped-at-phase-N|aborted"` (`stopped-at-phase-N` é o `parado na fase N` do implement). Siga só com `phase-done` (ou `success` na última fase) **e** `commits` não vazio; senão, pare com status `phase-failed` (abaixo).
   3. **review** (Agent `flow:code-reviewer` direto) no diff `origin/epic/<n>...HEAD`, com o `contract.md` e os itens da fase.
   4. Achado **bloqueante ou aviso**: um subagente `general-purpose` corrige só esses achados, roda `gates` e grava `fix(<F03>): review da fase N` (regras do `/flow:commit`). Depois, um segundo review; ainda com bloqueante → pare com status `review-blocked`. Prompt do subagente (regras de "Ao montar o prompt de correção", § 2):
      ```
      Corrija só estes achados do review da fase <N> de <pasta>, em <caminho absoluto da sub-branch>:
      <arquivo:linha — achado — correção: a solução oficial pelo nome e a fonte>
      Use a solução citada. Framework primeiro: siga o § 4 do sdd:fix (você está sem usuário).
      Rode gates e grave fix(<F03>): review da fase <N>
      (regras do /flow:commit, já autorizado). Ao terminar, devolva só o JSON do prompt do fix.
      ```
      O subagente devolveu `aborted` (desvio sem ADR, ou outro motivo): pare com status `review-blocked` e registre o motivo no journal, na linha da fase.
   5. Encerre o dev da fase enquanto o worktree existe, antes do merge (que pode remover o worktree): `wt stop <sub>` no checkout principal. Um subagente que esqueceu o dev de pé deixa um processo órfão segurando memória e porta.
   6. Sub-PR e merge na epic: `/flow:epic` § Cada sub-issue, passos 4 a 6 (`Closes #<sub>`, `forge pr merge <N> --base epic/<n>`, que não pede OK, e sem `pr-watch`). No corpo, os achados tratados.
   7. Journal: a linha da fase na tabela "Fases".
4. **Avaliar** na epic atualizada: § 2 e § 3 como sempre. O `fix` trabalha numa sub-branch da epic (`fix/<issue da feature>-c<N>`) e entra por sub-PR, como uma fase; commit direto na epic só se o projeto não protege a epic.
5. **Fechar** com `success`: § 4 com a base de integração e o `/flow:epic` § Fechar. A aprovação visual (§ 4, passo 3) vale neste PR final, com todas as telas, e não nas sub-PRs de fase, nem na fase que entrega tela: a sub-PR entra na epic sem OK do usuário, o contrato só é avaliado no fim e o fix ainda pode mudar a tela, então aprovar antes faria o usuário olhar duas vezes. O PR `epic/<n> → <integração>` acumula os `Closes` das sub-issues e da feature, roda a CI e segue para o `pr-watch`. Na descrição, liste as sub-PRs com os achados de cada uma: o PR final continua grande, mas já foi revisado em partes.

**Parada numa fase** (`phase-failed` ou `review-blocked`): as fases anteriores já estão na epic; a sub-branch fica aberta, sem sub-PR. O relatório final (§ 5) mostra a fase, o motivo (status do implement, gate vermelho ou achados) e a sub-branch. Depois do ajuste humano, rodar `/sdd:loop F03 --by-phase` de novo retoma pelo passo 3.

**Journal e artefatos:** o journal vive na pasta da feature e é commitado junto com cada sub-PR (na sub-branch da fase), para a epic ter o histórico; o commit de § 4.1 fica para os relatórios da avaliação.

## Em paralelo

Para `prontas`, `onda N` ou uma lista (`F04 F05`). A onda só ordena o PRD; o que libera uma feature são as **dependências diretas** `done`. Uma feature `parked` (parada de propósito) ou `in-progress` segura só quem depende dela.

1. **Resolver** com o script (só lê o `progress.json`; se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use o caminho absoluto desta skill + `../../scripts/ready.mjs`):
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/ready.mjs" --stage loop            # prontas
   node "${CLAUDE_PLUGIN_ROOT}/scripts/ready.mjs" --stage loop --wave 9   # onda 9
   node "${CLAUDE_PLUGIN_ROOT}/scripts/ready.mjs" --check F21 F22          # lista
   ```
   `prontas` e `onda N` rodam as linhas `✓` (status `spec`, dependências `done`); as linhas `…` mostram quem espera e por quê. Na lista, cada ID precisa aparecer como `✓` no `--stage loop` (o `--check` não olha status); o `--check` só recusa quando uma depende de outra da mesma lista (a dependente roda depois, na próxima leva).
2. **Checar**: cada feature com os três arquivos e com `issue` no `progress.json` (falta issue: ofereça criar, como no `/sdd:prd`). Fundação ainda não implementada roda **sozinha e antes**, no fluxo normal.
3. **Confirmar** uma vez: lista de features, um worktree por feature, commits e PRs automáticos, e quantas sessões ao mesmo tempo (passo 7).
4. **Worktrees**, a partir do checkout principal, um por feature:
   ```bash
   forge start <issue> --type feat --worktree   # ../<repo>-<issue> (wt new), ligado à issue e publicado
   ```
   Cada worktree tem a própria porta e, com `db.perWorktree`, o próprio banco: as avaliações não colidem. A spec sem commit da feature (pasta e entrada no `progress.json`) vai junto, e o campo `spec` do JSON do `wt new` diz o que foi copiado. Antes de disparar a sessão, confira no worktree os três arquivos em `docs/features/<id>-*/` e o status da feature no `progress.json` (`spec` vem `null` quando a spec já estava commitada na base). Falta algum, ou `spec.conflicts` não está vazio (o `aviso:` do stderr): pare essa feature e resolva antes. O checkout principal continua com as specs; apague-as só depois que os worktrees estiverem conferidos.
5. **Um agente por worktree.** Como um subagente não abre os subagentes de que o loop precisa, cada worktree roda **a sua própria sessão do Claude Code** executando `/sdd:loop <id>`:
   - **Interativo (padrão)**: a pessoa abre um terminal por worktree:
     ```bash
     cd ../<repo>-<issue> && claude "/sdd:loop F04 --yes"
     ```
   - **Sem interação**, disparado daqui: um processo por worktree via Bash com `run_in_background`, no modo de permissão que a pessoa aprovar (pergunte; não escolha sozinho):
     ```bash
     cd /abs/<repo>-<issue> && claude -p "/sdd:loop F04 --yes" --permission-mode <modo aprovado> \
       --allowedTools "mcp__chrome-devtools" > /abs/<repo>-<issue>.loop.log 2>&1
     ```
     O `--allowedTools "mcp__chrome-devtools"` libera o navegador do `sdd:evaluator` só nesta sessão: o guard não avalia ferramentas MCP e, sem ninguém para aprovar, os itens `UI-` e `E2E-` ficariam `BLOCKED`. O servidor só controla o navegador local. Projeto sem itens de tela pode omitir.
   - **O que esperar das permissões:**
     - cada disparo do `claude` passa pelo guard e pede **um OK por worktree**. Isso é esperado: é a hora de a pessoa conferir a lista;
     - dentro do `-p` ninguém responde. Trate todo `ask` (do guard ou do Claude Code) como **negado**: a etapa falha e o loop segue ou para pelas regras de § 3. O que fica inteiro no workspace o guard já aprova, então o trabalho local anda em qualquer modo. O modo decide o resto: `default` nega o que pediria prompt; `acceptEdits` aceita edições e nega o resto; `auto` deixa o classificador do auto mode decidir (o padrão a oferecer); `dontAsk` só deixa o que está em `permissions.allow` ou que o guard aprovou. Não use `bypassPermissions` nem `--dangerously-skip-permissions` fora de sandbox.
   - Não precisa de tmux. Se nenhuma das opções servir, rode as features **em sequência** nesta sessão, uma por worktree (`cd` absoluto em todo comando).
6. **Acompanhar**: leia o `orchestration-*.md` mais recente de cada worktree, o fim do `<repo>-<issue>.loop.log` (sessão sem interação) e o `progress.json` de cada branch. Resuma por feature: status, ciclos, PR. Negação por permissão aparece no log e como `BLOCKED` no eval-report: conte à pessoa em vez de tentar outro caminho.
7. **Memória:** cada worktree com compose e dev no ar custa alguns GB. Antes de abrir mais um, confira a memória livre (`free -g`; o `wt new` avisa quando está baixa) e limite a leva: estime o custo de uma sessão (compose, dev e avaliação; ~4 GB é um ponto de partida, a pessoa ajusta), dispare no máximo `memória disponível ÷ custo` e deixe o resto na fila. Com pouca memória, rode menos features ao mesmo tempo e derrube o compose e o dev de quem está só esperando (`wt stop <nº>`, `docker compose stop`). Quando falta memória, o earlyoom ou o OOM killer matam o `next-server` (saída 143 ou 137), e isso parece outro worktree derrubando o dev.
8. **Integrar**: cada feature vira o seu PR. O `progress.json` não conflita entre branches porque cada uma só altera a entrada da sua feature. Depois dos merges, `wt rm <issue>` (via `/flow:merge`).
9. **Próxima leva:** quando um PR é mesclado, atualize o checkout principal (`git pull`) e rode o passo 1 de novo. Quem dependia da feature mesclada aparece como `✓` (rode `/sdd:spec` antes, se ainda estiver `todo`: `ready.mjs --stage spec`). Dispare as novas nas vagas que a memória permite, sem esperar o resto da leva.

## Regras

- O orquestrador não edita código, contrato, spec, plano nem relatórios. Só journal, lock, `progress.json` e os prints da aprovação visual.
- Prompt de correção cita a solução oficial pelo nome e nunca oferece a implementação própria como equivalente (§ 2).
- PR só com avaliação `success`. Nunca abra PR com FAIL ou BLOCKED "para revisar depois".
- Feature com tela: PR só depois do OK do usuário aos prints (§ 4, passo 3). Sem usuário, `awaiting-visual-approval` e nenhum PR.
- Não aumente o orçamento sozinho nem ignore o circuit breaker; pergunte.
- Nada de `push --force`, `--no-verify` ou merge na base sem PR.

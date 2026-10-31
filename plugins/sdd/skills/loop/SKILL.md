---
name: loop
description: Orquestra implement → evaluate → fix → evaluate de uma feature até o contrato passar, com orçamento de ciclos (padrão 3), circuit breaker (mesma falha em 2 avaliações seguidas para tudo), cada etapa num subagente com contexto próprio e journal orchestration-<ISO>.md; abre o PR via /flow:pr só com status success. Com --by-phase (feature fatiada em sub-issues pelo sdd:spec), implementa e revisa uma fase por vez, cada uma numa sub-PR para a epic branch, e avalia no fim. Também roda uma onda inteira em paralelo, um worktree por feature. Use quando pedirem para "entregar F03 de ponta a ponta", "rodar o loop" ou "tocar a onda 2". NÃO use para uma etapa isolada (use sdd:implement, sdd:evaluate ou sdd:fix), sem spec pronta (use sdd:spec) nem para bug ou chore (use /flow:ship).
argument-hint: "<F03 | #42 | onda N> [--by-phase] [--max-cycles 3] [--no-pr] [--yes]"
disable-model-invocation: true
---

# Loop

Leva uma feature de `spec + plan + contract` até um PR com avaliação `success`, sem precisar de alguém entre os ciclos. O orquestrador (esta sessão) **não escreve código**: delega cada etapa a um subagente, lê o resultado compacto, decide o próximo passo e registra tudo no journal.

## 1. Preparar

1. **Resolver** a feature (`F03`, `#42` via `docs/features/progress.json`, ou pasta). Faltou `spec.md`, `plan.md` ou `contract.md`: pare e indique `/sdd:spec <id>`. `onda N` → vá para § Onda em paralelo. `--by-phase`, ou entrada com `phases` no `progress.json` → vá para § Por fase (sem `phases`, peça antes o fatiamento ao `/sdd:spec`, § 6).
2. **Estado** no `progress.json`: `done` → avise que vai reavaliar; `eval-failed` → retoma pelo fix; `in-progress` com commits de fase → o implement pula as fases já commitadas.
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
Ao terminar, devolva só:
{"status":"success|incomplete|regressions|stopped-at-phase-N|aborted","phases":"X/Y",
 "commits":["sha"],"pending":["…"],"deviations":["…"],"reason":null}
```

**Prompt do fix** (ciclo N ≥ 1):
```
Invoque a skill sdd:fix com "<pasta> --report <relatório> --cycle <N>" (fallback:
${CLAUDE_PLUGIN_ROOT}/skills/fix/SKILL.md). O commit já está autorizado. Ao terminar, devolva só:
{"status":"fixed|gates-failed|aborted","commit":"sha|null","items":["ID"],
 "files":["…"],"pending":["…"],"reason":null}
```

**Depois de cada evaluate**, faça o que o `/sdd:evaluate` § 4 faz: encerre os processos que o agente deixou no `.pids` (o `.pids` do `run_id` desta avaliação), confira o relatório e atualize a entrada da feature no `progress.json` (`done` ou `eval-failed`, `last_report`, `updated_at`).

## 3. Decisão

Depois de cada avaliação, nesta ordem:

1. `STATUS: success` → **success**. Vá para § PR.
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
3. **Abrir o PR**: invoque `/flow:pr` e siga o command. Na descrição:
   - **Verificação**: `gates` OK; "Contrato: X/X itens PASS, Y/Y critérios ✓ — `<último eval-report>`"; ciclos usados; dependências simuladas do relatório, se houver.
   - **Para revisar**: itens `MANUAL`, desvios e hipóteses da spec.
   - `Closes #<issue>` com o `issue` do `progress.json`.
4. Depois de abrir, o `/flow:pr` passa para a skill `pr-watch`.

## 5. Relatório final

```
F03 Upload de vídeo — success | manual-pending | stuck | exhausted | aborted | pr-blocked | phase-failed | review-blocked
Ciclos de correção: 1/3
  0 implement success (3/3 fases) · evaluate failure (FAIL 2, BLOCKED 1)
  1 fix fixed (d4e5f6a) · evaluate success
Último relatório: docs/features/F03-…/eval-report-<ts>.md
Journal: docs/features/F03-…/orchestration-<run_id>.md
PR: #57 (ou o motivo de não abrir)
```

## Por fase (`--by-phase`)

Feature fatiada em sub-issues (uma por fase, em `phases` no `progress.json`; a ordem também fica comentada na issue da feature). Cada fase vira uma sub-PR pequena para `epic/<issue da feature>`, revisada antes da próxima, e o contrato é avaliado uma vez, no fim. A mecânica de branches e sub-PRs é a do `/flow:epic` (§ Abrir, § Cada sub-issue, § Fechar); aqui fica só o que o loop acrescenta. Vale por feature: com `onda N`, cada sessão da onda decide pela própria entrada `phases`.

1. **Autorização única** (§ 1.4, mais): "Vou implementar F03 em N sub-PRs para `epic/42`, com review por fase, avaliar no fim, corrigir até 3 ciclos e abrir um PR final para a integração. Sigo?". As sub-PRs entram na epic sem pedir OK (`--base`); o PR final para a integração segue o `merge.approval` do `/flow:merge`.
2. **Epic:** não existe no remoto → `/flow:epic` § Abrir. Existe → `git fetch origin epic/<n>`.
3. **Para cada fase**, em ordem. Fase já entregue (`git log origin/epic/<n> --oneline --grep "(<F03>): fase <N>/"` acha o commit) → pule. Sub-branch da fase já existe com commits (execução anterior parada) → retome nela.
   1. Sub-branch a partir da epic, como no `/flow:epic` § Cada sub-issue, passo 1.
   2. **implement** (Agent `general-purpose`): prompt de § 2 com `"<pasta> --phase <N> --yes"`, o caminho da sub-branch e o status do JSON ampliado para `"phase-done|success|incomplete|regressions|stopped-at-phase-N|aborted"` (`stopped-at-phase-N` é o `parado na fase N` do implement). Siga só com `phase-done` (ou `success` na última fase) **e** `commits` não vazio; senão, pare com status `phase-failed` (abaixo).
   3. **review** (Agent `flow:code-reviewer` direto) no diff `origin/epic/<n>...HEAD`, com o `contract.md` e os itens da fase.
   4. Achado **bloqueante ou aviso**: um subagente `general-purpose` corrige só esses achados, roda `gates` e grava `fix(<F03>): review da fase N` (regras do `/flow:commit`). Depois, um segundo review; ainda com bloqueante → pare com status `review-blocked`.
   5. Encerre o dev da fase enquanto o worktree existe, antes do merge (que pode remover o worktree): `wt stop <sub>` no checkout principal. Um subagente que esqueceu o dev de pé deixa um processo órfão segurando memória e porta.
   6. Sub-PR e merge na epic: `/flow:epic` § Cada sub-issue, passos 4 a 6 (`Closes #<sub>`, `forge pr merge <N> --base epic/<n>`, que não pede OK, e sem `pr-watch`). No corpo, os achados tratados.
   7. Journal: a linha da fase na tabela "Fases".
4. **Avaliar** na epic atualizada: § 2 e § 3 como sempre. O `fix` trabalha numa sub-branch da epic (`fix/<issue da feature>-c<N>`) e entra por sub-PR, como uma fase; commit direto na epic só se o projeto não protege a epic.
5. **Fechar** com `success`: § 4 com a base de integração e o `/flow:epic` § Fechar. O PR `epic/<n> → <integração>` acumula os `Closes` das sub-issues e da feature, roda a CI e segue para o `pr-watch`. Na descrição, liste as sub-PRs com os achados de cada uma: o PR final continua grande, mas já foi revisado em partes.

**Parada numa fase** (`phase-failed` ou `review-blocked`): as fases anteriores já estão na epic; a sub-branch fica aberta, sem sub-PR. O relatório final (§ 5) mostra a fase, o motivo (status do implement, gate vermelho ou achados) e a sub-branch. Depois do ajuste humano, rodar `/sdd:loop F03 --by-phase` de novo retoma pelo passo 3.

**Journal e artefatos:** o journal vive na pasta da feature e é commitado junto com cada sub-PR (na sub-branch da fase), para a epic ter o histórico; o commit de § 4.1 fica para os relatórios da avaliação.

## Onda em paralelo

Para `onda N` (features da mesma onda não dependem umas das outras):

1. **Checar**: todas as features da onda com os três arquivos e com `issue` no `progress.json` (falta issue: ofereça criar, como no `/sdd:prd`). Todas as ondas anteriores `done`. Fundação ainda não implementada roda **sozinha e antes**, no fluxo normal.
2. **Confirmar** uma vez: lista de features, um worktree por feature, commits e PRs automáticos.
3. **Worktrees**, a partir do checkout principal, um por feature:
   ```bash
   forge start <issue> --type feat --worktree   # ../<repo>-<issue> (wt new), ligado à issue e publicado
   ```
   Cada worktree tem a própria porta e, com `db.perWorktree`, o próprio banco: as avaliações não colidem.
4. **Um agente por worktree.** Como um subagente não abre os subagentes de que o loop precisa, cada worktree roda **a sua própria sessão do Claude Code** executando `/sdd:loop <id>`:
   - **Interativo (padrão)**: a pessoa abre um terminal por worktree:
     ```bash
     cd ../<repo>-<issue> && claude "/sdd:loop F04 --yes"
     ```
   - **Sem interação**, disparado daqui: um processo por worktree via Bash com `run_in_background`, no modo de permissão que a pessoa aprovar (pergunte; não escolha sozinho):
     ```bash
     cd /abs/<repo>-<issue> && claude -p "/sdd:loop F04 --yes" --permission-mode <modo aprovado> > /abs/<repo>-<issue>.loop.log 2>&1
     ```
   - Não precisa de tmux. Se nenhuma das opções servir, rode as features **em sequência** nesta sessão, uma por worktree (`cd` absoluto em todo comando).
5. **Acompanhar**: leia o `orchestration-*.md` mais recente de cada worktree e o `progress.json` de cada branch. Resuma por feature: status, ciclos, PR.
6. **Memória:** cada worktree com compose e dev no ar custa alguns GB. Antes de abrir mais um, confira a memória livre (o `wt new` avisa quando está baixa). Com pouca memória, rode menos features ao mesmo tempo e derrube o compose e o dev de quem está só esperando (`wt stop <nº>`, `docker compose stop`). Quando falta memória, o earlyoom ou o OOM killer matam o `next-server` (saída 143 ou 137), e isso parece outro worktree derrubando o dev.
7. **Integrar**: cada feature vira o seu PR. O `progress.json` não conflita entre branches porque cada uma só altera a entrada da sua feature. Depois dos merges, `wt rm <issue>` (via `/flow:merge`).

## Regras

- O orquestrador não edita código, contrato, spec, plano nem relatórios. Só journal, lock e `progress.json`.
- PR só com avaliação `success`. Nunca abra PR com FAIL ou BLOCKED "para revisar depois".
- Não aumente o orçamento sozinho nem ignore o circuit breaker; pergunte.
- Nada de `push --force`, `--no-verify` ou merge na base sem PR.

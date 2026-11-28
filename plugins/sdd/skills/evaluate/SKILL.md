---
name: evaluate
description: Verifica uma feature contra o seu contract.md com o agente evaluator independente - usa ou sobe o ambiente (wt env, app.url), roda os gates, exercita cada item via HTTP, navegador, banco e filesystem e grava docs/features/<id>-<slug>/eval-report-<ISO>.md com PASS/FAIL por ID e evidência; atualiza progress.json (done ou eval-failed). Use depois do sdd:implement ou do sdd:fix, ou quando pedirem para "avaliar", "validar o contrato" ou "ver se F03 está pronta". NÃO use para revisar código (use /flow:review), para smoke genérico de tela sem contrato (use qa:smoke) nem para corrigir falhas (use sdd:fix).
argument-hint: "<F03 | #42 | docs/features/F03-…> [only API-UPLOAD-03,UI | only failed]"
---

# Evaluate

Dá o veredito de uma feature. Quem avalia é o agente **`evaluator`** do plugin, em contexto próprio e sem permissão de editar código: quem implementou não é quem aprova.

## 1. Resolver

1. Pasta da feature a partir de `F03`, `#42` (campo `issue` em `docs/features/progress.json`) ou caminho. Sem `contract.md`: pare e indique `/sdd:spec <id>`. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/contract-check.mjs" <pasta>` (se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use o caminho absoluto desta skill + `../../scripts/contract-check.mjs`; o script não roda: pare e informe, não siga sem validar). Erro em `contract.md` (ou exit 2) é contrato malformado ou ausente: não chame o avaliador, informe os erros e indique `/sdd:spec <id> --regen`. Erro só em `plan.md` ou `spec.md` não impede a avaliação (o veredito é só do contrato): registre e siga.
2. `run_id` = agora em UTC, seguro para nome de arquivo: `date -u +%Y-%m-%dT%H-%M-%SZ`.
3. Relatório: `<pasta>/eval-report-<run_id>.md`.
4. Ciclo: `cycles` da feature no `progress.json` (0 se não houver).
5. Filtro de `$ARGUMENTS`:
   - `only <IDs ou superfícies>` → repassa.
   - `only failed` → acha o relatório mais recente (`ls -t <pasta>/eval-report-*.md | head -1`) e repassa os IDs FAIL/BLOCKED dele. Último foi `success`: nada a reavaliar, avise e pare.

## 2. Resolver o ambiente

Resolva o que der antes de chamar o agente, para ele não adivinhar:

```bash
wt env 2>/dev/null                       # dentro de worktree: portas, env file, banco, compose
cat .harness/config.json 2>/dev/null     # app.url, worktree.ports, db.perWorktree
```

Monte `env` com: URL da API, URL do web (`app.url`, ou `http://localhost:<porta do worktree>`), env file e nome do banco (sem credenciais). Não deu para resolver: passe `descobrir`.

**Feature de IA** (itens com a linha **Roteiro** no contrato): acrescente ao `env` o caminho do roteiro e as chaves de **Configuração** que ligam o modelo falso (`AI_EVAL_ENV=1`, `AI_FAKE_SCRIPT=<roteiro>`). O agente sobe a própria instância com elas e confere que o modelo falso está ativo. O agente usa a URL dessa instância, mesmo que o `env` aponte para outro dev. A chave do provedor real, quando um item `[provedor-real]` a pede, precisa estar exportada no ambiente desta sessão (a do `.env` que só a app carrega não conta): não leia `.env*` para achá-la. Sem ela, o item fica `SKIPPED`. O veredito desse item não muda o status, vem na linha `INFO:` do agente e não entra no `only failed`.

## 3. Chamar o agente

Use a ferramenta Agent com `subagent_type: "sdd:evaluator"` e este prompt:

```
feature_dir: <pasta>
report: <pasta>/eval-report-<run_id>.md
template: ${CLAUDE_PLUGIN_ROOT}/skills/evaluate/references/eval-report.md
contract_check: ${CLAUDE_PLUGIN_ROOT}/scripts/contract-check.mjs
run_id: <run_id>
cycle: <ciclo>
env: <env resolvido | descobrir>
filter: <all | only … >
Avalie a feature contra o contract.md seguindo o seu procedimento e devolva só o bloco do Output contract.
```

Se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido no texto, use o caminho absoluto desta skill + `references/eval-report.md` e `../../scripts/contract-check.mjs`.

## 4. Conferir e registrar

1. **Processos que o agente deixou:** se `${TMPDIR:-/tmp}/sdd-eval-<run_id>.pids` existe, encerre os PIDs dele que ainda estão vivos e são mesmo o que o agente subiu (`ps -o pid,cmd -p <pid>`: comando de dev ou servidor; PID reaproveitado por outro processo fica), com os filhos (`ps -o pid= --ppid <pid>`), e apague o arquivo. Só esses: `wt stop` derrubaria também o dev que o usuário já tinha no ar. Diga no resumo que a limpeza foi feita por fora.
2. Confira que o arquivo do relatório existe e tem a linha `**Status:**`. O agente devolveu `aborted` ou não gravou: informe o motivo e não mexa no `progress.json`.
3. Atualize **só a entrada desta feature** no `progress.json`:

   | Status | `status` | Outros campos |
   | ------ | -------- | ------------- |
   | `success` | `done` (com `visual_approval.at: null`, feature com tela ainda sem o OK: `awaiting-visual-approval`) | `last_report`, `updated_at` |
   | `failure` | `eval-failed` | `last_report`, `updated_at` |

   `cycles` não muda aqui (quem conta ciclo é o `/sdd:fix`).
4. Não faça commit do relatório por conta própria. Ele entra no próximo commit da feature (`/sdd:fix`, ou um `docs(<F03>): relatório de avaliação` proposto via `/flow:commit`).

## 5. Resumo

```
F03 Upload de vídeo — failure (ciclo 1)
Itens: 9 PASS · 2 FAIL · 1 BLOCKED · 0 MANUAL · Critérios: 5 ✓ · 1 ✗ · 1 ⊘
Simuladas: modelo de IA (modelo falso, roteiro test/fixtures/ai/F03-….json)
FAIL
- API-UPLOAD-02 — esperado 413, observado 500
- UI-UPLOAD-03 — "Vídeo enviado" não aparece
BLOCKED
- E2E-UPLOAD-01 — sem navegador
Relatório: docs/features/F03-upload-de-video/eval-report-2026-05-02T14-30-00Z.md
Próximo passo: /sdd:fix F03
```

- `success`: próximo passo `/flow:pr` (o relatório entra na seção Verificação). Itens `MANUAL` vão para "Para revisar" do PR.
- Só itens `UI-`/`E2E-` bloqueados "sem navegador": peça para habilitar o chrome-devtools-mcp (plugin `qa`) e rode `/sdd:evaluate <id> only UI,E2E`. Um `qa:smoke` ajuda a olhar a tela, mas não substitui o veredito do contrato.

## Regras

- O veredito é do agente. Não reescreva o relatório, não converta FAIL em PASS e não "conserte rapidinho" antes de registrar.
- Não corrija nada aqui: correção é `/sdd:fix`.
- Uma avaliação por vez na mesma feature (o agente sobe processos e usa o mesmo banco).

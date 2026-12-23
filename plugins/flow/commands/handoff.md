---
description: Resume a sessão para outra continuar (outra máquina, outro agente, depois de limpar o contexto) e publica o resumo como comentário na issue da branch, que o /flow:start lê ao retomar.
argument-hint: "[foco da próxima sessão]"
disable-model-invocation: true
---

# Handoff

Passa o trabalho em andamento para a próxima sessão sem depender da memória desta conversa. O resumo vai para a **issue da branch**: fica visível em qualquer máquina, para qualquer agente e para quem revisa, e o `/flow:start` o encontra ao retomar a issue.

Use antes de encerrar uma sessão com trabalho pela metade, de trocar de máquina ou de agente, ou de limpar o contexto. Com `$ARGUMENTS`, o resumo se concentra no que a próxima sessão vai fazer.

## 1. Onde publicar

1. Issue: o número da branch atual (`git branch --show-current`; padrão `{type}/{issue}`, ex.: `feat/42`; sub-branch de épico também traz o número).
2. **Sem issue** (branch sem número, checkout de integração): grave o resumo em `${TMPDIR:-/tmp}/handoff-<repo>-<branch>.md` e diga o caminho. Avise que ele não sai desta máquina e sugira abrir a issue (`/flow:start`).

## 2. Levantar o estado

Leia antes de escrever, para o resumo trazer fatos e não lembrança:

- `git status --short`, `git log --oneline origin/<base>..HEAD` (base em `.harness/config.json`: `branches.integration` ou, com `null`, `branches.production`; em sub-branch de épico, a epic branch) e se há commits sem push.
- PR da branch (`forge pr view`) e o estado da CI (`forge ci status`), se houver.
- Com feature do `sdd`: a entrada dela em `docs/features/progress.json`, o último `eval-report-*.md` e o último `orchestration-*.md` da pasta.
- Em worktree: `wt env` (porta e banco) e se o dev ou o compose ficaram no ar (`wt ls`).
- `.harness/.findings.jsonl` pendente (`node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" list`; sem `${CLAUDE_PLUGIN_ROOT}` expandido, o caminho absoluto deste command + `../scripts/findings.mjs`): o registro é local e não viaja; cite os achados no resumo.

## 3. Escrever

Em pt-BR, curto, nesta forma. Omita a seção vazia.

```markdown
<!-- harness-handoff -->
## Handoff — <data UTC> · `<branch>` @ `<sha curto>`

**Objetivo:** <o que a issue pede, em 1 linha; foco da próxima sessão, se veio em $ARGUMENTS>

**Estado:** <feito · em andamento · não começado, em 2 a 5 linhas. Commits sem push e mudanças não commitadas, com os arquivos.>

**Próximos passos, em ordem:**
1. <ação concreta com arquivo, comando ou command (`/flow:pr`, `/sdd:fix F03`)>

**Decisões e descartes:** <escolha feita e por quê; hipótese testada e descartada, com a evidência. Só o que não está num artefato.>

**Bloqueios e perguntas abertas:** <o que depende do usuário ou de terceiros>

**Para retomar:** <`/flow:start 42`, `wt new feat/42` ou `git switch feat/42` (com o tipo da branch); comando que reproduz o problema; gate que está vermelho; dev a subir>

**Referências:** <spec, plan, contract, ADR, eval-report, journal, PR, commits: por caminho, número ou SHA>

**Skills e commands sugeridos:** <ex.: `flow:debug` para o teste X, `/sdd:loop F03` para continuar>
```

- **Não copie artefato.** O que já está em spec, plan, contract, ADR, journal, eval-report, commit, diff ou PR entra só como referência. O handoff guarda o que **não** está escrito em lugar nenhum: o raciocínio, o descarte, o próximo passo.
- **Nada de segredo** (`.env`, token, URL interna, dado pessoal): o comentário pode ser público. Valor de configuração entra pelo nome da variável.
- A primeira linha é **sempre** o marcador `<!-- harness-handoff -->`: é por ele que o `/flow:start` acha o resumo.

## 4. Publicar

Mostre o texto e publique (no modo sandbox do guard, o comando pode pedir confirmação, porque fala com o GitHub):

```bash
forge issue comment <issue> --body-file - <<'EOF'
<!-- harness-handoff -->
…
EOF
```

Mudanças não commitadas **não viajam** com o comentário. Se houver, pergunte se faz um commit de trabalho em andamento (`/flow:commit`) e o push antes, para a próxima sessão, em outra máquina, ter o código. Sem OK, diga no próprio handoff que a mudança ficou só nesta pasta.

## Regras

- ❌ Copiar o conteúdo de spec, contrato, ADR ou diff para o comentário.
- ❌ Editar ou apagar handoffs antigos: o mais recente vale, os anteriores são histórico.
- ✅ Um handoff por troca de sessão, não por etapa: progresso de feature já fica no `progress.json` e no journal do `sdd:loop`.

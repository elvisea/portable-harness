---
name: harness-feedback
description: Registra um problema cuja causa está no próprio harness (CLI forge/pm/gates/wt com bug, guard negando algo legítimo, skill ou command com instrução errada ou que contradiz um ADR do projeto, correção do usuário causada por instrução do harness), contorna sem burlar gates e segue a tarefa do projeto. Use quando, no meio de uma tarefa, perceber que "o forge/gates/wt está errado", "o guard bloqueou sem motivo", "a skill mandou fazer X e o projeto proíbe", ou quando o usuário corrigir um passo citando a skill, o command ou o guard do harness como origem. NÃO use para bug do código do projeto (use flow:debug), para CI vermelha do PR (use flow:pr-watch) nem para registrar o achado no harness agora (use /flow:harness-report).
argument-hint: "[o que aconteceu]"
---

# Achado do harness

O harness (plugins e CLIs) é compartilhado por vários projetos. Um problema dele que você contorna e esquece volta no próximo projeto. Esta skill transforma o contorno num registro, **sem interromper a tarefa**.

## 1. Confirmar que a causa é do harness

É do harness quando o comportamento errado vem de um script, hook, skill, command ou agent dos plugins, e não do código, da config ou do ambiente do projeto. Exemplos:

- `forge`, `pm`, `gates` ou `wt` com saída errada, erro sem sentido ou exit code trocado.
- Guard (`agent-harness: …`) negando ou perguntando algo legítimo e dentro das regras.
- Skill ou command que manda algo que o `AGENTS.md`, um ADR ou a config do projeto proíbem.
- O usuário corrige um passo que você deu seguindo uma instrução do harness, e a correção aponta essa instrução (não um engano seu).

Na dúvida, investigue antes (`flow:debug`). Teste falhando, lint ou tipo do projeto **não** é achado do harness.

## 2. Contornar sem burlar

- O contorno não pula, desliga nem substitui gate, regra de lint ou teste. Se o único "contorno" é esse, não é contorno: vá ao passo 5.
- **Nunca edite o plugin instalado** (cache em `~/.claude/plugins/` ou a cópia do sync em `.harness/plugins/`) nem copie a skill para o projeto para alterá-la: o projeto diverge dos outros e a correção se perde no próximo update.
- Prefira contorno sem rastro no código (outro comando equivalente, um passo manual). Quando o contorno precisa ficar no projeto (config sobrescrita, flag extra, regra local), ele leva o marcador do passo 3.

## 3. Registrar

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs" add \
  --what "guard pede confirmação para wt stop <nº> no checkout principal" \
  --source "plugins/flow/scripts/lib/guard.mjs" \
  --workaround "encerrei pelo PID listado no wt list" \
  [--trace caminho/do/arquivo] [--plugin sdd] [--blocking]
```

Se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use o caminho absoluto desta skill + `../../scripts/findings.mjs`.

- `--what`: o que aconteceu, numa frase verificável (comando, saída, esperado).
- `--source`: comando, skill ou arquivo do harness envolvido.
- `--trace`: arquivos do projeto onde o contorno ficou. A saída mostra o marcador provisório (`harness-workaround: pending:<id>`): coloque-o num comentário junto do contorno. Ele vira `harness-workaround: <repo>#<nº>` quando a issue existir.
- `--plugin`: o plugin envolvido, se não for o `flow`.
- O registro vai para `.harness/.findings.jsonl` (fora do git) da pasta atual, com as versões dos plugins e a issue do projeto (pelo número da branch; `--issue N` para outro). Em worktree, o registro é dele: reporte (`/flow:pr`) antes de removê-lo.

## 4. Seguir a tarefa

Volte ao trabalho do projeto. Não abra issue no harness agora nem pergunte ao usuário: o `/flow:pr` lista os achados na seção "Achados do harness" e pergunta uma vez. Para registrar antes, o usuário chama `/flow:harness-report`.

## 5. Exceção: bloqueante sem contorno honesto

Se o problema impede a tarefa e não há contorno que respeite as regras (ex.: `gates` quebrado pelo próprio harness, guard negando todo push), **pare e pergunte ao usuário**. Registre com `--blocking` antes de perguntar, para o achado não se perder.

Sem usuário presente (`/flow:epic` ou `/flow:ship` autônomos): registre com `--blocking`, interrompa a tarefa e relate o bloqueio no retorno (e na seção do PR, se ele existir). Não crie issue em outro repo.

## Regras

- ❌ Editar o cache do plugin, copiar a skill para o projeto, desligar gate para seguir.
- ❌ Criar issue em outro repo sem OK do usuário no chat (o guard também pede confirmação).
- ✅ Um registro por problema; o mesmo problema visto de novo na mesma tarefa não ganha outro.
- ✅ Sem segredo, `.env` ou dado pessoal no `--what` e no `--workaround`: o texto pode virar issue pública.

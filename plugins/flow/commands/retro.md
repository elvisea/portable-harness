---
description: Retrospectiva da sessão atual — aponta, com evidência, o que no ambiente do projeto custou caro ou deixou passar erro e propõe onde cada correção deve morar; aplica só com OK. Não revisa o código (use /flow:review) nem registra achado do harness no repo dele (use /flow:harness-report).
argument-hint: "[foco: o que deu errado ou demorou]"
disable-model-invocation: true
---

# Retro

Melhora o **ambiente** do projeto para as próximas sessões, a partir do que aconteceu **nesta**. Não revisa o código entregue (isso é o `/flow:review`) nem corrige o bug da tarefa: olha para o que fez o agente demorar, errar ou depender de correção do usuário, e propõe onde a solução deve morar.

A fonte é o que está no contexto desta sessão: comandos, erros, correções do usuário, idas e vindas. Não leia transcripts de outras sessões. Com `$ARGUMENTS`, comece pelo ponto indicado.

## 1. Levantar os candidatos

Percorra a sessão e anote cada atrito com a **evidência** (o que aconteceu, o comando, a mensagem, a correção do usuário). Sem evidência na sessão, não é candidato.

| Categoria | Sinal na sessão | Destino |
| --- | --- | --- |
| **Navegação** | demorou a achar um arquivo, uma convenção ou a dependência escondida entre dois arquivos | ponteiro no `AGENTS.md` da pasta (com `CLAUDE.md` contendo `@AGENTS.md` ao lado e a linha em "Instruções por pasta" da raiz) |
| **Checagem automática** | erro que um lint, um teste ou um gate pegaria; checagem que existe e não está ligada no `gates` ou na CI | regra de lint, teste ou gate (`.harness/config.json` → `gates`, script do projeto). Checagem existente e desligada: ligá-la é o achado |
| **Review** | erro de julgamento que o `/flow:review` ou o `code-reviewer` deixou passar | `.harness/review.md` (ou `.harness/testing.md`, se é de teste) |
| **Regra por tipo de arquivo** | regra que vale para um tipo de arquivo espalhado em várias pastas | `.claude/rules/<nome>.md` com `paths:` |
| **Decisão** | escolha que muda um padrão do projeto, tomada ou revista na sessão | ADR (`sdd:adr`) |
| **`AGENTS.md` da raiz** | instrução que não mudou nada, que só vale numa pasta ou que um gate garantiria | enxugar: mover para a pasta, para `.claude/rules/` ou trocar por gate |
| **Custo de ferramenta** | chamada cara ou repetida (o mesmo comando várias vezes, saída enorme lida inteira) | script ou `pm run <script>` do projeto que entregue só o necessário |
| **Informação que faltou** | dado que só o usuário tinha (log de serviço, acesso de leitura, variável) | onde buscá-lo, no `AGENTS.md` da pasta ou num doc apontado por ele |
| **Harness** | a causa está num command, skill, hook ou CLI do harness | registro local pela skill `flow:harness-feedback`, não arquivo do projeto |
| **Pendência** | trabalho que ficou de fora e não cabe agora | issue (`forge issue create`) |

**Mecânico vira checagem, não texto.** Violação com forma fixa (padrão de código, API proibida, forma de import, arquivo no lugar errado) vai para lint, teste ou gate. Texto no `AGENTS.md` ou no `review.md` fica para o que exige julgamento. Antes de propor checagem nova, procure a que o projeto já tem (`package.json`, `.harness/config.json` → `gates`, `.github/workflows/`).

## 2. Apresentar

Do mais grave ao menos (grave = gerou erro entregue ou correção do usuário; menos = só custou tempo):

```
1. [Checagem automática] <título curto>
   Evidência: <o que aconteceu na sessão, com o comando ou a mensagem>
   Proposta: <mudança concreta> → <arquivo de destino>
2. …
```

Sem candidato com evidência: diga que a sessão não mostrou atrito no ambiente e pare. Não invente achado para preencher a lista.

## 3. Aplicar, com OK

Pergunte quais aplicar. **Nada é escrito sem OK no chat.**

- Mudança no projeto (`AGENTS.md`, `.harness/review.md`, `.claude/rules/`, lint, gate): faça na branch de trabalho, com `gates` verde, e grave seguindo o `/flow:commit` (`docs(…)` ou `chore(…)`, conforme o arquivo). Sem branch de trabalho, abra uma (`/flow:start`).
- Arquivos de controle (`.harness/config.json`, `.claude/`, inclusive `.claude/rules/`) pedem confirmação (do guard ou das permissões do Claude Code): é esperado.
- Harness: registre pela skill `flow:harness-feedback` (`.harness/.findings.jsonl` e, com `--trace`, o marcador `harness-workaround:`). O OK do retro já cobre esse registro local; levar o achado ao repo do harness continua sendo do `/flow:harness-report` (ou do `/flow:pr`), com o OK próprio dele.
- Pendência e ADR: `forge issue create` e `sdd:adr`, cada um pelo seu fluxo.

## Regras

- ❌ Achado sem evidência da sessão, ou baseado em outra sessão que não está no contexto.
- ❌ Regra mecânica como texto quando dá para checar.
- ❌ Engordar o `AGENTS.md` da raiz com o que vale para uma pasta ou um tipo de arquivo.
- ❌ Editar o plugin instalado para "corrigir" o harness.

# Escrevendo skills, commands e agents

Resumo das práticas que adotamos (Full Cycle `mba-ia-labs-skills`, `anthropics/skills`, agentskills.io).

## Skill

```markdown
---
name: smoke
description: Verifica no navegador que as páginas principais carregam sem erro em desktop e mobile. Use quando
  pedirem "smoke test", "confere se a tela abre", antes de PR com mudança visual. NÃO use para medir
  performance (use qa:perf) nem para investigar um erro específico (use qa:errors).
argument-hint: "[rotas ou URL base]"
---
```

- **Uma responsabilidade.** "dev-helper" que faz tudo é o anti-exemplo. Quando a skill cresce, divida (`implement-{domain,service,route}`).
- **A descrição decide o disparo.** Ela traz gatilhos concretos (frases que o usuário diz) e anti-gatilhos que apontam a skill vizinha certa.
- **Divulgação progressiva.** O `SKILL.md` fica enxuto (até ~200 linhas). Detalhe, templates e exemplos vão em `references/` e são lidos sob demanda.
- **O mecânico vai em script.** O que é determinístico (detectar, calcular, chamar API) fica num script em `scripts/` ou num CLI do `flow`. O texto da skill fica para o julgamento.
- **Sem estado de projeto no texto.** URL, porta, branch e board vêm do `.harness/config.json`.
- `disable-model-invocation: true` em ações irreversíveis ou caras, que só o usuário deve disparar.

## Command

- Use command para uma ação explícita do usuário, que muda estado e segue uma sequência fixa. Para uma capacidade que o modelo deve achar sozinho, use skill.
- Seções recomendadas: contexto e pré-requisitos → tabela de decisão (base, quem autoriza) → workflow numerado com os comandos → regras com ❌/✅.
- Command orquestrador (`ship`, `sdd:loop`): delega para os commands e skills canônicos e manda **abri-los e segui-los**, em vez de resumir de memória.

## Agent (subagente)

- `tools` mínimas. Revisores e leitores são **read-only** (`Read, Grep, Glob`, e `Bash` só para `git diff` e leitura).
- O "Input contract" diz o que o chamador passa. O agente devolve um **resumo compacto**, nunca o arquivo inteiro: isso mantém o contexto principal limpo.
- Use `model: sonnet` para revisão e `haiku` para extração simples (`context-reader`).
- O agente que avalia não corrige, e o que corrige não avalia (evaluator × fix).

## Evals de disparo

Os pares de skills que se confundem (`flow:debug` × `qa:errors` × `sdd:fix` × `flow:pr-watch`, `flow:harness-feedback` × `flow:debug` × `flow:pr-watch`, `qa:smoke` × `qa:perf`, `qa:security` × `infra:security-audit`, `sdd:spec` × `sdd:prd` × `sdd:implement`, `sdd:fix` × `sdd:evaluate`) têm casos em `plugins/<p>/evals/`, no formato do `claude plugin eval`:

```
plugins/flow/evals/debug-01-pos/
  prompt.md            # frontmatter: tags [trigger, <skill>], runs, max_turns, allowed_tools; corpo = o pedido
  graders/trigger.md   # type: tool_used, tool: Skill, input_match na skill; pos: min 1; neg: min 0, max 0
```

- **Positivo** (`-pos`): um pedido que **deve** disparar a skill.
- **Negativo** (`-neg`): um pedido da skill vizinha, que **não deve** disparar. O corpo do grader cita a vizinha (`o pedido é de \`qa:errors\``).
- O `tests/repo.test.mjs` confere a forma e que a skill e a vizinha existem. Ele não roda o modelo.

Rode quando mudar a `description` de uma skill com eval, ou ao criar uma skill vizinha:

```bash
claude plugin eval plugins/flow --tag debug --ablation none --no-publish   # uma skill
claude plugin eval plugins/qa --ablation none --no-publish                  # o plugin inteiro
```

`--ablation none` faz o grader `tool_used: Skill` contar na nota (com o baseline, ele é só indicador). Cada caso roda 3 vezes (`runs`), então custa centavos por caso: rode o filtro da skill que mudou, não o repo inteiro. Os resultados ficam em `plugins/<p>/evals/results/`, fora do git. Skill nova que pode se confundir com outra ganha pelo menos 2 positivos e 2 negativos. Skill com `disable-model-invocation: true` (`sdd:prd`, `sdd:loop`) não tem eval de disparo: só o usuário a chama.

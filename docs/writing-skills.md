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

Para cada skill do `qa` e do `sdd`, mantenha em `plugins/<p>/evals/` de 6 a 8 prompts que **devem** disparar a skill e de 6 a 8 que **não devem**, incluindo os casos limite com a skill vizinha. Rode com `claude plugin eval plugins/<p>`. Quando mudar a descrição de uma skill, rode os evals de novo.

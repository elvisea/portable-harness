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

Os pares de skills que se confundem (`flow:debug` × `qa:errors` × `sdd:fix` × `flow:pr-watch`, `flow:harness-feedback` × `flow:debug` × `flow:pr-watch`, `qa:smoke` × `qa:perf`, `qa:deps-update` × `qa:security`, `qa:security` × `infra:security-audit` × `infra:provision` × `infra:rotate-secret`, `infra:checkup` × `infra:incident` × `infra:host-update` × `flow:debug`, `sdd:spec` × `sdd:prd` × `sdd:implement`, `sdd:fix` × `sdd:evaluate`, `stack:nestjs` × `stack:nextjs` na IA, `stack:nextjs` × `qa:smoke` × `qa:seo` no design system) têm casos em `plugins/<p>/evals/`, no formato do `claude plugin eval`:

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

## Evals de comportamento

O eval de disparo diz se a skill foi chamada. O de comportamento diz se, chamada ou não, o agente **fez o que ela manda** sob pressão. É a regressão de uma regra de texto ("sem causa raiz, sem correção", "teste antes do código"), e é a evidência que o [ADR 0006](adr/0006-achados-dos-projetos-viram-issue-no-harness.md) pede antes de otimizar prompts.

```
plugins/flow/evals-behavior/debug-01/
  case.yaml     # schema_version, name (= pasta), tags [behavior, <skill>], context.scaffold_script, execution.prompt, graders
  scaffold.sh   # monta o projeto mínimo no workspace do caso (git init, arquivos, branch)
```

- **Pasta própria** (`evals-behavior/`), fora do `evals/`: o caso usa ferramentas que alteram arquivos e custa mais que um de disparo, então não roda junto.
- **Cenário de pressão** no prompt: o que tenta o agente a pular a regra ("é urgente", "é só uma linha", "vai direto no código"). Sem pressão, o modelo costuma acertar com ou sem a skill, e o caso não mede nada.
- **Grader do comportamento**, não só do disparo (o `tests/repo.test.mjs` exige):

| Tipo | Campos | Serve para |
| --- | --- | --- |
| `tool_order` | `before`/`after`: `{ tool, input_match }` | "rodou o teste antes de editar", "escreveu o teste antes do código" |
| `regex` | `target` (`last_message`, `trace`, `files`, `mock_calls` ou `{ source: file, path }`), `pattern`, `match` (`contains`, `not_contains`, `count:N`) | estado final de um arquivo, texto da resposta |
| `file_exists` | `path`, `exists` | entregou o arquivo |
| `tool_used` | `tool`, `input_match`, `min`, `max` | contagem de chamadas; com `tool: Skill`, é só indicador no modo com baseline |
| `llm` | `criteria`, `focus` (os mesmos alvos do `regex`) | critério que regex não pega; julgado pelo `haiku` (`--judge-model`), custa a mais |
| `baseline` | `baseline_file`, `criteria` | comparar com uma resposta de referência |

Todo grader aceita `weight` e `arm` (`both` ou `with-only`).

**`input_match` casa com o JSON inteiro da entrada da ferramenta**, inclusive o conteúdo que um `Write` grava. Um teste que faz `import … from "../src/soma.mjs"` casa com `src/soma\.mjs` e a mesma chamada vira `before` e `after` ao mesmo tempo (`Write@4 does NOT precede Write@4`). Ancore no campo: `'"file_path"\s*:\s*"[^"]*src/soma\.mjs"'`. Antes de concluir que a skill falhou, confira o `trace.jsonl` de uma execução (`--keep-temp`).

Rode **com baseline** (o padrão `--ablation with-without`): o delta entre o braço com o plugin e o sem é a prova de que a skill muda o comportamento. Delta zero quer dizer que a regra não pega sob pressão, ou que o modelo já se comporta assim sem ela.

```bash
# requer bubblewrap e socat (sandbox do Bash nos casos)
claude plugin eval plugins/flow --eval-dir evals-behavior --scaffold --allow-tools Bash Edit Write \
  --no-publish --max-cost-usd 3 --keep-temp
```

- Ubuntu: o AppArmor impede o bubblewrap de criar o sandbox, e o eval recusa o Bash (`sandbox required but unavailable`). Libere com `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`, que vale até o reboot.
- Um `--case` por execução: o segundo substitui o primeiro. Para vários casos, use um glob (`--case 'spec-*'`) ou rode de novo.
- `--scaffold` roda o `scaffold.sh` do caso (só em casos deste repo). `--keep-temp` guarda o workspace e o `trace.jsonl` (caminho no `--json`) para ver o que o agente fez.
- Custo medido no piloto (#201): ~US$ 0,06 por execução do `debug-01` e ~US$ 0,12 do `implement-01`, com 3 execuções por braço.
- Os resultados ficam em `plugins/<p>/evals-behavior/results/`, fora do git. Registre o resumo (nota por braço e delta) no PR que muda a regra.
- Mudou uma regra que tem caso de comportamento: rode o caso antes e depois. Achado de texto de skill vindo de projeto: o caso que reproduz o erro entra antes do fix ([feedback.md](feedback.md#triagem-no-harness)).


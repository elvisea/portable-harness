# 0006. Achados dos projetos viram issue no harness, com revisão humana

- **Status:** aceita
- **Data:** 2026-11-03
- **Relacionada a:** épico #143 (#144, #145, #146, #147), [docs/feedback.md](../feedback.md)

## Contexto

Os achados sobre o harness saíam de avaliações manuais de um projeto consumidor (#139, #140) ou de incidentes (#112). Fora delas, o problema que o agente contornava no meio de uma tarefa se perdia: ninguém registrava, e o próximo projeto tropeçava no mesmo ponto. O harness é centralizado: os mesmos plugins e CLIs rodam em todos os projetos, na versão publicada no marketplace.

## Opções consideradas

1. **Achado vira issue no harness, com revisão humana.** O agente contorna sem burlar gates, registra num arquivo local fora do git e segue. O `/flow:pr` lista os achados e, com OK no chat, abre issue `from-project` no repo do harness (lido do marketplace) ou comenta "+1" na duplicata. A correção segue o fluxo normal do harness, e a sessão do projeto avisa quando a issue fecha.
2. **Auto-edição de skills no projeto** (modelo do Hermes Agent: o agente cria e faz `patch` de skills durante o uso). Corrige na hora, mas a skill alterada num projeto diverge da dos outros, some no próximo update do plugin e não passa por review nem por eval.
3. **Otimização automática de prompts sobre transcripts** (estilo GEPA: gerar variantes e medir). Pede um conjunto de evals que meça a melhora; o harness tem só evals de disparo de algumas skills, então a "melhora" não seria medida.

## Decisão

Opção 1. Regras que a sustentam:

- **O projeto nunca altera o plugin instalado** (cache do Claude Code, `CLAUDE_PLUGIN_ROOT`) nem copia a skill para ajustá-la. O contorno fica no código do projeto, marcado com `harness-workaround: <repo>#<nº>`.
- **Nenhuma issue em outro repo sem OK no chat.** O guard pede confirmação a cada `forge issue create|comment --repo` para repo diferente do atual. Sem usuário presente (épico autônomo), só a seção "Achados do harness" no PR.
- **O destino vem do marketplace** declarado no `.claude/settings.json` do projeto (`forge harness-repo`), nunca fixo no código: fork e overlay mudam o destino sem mudar o harness.
- **Achado de disparo ou texto de skill ganha eval antes do fix** (`plugins/<p>/evals/`), para a regressão ficar coberta.
- A única interrupção permitida é o problema bloqueante sem contorno honesto (ex.: `gates` quebrado): aí o agente para e pergunta.

Fora do escopo, e por quê: a auto-edição de skills (opção 2), porque diverge os projetos; e a otimização automática de prompts (opção 3), até existirem evals suficientes para medir. Reabrir esta decisão quando houver evals de comportamento cobrindo as skills principais.

## Consequências

- **Melhora:** cada tarefa de projeto pode render um achado sem custo de interrupção, e a correção volta ao projeto pelo aviso do `SessionStart`.
- **Piora:** a correção não é imediata: depende de triagem, release do plugin e update no projeto. Até lá, o contorno fica no código do projeto.
- **Passa a exigir:** triagem das issues `from-project` no harness (formato e passos em [docs/feedback.md](../feedback.md)) e a label `from-project` no repo do harness.

## Evidência

```bash
node --test --test-name-pattern="#14[4-6]" tests/flow.test.mjs   # forge --repo, guard, findings e aviso da sessão
```

# Roteiro da entrevista de PRD

Use como base, não como questionário fixo. **Uma pergunta por vez.** Pule o que o código, o README ou um PRD anterior já respondem.

## Princípios

- Pergunta simples e única. Nada de "e também…" na mesma mensagem.
- Se a pessoa não souber, ofereça **2 ou 3 opções plausíveis**, com a sua recomendação primeiro.
- Ao fim de cada etapa, resuma em 3 a 6 linhas o que entendeu e peça confirmação antes de seguir.
- Inconsistência (ex.: fora de escopo contradiz uma funcionalidade): aponte e peça correção antes de continuar.
- Ficou em dúvida ou usou um default: marque **[hipótese]** no PRD.
- Não invente detalhe técnico. Sugestão sua entra como opção ou como hipótese.

## Etapas

1. **Contexto e visão.** Qual produto; sistema novo ou existente; público; objetivo de negócio em 2 ou 3 frases.
2. **Problema.** O que está ruim hoje (caro, lento, inseguro, frágil). Peça um exemplo real com número aproximado. O que já tentaram.
3. **Objetivos e métricas.** Objetivo → métrica → meta. Toda meta tem número. Depois, o **plano de medição** pelo AARRR ([metrics.md](metrics.md)), uma etapa por vez: aquisição, ativação, retenção, receita e referência. Para cada etapa, pergunte a métrica e a meta e, a seguir, **de onde ela sai** (tabela de negócio que já existe ou evento novo) e **em que tela aparece** e para quem. Etapa que não se aplica fica registrada com o motivo. Pergunte também a entidade principal do funil e a etapa onde a maioria desiste. Se a pessoa não souber a fonte, proponha você: métrica de negócio sai de tabela; evento só para o que nenhuma tabela guarda. Métrica cuja fonte nenhuma feature cria fica anotada; ao fim da etapa 5 (funcionalidades), volte a ela e proponha a feature de medição que a cobre.
4. **Escopo.** O que obrigatoriamente entra nesta versão e o que fica de fora.
5. **Funcionalidades.** Para cada uma: nome, o que faz em uma frase, fluxo principal passo a passo, variações e erros, limites concretos (tamanho, quantidade, prazo), prioridade (1 a 3). Pergunte de quais outras features ela depende e que dado consome.
6. **Critérios de aceite.** Frases verificáveis, de sucesso e de falha. Ruim: "funciona bem". Bom: "toda alteração de preço grava auditoria com quem alterou, preço anterior e data".
7. **Requisitos não funcionais.** Performance, disponibilidade, segurança, observabilidade, acessibilidade, compliance. Peça números. Pergunte sempre se o produto trata **dado pessoal sensível ou regulado** (saúde, finanças, biometria, menores). Se trata, levante classificação dos dados, retenção por categoria, fornecedores, transferência internacional e ameaças principais, para a subseção "Dados sensíveis" do § 8.
8. **Riscos e hipóteses.** Probabilidade, impacto, mitigação (pode ter vários itens) e contingência.

## Defaults (só quando a pessoa não souber; sempre com [hipótese])

- p95 de API síncrona abaixo de 150 ms.
- Disponibilidade 99,9% para cliente externo, 99,5% para uso interno.
- Observabilidade mínima: logs estruturados e métrica de erro por rota.
- Segurança mínima: autenticação, autorização por papel, auditoria de alterações sensíveis. Não vale como default para dado sensível, que sempre pede resposta.
- Atualização crítica (estoque, saldo) é transacional.
- Acessibilidade: WCAG 2.1 AA nas telas públicas.

## Montagem das features

- IDs `F01`, `F02`… com dois dígitos, sem buraco. Uma feature é uma fatia entregável em um PR (dias, não semanas). Mais de 20: agrupe; menos de 3: provavelmente estão grandes demais.
- Critérios de aceite numerados por feature: `AC-F03-1`, `AC-F03-2`… O número nunca é reaproveitado: critério removido some, os demais mantêm o número.
- Critério de integração ("o dado de F02 chega em F03") fica na feature que **consome**.
- **Depende de** é sempre superconjunto de **Consome** (inclui dependência de infraestrutura, como auth).
- **Fundação**: feature cujo objetivo principal é montar infraestrutura compartilhada (scaffold, layout raiz, banco/ORM, auth, CI). Em projeto existente e maduro, normalmente não há.

## Cálculo das ondas

- Onda 1: features sem dependência.
- Onda N: `onda(f) = max(onda(dependências)) + 1`.
- Dentro da onda: prioridade crescente, depois ID.
- A tabela do grafo é a fonte da verdade; o mermaid só ilustra e tem exatamente as mesmas arestas.

## Checagem antes de salvar

- [ ] Toda feature tem histórias, capacidades, experiência e ao menos um critério de aceite.
- [ ] Todo objetivo tem métrica com número.
- [ ] Toda métrica do plano de medição tem fonte e painel. Fonte que ainda não existe aponta para a feature que a cria (`evento page_viewed (F12)`); sem feature que a crie, há uma **feature de medição** no § 6 cobrindo a captura, a privacidade e as telas.
- [ ] Todo evento citado no plano está na lista fechada de eventos do § 4.
- [ ] Toda dor do § 2 tem uma funcionalidade que a resolve.
- [ ] Fora de escopo não contradiz nenhuma funcionalidade.
- [ ] Grafo sem ciclo, sem dependência para ID inexistente, tabela em ordem topológica.
- [ ] Ondas batem com a fórmula; toda feature está em exatamente uma onda.
- [ ] Todo "Consome" tem critério de integração; todo "Fornece (usado por Fxx)" tem o "Consome" correspondente.
- [ ] Hipóteses marcadas como **[hipótese]** e listadas no § 9.
- [ ] Produto com dado sensível tem a subseção "Dados sensíveis" do § 8 completa, com todo item identificado (`RNF-D01`).

Se algo falhar, corrija e cheque de novo (até 3 vezes). Persistindo, mostre o problema e pergunte.

## Regras do `progress.json`

Caminho: `docs/features/progress.json` (modelo em `progress.json` desta pasta).

- **Não existe:** crie com `schema_version: 1`, `prd: "docs/PRD.md"` e uma entrada por feature: `status: "todo"`, `cycles: 0`, `issue: null`, `phases: []` (sub-issues por fase, preenchido pelo `/sdd:spec`), `last_report: null`, `updated_at` agora (UTC, `2026-05-02T14:30:00Z`).
- **Existe (PRD atualizado):** IDs são imutáveis.
  - ID nos dois: preserve `status`, `issue`, `phases`, `cycles`, `last_report`; atualize `slug`, `title`, `wave`, `dependencies`; mude `updated_at` só se algo mudou. **Não renomeie o `slug`** de feature que já tem pasta em `docs/features/`: mantenha o antigo.
  - ID só no PRD novo: entrada nova, como acima.
  - ID só no arquivo: mantenha a entrada e acrescente `"removed": true`. Nunca apague.
- **Inválido (não faz parse):** não sobrescreva. Renomeie para `progress.json.broken-<timestamp>`, crie um novo e avise.
- Uma entrada por feature, um campo por linha, sem timestamp no topo do arquivo: assim branches paralelas que mexem em features diferentes não conflitam no merge.

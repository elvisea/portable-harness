# 0011. Avaliar feature de IA com o modelo falso do AI SDK trocado por configuração, travado fora do ambiente de avaliação

- **Status:** proposta (aguarda a confirmação do dono antes do merge)
- **Data:** 2026-11-27
- **Relacionada a:** #297 (épico #290); [ADR 0010](0010-regua-de-maturidade-de-dependencias.md) (AI SDK `ai` 7 direto em Adotar); `stack:nestjs` → [references/ai.md](../../plugins/stack/skills/nestjs/references/ai.md) e [references/ai-eval-fake.md](../../plugins/stack/skills/nestjs/references/ai-eval-fake.md); `stack:test-guide` → [references/ai-testing.md](../../plugins/stack/skills/test-guide/references/ai-testing.md); `sdd:spec` → [references/contract-rules.md](../../plugins/sdd/skills/spec/references/contract-rules.md) § Feature de IA; agente [`evaluator`](../../plugins/sdd/agents/evaluator.md)

## Contexto

O `evaluator` do sdd verifica o `contract.md` com a app no ar, por HTTP, navegador e banco. Numa feature com LLM, a resposta do modelo não é determinística. Sem um mecanismo, o contrato fica vago ("responde algo útil") ou a avaliação depende do provedor real.

Pesaram:

- **Custo e chave:** com o provedor real, cada ciclo do `sdd:loop` paga tokens, e o ambiente de avaliação precisa da chave. O `evaluator` não lê `.env*`.
- **Determinismo:** o circuit breaker do loop compara as falhas de duas avaliações seguidas. Uma falha que oscila com o texto do modelo dispara ciclos à toa ou esconde regressão.
- **O que o contrato precisa provar:** o comportamento determinístico em volta do modelo. A tool é chamada com os argumentos certos, o escopo de outro tenant é recusado, a pendência de aprovação é criada, o provedor fora vira 503, a saída estruturada é validada e a conversa é persistida. Nada disso depende da qualidade do texto.
- **Padrão que já existe:** os testes trocam o provider `AI_MODELS` do `AiModelsModule` por um `customProvider` de `MockLanguageModelV4` nos mesmos nomes (`ai-testing.md` § 3). O ambiente de avaliação pode usar o mesmo encaixe.
- **Risco principal:** um modelo falso ativo em produção responderia aos usuários com o roteiro, sem erro visível.

Conferido em 27/11/2026 na doc (Context7, `ai-sdk.dev/docs/ai-sdk-core/testing` e `ai-sdk.dev/providers/ai-sdk-providers/anthropic`) e num roteiro descartável fora do repositório, com `ai` 7.0.184 e `@ai-sdk/anthropic` 4.0.111 no Node 24.22.3:

- O `ai/test` é um export comum do pacote `ai` (dependência de runtime, não de desenvolvimento). Ele importa só `@ai-sdk/provider` e `@ai-sdk/provider-utils`, sem vitest nem jest. O `MockLanguageModelV4` rodou num `node` comum, fora de runner de teste, dentro de um `customProvider`. Também carregou por `require` de um arquivo CommonJS, como num build do Nest CLI. Em Node 22, o `require` de ESM exige ≥ 22.12, o que não foi conferido aqui. A doc não fala de uso fora de teste: ela apresenta o `ai/test` como "mock providers and test helpers" para teste unitário.
- Uma função `doGenerate` sem estado, que escolhe a resposta pela última mensagem do usuário e conta as mensagens do assistente depois dela, cobriu o fluxo de tool com aprovação: na primeira chamada, `tool-approval-request` e a tool não roda; na continuação com `tool-approval-response`, a tool roda uma vez e o modelo devolve o texto. Um `APICallError` 429 com `retry-after-ms: "0"` saiu como `RetryError` depois de 3 chamadas (`maxRetries: 2`).
- O `createAnthropic` aceita `baseURL` e `fetch` próprio (a doc cita o `fetch` "for e.g. testing"). O código do `@ai-sdk/anthropic` 4.0.111 também lê a variável `ANTHROPIC_BASE_URL` quando não há `baseURL`, o que a página não diz. A opção (b) é viável. A compatibilidade de um servidor falso com o formato do provedor não foi conferida.

## Opções consideradas

1. **(a) Trocar o provider por configuração.** Com `AI_FAKE_SCRIPT=<caminho do roteiro>`, o `AiModelsModule` registra um `customProvider` de `MockLanguageModelV4` nos mesmos nomes, e o `ai/test` só é importado nesse caminho. A config validada derruba o boot quando a variável está definida em `NODE_ENV=production` ou sem a flag `AI_EVAL_ENV=1`.
   - Prós: o mesmo encaixe e os mesmos helpers dos testes; serve para qualquer provedor; não sobe outro processo; responde a texto, tool call, objeto, erro e atraso.
   - Contras: um caminho de código a mais no módulo `ai/`, que só existe para avaliar; a camada de transporte do provedor fica de fora, e os testes já não a cobrem.
2. **(b) Servidor HTTP falso no lugar do provedor.** O `baseURL` do `@ai-sdk/<provedor>` (ou a variável `ANTHROPIC_BASE_URL`) aponta para um mock local que imita a API do provedor.
   - Prós: o código da app não muda, e o adaptador do provedor também é exercitado.
   - Contras: cada provedor tem formato próprio de requisição, resposta e stream (SSE da Anthropic, blocos `tool_use`), e o mock acompanha cada mudança dele; roteiro por provedor; mais um processo para subir e derrubar no `evaluator`; o mock é código ou dependência nova, que passa pela régua (ADR 0010). Uma base URL errada que chegue a produção falha com erro de rede, sem responder com o roteiro; é o ponto a favor dele em segurança.
3. **(c) Avaliar só com o provedor real.**
   - Prós: nenhum mecanismo a manter; valida o prompt de verdade.
   - Contras: custo a cada ciclo; chave no ambiente de avaliação; resultado não determinístico, que quebra o circuit breaker; o 503 do provedor fora e o tempo esgotado não se reproduzem.

## Decisão

Recomendada: opção **(a)**, com a opção (c) restrita a itens opcionais marcados `[provedor-real]`. A opção (b) fica como alternativa com ADR do projeto, para o projeto que não aceita o caminho falso no código ou que quer exercitar o transporte do provedor.

- **Segurança:** a trava fica na validação da config, que já derruba o boot sem a chave (`ai.md` § 2), e se repete no `useFactory` do `AiModelsModule` antes do import (defesa em profundidade). O caminho falso exige duas condições explícitas, `AI_EVAL_ENV=1` e `NODE_ENV` diferente de `production`. Com `AI_FAKE_SCRIPT` sem essas duas, a app não sobe; não há como ativá-lo por omissão. Valor vazio (o `.env.example` copiado) vale como ausente e não derruba o boot em dev. Como o schema dá `development` por padrão ao `NODE_ENV`, **o deploy tem de definir `NODE_ENV=production` explicitamente**; sem isso, a barreira de produção se reduz ao `AI_EVAL_ENV`. O `ai/test` só é importado depois da trava. O roteiro é fixture de teste, fora da imagem de produção.
- **Custo:** zero token por ciclo. O provedor real só roda no item `[provedor-real]`, com a chave já presente no ambiente.
- **Determinismo:** a resposta depende só do roteiro versionado e da mensagem enviada. Não depende de ordem global nem de estado entre itens.
- **Esforço para o projeto:** um arquivo no módulo `ai/` (`ai-fake-models.ts`), duas chaves na config e um roteiro por feature. Os helpers dos testes (`ai-fakes.ts`) são reaproveitados.

Regras que acompanham a decisão:

- **Roteiro:** JSON versionado no caminho de fixtures do projeto (sem convenção: `test/fixtures/ai/<id>-<slug>.json`), declarado nos Pré-requisitos do contrato. O roteiro lista as regras de cada nome de modelo. A regra casa um trecho da última mensagem do usuário, e cada passo é uma resposta: texto, tool calls, objeto, erro HTTP (429, 529) ou atraso. O passo é escolhido pelo número de mensagens do assistente depois da última mensagem do usuário. Sem regra que case, o fake lança um erro interno (500), nunca uma resposta padrão. Formato em `stack:nestjs` → `references/ai-eval-fake.md`.
- **Contrato:** cada item de IA cita a regra do roteiro que usa e verifica só o que o roteiro fixa. Um item `[provedor-real]` nunca é a única cobertura de um critério; sem a chave, ele fica `SKIPPED` e não muda o status da avaliação.
- **Boot visível:** com o fake ativo, a app loga uma linha sem conteúdo (`AI fake models active`). O `evaluator` confere essa linha no log da instância que subiu; sem ela, os itens de IA ficam `BLOCKED`.

## Consequências

- **Melhora:** contrato de feature de IA com Então verificável; avaliação sem custo, sem chave e repetível; o loop converge pelas mesmas regras das outras features.
- **Piora:** o módulo `ai/` ganha um caminho que não roda em produção; o roteiro precisa acompanhar o prompt quando o fluxo de tools muda; a qualidade da resposta continua fora do veredito (fica no item `[provedor-real]` ou na revisão humana).
- **Passa a exigir:** a trava coberta por teste (boot com `AI_FAKE_SCRIPT` e `NODE_ENV=production` falha; sem `AI_EVAL_ENV=1` falha; com as duas vazias sobe normal); `NODE_ENV=production` definido no deploy; o roteiro e o mecanismo entregues como pré-requisito do contrato pelo `sdd:implement`; reconferir o `ai/test` a cada major do `ai` (o nome muda com a especificação: `V3` na 6, `V4` na 7).

## Evidência

```bash
grep -n "AI_FAKE_SCRIPT\|AI_EVAL_ENV" plugins/stack/skills/nestjs/references/ai-eval-fake.md
grep -n "provedor-real" plugins/sdd/agents/evaluator.md plugins/sdd/skills/spec/references/contract-rules.md
node --test tests/sdd.test.mjs   # manifest-real-only: critério coberto só por item [provedor-real] é erro
```

No projeto que adotar: o teste da config (boot com `AI_FAKE_SCRIPT` em `NODE_ENV=production` lança erro) passa em `gates --only test`.

Pendência: o dono confirma a opção (a) e o status passa a `aceita` antes do merge da #297.

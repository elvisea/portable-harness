# IA no NestJS

Padrão do harness para chamar LLM no backend Nest: o **AI SDK** (`ai` 7.x) direto, com o pacote do provedor (`@ai-sdk/<provedor>`). O `ai`, o `@ai-sdk/anthropic` e o `@ai-sdk/openai` estão em Adotar ([packages.md](packages.md)); outro provedor da família passa pela régua antes. O `@nestjs/ai` está em Experimentar e fica como opção com ADR do projeto ([§ 10](#10-opção-nestjsai-com-adr-do-projeto)).

É a seção "Framework primeiro" do `SKILL.md` aplicada à IA: use o que o AI SDK já oferece (modelos por nome, retry, timeout, limite de passos, middleware, `usage`) em vez de uma camada própria. Interface `LlmPort`, adapter por provedor, retry ou timeout feitos à mão e contador de tokens próprio são o anti-padrão.

**Confira a API na versão instalada** antes de copiar: o AI SDK muda nomes entre majors (na 7, `stepCountIs` virou `isStepCount`, `system` virou `instructions`, `experimental_telemetry` virou `telemetry`, `onFinish` virou `onEnd` e `usage` passou a somar todos os passos). Versão: `pm view ai version` (registro) e o `package.json` do projeto. Doc: Context7 (biblioteca "AI SDK", `ai-sdk.dev`) ou `https://ai-sdk.dev/docs`. Os exemplos abaixo foram conferidos na doc do `ai` 7.0 em 27/11/2026. IDs de modelo são só exemplo.

## 1. Quando

- Feature nova de IA num projeto Nest usa `ai` + `@ai-sdk/<provedor>` + `zod` (peer do `ai`).
- O SDK do provedor direto (`@anthropic-ai/sdk`, `openai`) só com motivo em ADR do projeto, como um recurso que o `@ai-sdk/<provedor>` ainda não expõe. Mesmo assim, ele fica dentro do módulo `ai/`, nunca espalhado pelas features.
- Código existente sobre o SDK do provedor não é migrado à força: a migração vira issue.

## 2. Registro: o módulo `ai/`

Um módulo de infraestrutura (ex.: `src/common/ai/`) registra os modelos **por nome** (`default`, `fast`) com o `customProvider` do AI SDK. **A porta trocável é o nome:** a feature pede `languageModel('fast')` e não sabe o provedor. Trocar de modelo ou de provedor muda só este arquivo. Sem interface nem adapter próprio de modelo.

```ts
// src/common/ai/ai.models.ts
import { createAnthropic } from "@ai-sdk/anthropic";
import { customProvider, defaultSettingsMiddleware, wrapLanguageModel } from "ai";
import { usageLogMiddleware } from "./usage-log.middleware";

export function createAiModels(apiKey: string) { // com embeddings, vira createAiModels({ anthropic, openai }) (ai-embeddings.md § 1)
  const anthropic = createAnthropic({ apiKey });
  const named = (id: string, maxOutputTokens: number) =>
    wrapLanguageModel({
      model: anthropic(id),
      middleware: [usageLogMiddleware, defaultSettingsMiddleware({ settings: { maxOutputTokens } })],
    });
  return customProvider({
    languageModels: {
      default: named("claude-sonnet-5-5", 2_048), // ID e limite: exemplo
      fast: named("claude-haiku-5-5", 1_024), // ID e limite: exemplo
    },
    // sem fallbackProvider: nome fora da lista falha, em vez de cair num modelo qualquer
  });
}
export type AiModels = ReturnType<typeof createAiModels>;
export const AI_MODELS = Symbol("AI_MODELS");
```

```ts
// src/common/ai/ai-models.module.ts
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AI_MODELS, createAiModels } from "./ai.models";

@Module({
  providers: [
    {
      provide: AI_MODELS,
      inject: [ConfigService],
      // com embeddings, o factory lê também OPENAI_API_KEY e passa as duas chaves (ai-embeddings.md § 1)
      useFactory: (config: ConfigService) => createAiModels(config.getOrThrow<string>("ANTHROPIC_API_KEY")),
    },
  ],
  exports: [AI_MODELS],
})
export class AiModelsModule {}
```

- A chave vem do `ConfigService` com `getOrThrow` e entra no schema validado da config (`SKILL.md` §5): sem ela, o app não sobe. `ANTHROPIC_API_KEY=` (ou a do provedor) vai no `.env.example`. Nunca `process.env` na feature.
- O provider é um valor de fábrica, sem classe para injetar: por isso o token `AI_MODELS` com `@Inject(AI_MODELS)` no service. O token do `SKILL.md` §2 é para repository com mais de uma implementação; este caso é outro, e o token continua sendo um só, no módulo `ai/`. Em teste, troque-o por `overrideProvider(AI_MODELS)`.
- Modelos de mais de um provedor cabem no mesmo `customProvider` (`default` num, `fast` noutro). O `createProviderRegistry` serve quando o projeto quer o provedor no nome (`anthropic:fast`); o padrão é o nome sem provedor.
- O nome `AiModelsModule` (e não `AiModule`) evita colidir com o `AiModule` do `@nestjs/ai` (§ 10).
- Configuração padrão **por nome** (`maxOutputTokens`, `providerOptions` do modelo) vai no `defaultSettingsMiddleware`, como acima. Parâmetro passado na chamada vence o do middleware: não repita esses campos no `AI_CALL_DEFAULTS` (§ 3), senão o default por nome nunca vale. Doc: "Provider & Model Management" e `customProvider`.
- O ID do modelo pode vir da config (`AI_MODEL_DEFAULT`), se o projeto quiser trocar sem deploy. Pela mesma regra, validado na inicialização.
- Modelo de embedding entra no mesmo `customProvider`, em `embeddingModels`, com a dimensão registrada por nome: [ai-embeddings.md](ai-embeddings.md) § 1. Como o `@ai-sdk/anthropic` não tem modelo de embedding, o projeto com embeddings muda a assinatura para `createAiModels({ anthropic, openai })` e o `useFactory` do `AiModelsModule` lê as duas chaves (`ANTHROPIC_API_KEY` e `OPENAI_API_KEY`, ambas no schema da config e no `.env.example`).

## 3. Políticas: as do AI SDK

Toda chamada (`generateText`, `streamText`) define as políticas de forma explícita. Para não repetir, o módulo `ai/` exporta uma constante, não um wrapper. Ela leva só o que é da chamada; o que é do modelo fica no nome (§ 2):

```ts
// src/common/ai/ai.defaults.ts
export const AI_CALL_DEFAULTS = {
  timeout: 30_000,
  maxRetries: 2,
  // no ai 7 a telemetria vem ligada e grava prompt e resposta: desligue aqui, não em cada chamada
  telemetry: { recordInputs: false, recordOutputs: false },
} as const;
```

| Política | No AI SDK | Nota |
| --- | --- | --- |
| Timeout | `timeout` (ms) ou `abortSignal` | Cancelar quando o cliente desconecta exige ligar um `AbortController` ao evento `close` da resposta e passar o `signal` dele; o SDK não faz isso sozinho ([ai-tools.md](ai-tools.md) § 4). |
| Retry | `maxRetries` (padrão 2) | Cobre a chamada à API (erro que o provedor marca como repetível). Saída inválida não é repetida. |
| Limite de passos | `stopWhen: isStepCount(n)` | Obrigatório com tools. Na 6 era `stepCountIs`. |
| Tamanho da resposta | `maxOutputTokens` | Por nome, no `defaultSettingsMiddleware` (§ 2). Na chamada, só para reduzir num caso específico. |
| Log de uso | middleware no `wrapLanguageModel` (§ 5) | Um lugar só, para todos os nomes. |
| Custo | `result.usage` (tokens) | O SDK não calcula o preço (§ 5). |

**Limitações** (o que o AI SDK não traz e o `@nestjs/ai` traz): orçamento por chamada (`budget` com `maxTokens` e `maxCost`), **fallback** entre modelos ou provedores depois dos retries, preço por modelo com `cost` no resultado, evento `onUsage` com rótulo e circuit breaker. Precisar de um deles é motivo para o ADR do `@nestjs/ai` (§ 10). Fazer à mão (um `try` que troca de modelo, um contador de gasto) também exige ADR do projeto: é a camada própria que a ordem de decisão evita.

## 4. Saída estruturada

`generateObject` está deprecated desde a 6. Use `generateText` com `output: Output.object({ schema })` e leia `result.output`. O schema é Zod (peer do `ai`) e fica num arquivo da feature, ao lado do prompt.

```ts
// src/modules/tickets/services/triage-ticket.service.ts (trecho)
import { Inject, Injectable, Logger } from "@nestjs/common";
import { generateText, NoObjectGeneratedError, NoOutputGeneratedError, Output } from "ai";
import { AI_CALL_DEFAULTS } from "../../../common/ai/ai.defaults";
import { AI_MODELS, type AiModels } from "../../../common/ai/ai.models";
import { TicketTriageUnavailableError } from "../errors/ticket-triage-unavailable.error";
import { TRIAGE_INSTRUCTIONS, ticketTriageSchema } from "../tickets.prompts";

@Injectable()
export class TriageTicketService {
  private readonly logger = new Logger(TriageTicketService.name);

  constructor(@Inject(AI_MODELS) private readonly models: AiModels) {}

  async execute(input: { message: string }) {
    try {
      const { output } = await generateText({
        ...AI_CALL_DEFAULTS,
        model: this.models.languageModel("fast"),
        output: Output.object({ schema: ticketTriageSchema }),
        instructions: TRIAGE_INSTRUCTIONS,
        prompt: input.message,
        telemetry: { ...AI_CALL_DEFAULTS.telemetry, functionId: "tickets.triage" },
      });
      return output;
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) {
        this.logger.warn({ label: "tickets.triage", finishReason: e.finishReason, usage: e.usage }); // nunca e.text
      }
      if (NoObjectGeneratedError.isInstance(e) || NoOutputGeneratedError.isInstance(e)) {
        throw new TicketTriageUnavailableError(); // exceção de domínio da feature (SKILL.md §4)
      }
      throw e; // erro do provedor segue para o filtro (§ 6)
    }
  }
}
```

- Saída que não é JSON ou não bate com o schema: `NoObjectGeneratedError` (`NoObjectGeneratedError.isInstance(e)`). Ele traz `text`, `finishReason` e `usage`. Trate no service, como no trecho acima: logue `finishReason` e `usage`, **nunca o `text`** (pode repetir o que o usuário escreveu), e lance uma exceção de domínio da feature, que o filtro mapeia (§ 6).
- Último passo que termina em chamada de tool, sem saída: `NoOutputGeneratedError` ao ler `result.output`. Mesmo tratamento, no service. Nenhum dos dois chega ao filtro como erro do SDK.
- A saída do modelo é dado não confiável: o schema valida a forma, e a regra de negócio confere o conteúdo (valor fora do domínio, ID de outro tenant).

## 5. Custo e observabilidade

- **Rótulo:** toda chamada leva `telemetry.functionId` no formato `<feature>.<ação>`, somado ao `AI_CALL_DEFAULTS.telemetry` (como no § 4). Ele agrupa a telemetria por caso de uso.
- **Sem texto do usuário:** no `ai` 7 a telemetria vem ligada e grava prompt e resposta nos spans. O `recordInputs: false` e o `recordOutputs: false` ficam no `AI_CALL_DEFAULTS` (§ 3), e a chamada que sobrescreve `telemetry` espalha os dele primeiro. Nenhum log leva prompt, mensagem ou resposta.
- **Uso:** `result.usage` (`inputTokens`, `outputTokens`, `totalTokens`, e os de cache e raciocínio quando o provedor informa). Na 7, `usage` soma todos os passos; `finalStep.usage` é só o último; `totalUsage` está deprecated.
- **Log por chamada ao modelo:** um middleware aplicado aos nomes no `ai.models.ts`. Ele loga modelo, `usage`, `finishReason` e duração, sem `params.prompt` nem o conteúdo. O `wrapGenerate` cobre só `generateText`; com `streamText`, o `wrapStream` lê o `usage` da parte `finish` do stream. A doc ainda chama o middleware de experimental: confira a forma e os tipos na página "Language Model Middleware" da versão instalada. No middleware, o `usage` é o da especificação V4, aninhado (`inputTokens.total`, `outputTokens.total`), diferente do `result.usage` achatado da chamada.

```ts
// src/common/ai/usage-log.middleware.ts (esboço; middleware é experimental, confira os tipos da versão instalada)
import { Logger } from "@nestjs/common";
import type { LanguageModelV4Middleware } from "ai";

const logger = new Logger("Ai");
const log = (model: string, usage: unknown, finishReason: unknown, started: number) =>
  logger.log({ model, usage, finishReason, ms: Date.now() - started }); // usage V4: inputTokens.total, outputTokens.total

export const usageLogMiddleware: LanguageModelV4Middleware = {
  specificationVersion: "v4",
  wrapGenerate: async ({ doGenerate, model }) => {
    const started = Date.now();
    const result = await doGenerate();
    log(model.modelId, result.usage, result.finishReason, started);
    return result;
  },
  wrapStream: async ({ doStream, model }) => {
    const started = Date.now();
    const { stream, ...rest } = await doStream();
    const tap = new TransformStream({
      transform(part, controller) {
        if (part.type === "finish") log(model.modelId, part.usage, part.finishReason, started);
        controller.enqueue(part);
      },
    });
    return { stream: stream.pipeThrough(tap), ...rest };
  },
};
```

- **Custo em dinheiro:** o AI SDK não calcula. Os tokens no log bastam para a ferramenta de observabilidade calcular. Calcular no app (tabela de preço, limite de gasto) é o `pricing` e o `budget` do `@nestjs/ai`: motivo de ADR (§ 3).

## 6. Erros

Onde cada erro é tratado:

| Erro | Onde | Resposta |
| --- | --- | --- |
| `APICallError` (rede, 429, 5xx, chave inválida) | filtro | 503 |
| `RetryError` (retries esgotados) | filtro | 503 |
| Timeout ou abort: erro com `name` `TimeoutError` ou `AbortError`, ou um `APICallError` com ele em `cause` | filtro | 503 |
| `NoObjectGeneratedError`, `NoOutputGeneratedError` | service, vira exceção de domínio (§ 4) | a do catálogo de erros (503 por padrão) |
| `NoSuchModelError` (nome fora do `customProvider`) | nenhum: é bug de configuração | 500, vai ao rastreio; os nomes tipados no `customProvider` evitam |

- O 503 sai do mesmo filtro que mapeia domínio → HTTP (`SKILL.md` §4), com mensagem própria ("Assistente indisponível no momento"). Teste com `APICallError.isInstance(e)` e `RetryError.isInstance(e)`, como a doc recomenda, em vez de `instanceof` ou `@Catch(APICallError)`: o guard funciona mesmo com duas versões do pacote carregadas. Para o timeout, confira `e.name` e também `e.cause?.name`.
- **Nunca logue nem mande ao rastreio de erros o objeto de erro inteiro.** O `APICallError` traz `requestBodyValues` (o prompt enviado) e `responseBody`. O `RetryError` não tem `statusCode` nem `isRetryable`: eles ficam no `lastError`, quando `APICallError.isInstance(e.lastError)`. Leia o `statusCode` de lá. Nunca logue `errors`, `lastError` inteiro nem a `message` do `RetryError`, que embute a do último erro.
- Logue só `statusCode`, `isRetryable` e o rótulo. O `scrubEvent` de [error-tracking.md](error-tracking.md) limpa a request HTTP, não os campos da exceção: no filtro, mande ao rastreio de erros um erro novo só com esses dados (ex.: `new Error("AI provider unavailable")` com `statusCode` e o rótulo como contexto), nunca o erro original, e cubra isso no teste do filtro.

## 7. Camadas

- A chamada ao modelo fica no **service** do caso de uso (ou num service de IA da feature, chamado por ele), nunca no controller. O controller continua fino (`SKILL.md` §2).
- Prompt, instruções e schema de saída ficam em `<feature>.prompts.ts` (ex.: `src/modules/tickets/tickets.prompts.ts`), como constantes ou funções puras que montam o texto. Nada de prompt literal no meio do service.
- **Persona por tenant é dado**, não código: vem do banco pelo repository e entra como parâmetro da função do prompt. Um `if (tenant === ...)` no prompt é o anti-padrão.
- O texto do usuário vai na mensagem do usuário (`prompt` ou `messages`), nunca concatenado nas `instructions`. Na 7, mensagem de sistema dentro de `prompt` ou `messages` é rejeitada por padrão: não ligue `allowSystemInMessages` com conteúdo vindo do usuário.
- Rota que chama modelo é endpoint caro: rate limit com `@nestjs/throttler` (`SKILL.md` §7).

## 8. Seções reservadas

- **Testes:** o modelo falso do `ai/test` (`MockLanguageModelV4`) entra num `customProvider` com os mesmos nomes, por `overrideProvider(AI_MODELS)`. O service roda de verdade, e só a rede fica de fora. Os asserts recaem sobre o que foi enviado (`doGenerateCalls`: instruções, mensagem do usuário, `responseFormat`, tools) e sobre o resultado. Erro do provedor (429/529) e timeout devem virar 503, e saída inválida, exceção de domínio. Teste e CI nunca chamam o provedor real nem exigem chave, e o SDK não é mockado. Padrão completo: `stack:test-guide` → [references/ai-testing.md](../../test-guide/references/ai-testing.md).
- **Modelo falso no ambiente de avaliação:** [ai-eval-fake.md](ai-eval-fake.md), com a decisão no ADR 0011 do harness (status proposta). Com `AI_FAKE_SCRIPT=<roteiro>`, o `useFactory` do `AiModelsModule` importa o `ai/test` e registra o `MockLanguageModelV4` nos mesmos nomes, com as respostas do roteiro da feature (texto, tool calls, objeto, erro 429/529, atraso). A validação da config derruba o boot quando `AI_FAKE_SCRIPT` vem em `NODE_ENV=production` ou sem `AI_EVAL_ENV=1`, e um teste cobre essa trava. É o que deixa o `sdd:evaluate` verificar o contrato da feature sem provedor nem chave.
- **Tools e agentes:** [ai-tools.md](ai-tools.md). A tool fica em `<feature>.tools.ts` e chama o service; no AI SDK direto ela não passa pelos guards do Nest, então tenant e usuário vêm do `toolsContext` montado pelo service, nunca do input do modelo. Também cobre o erro dentro da tool, o streaming SSE com abort, a conversa no banco a partir de `responseMessages`, a aprovação humana (`toolApproval`), a execução longa em fila (`@nestjs/bullmq`) com chave de idempotência, o MCP e a opção `@nestjs/ai`.
- **Embeddings e busca vetorial:** [ai-embeddings.md](ai-embeddings.md). O modelo de embedding entra no mesmo `customProvider`, em `embeddingModels`, com a dimensão fixa e registrada por nome. Os vetores ficam no Postgres com pgvector (`Unsupported("vector(N)")`, extensão e índice HNSW na migration revisada), com escrita e busca no `<entidade>.sql.ts` por `$queryRaw` parametrizado e o tenant, o modelo e a dimensão no `WHERE`. Modelo e dimensão vão gravados junto do vetor: trocar de modelo é reindexar, sem fallback. A indexação em lote roda por job (`@nestjs/bullmq`), em grupos, idempotente. Também cobre o limite de taxa de saída (limitação registrada), o Drizzle e a opção `@nestjs/ai`.

## 9. Segurança

Vale nos dois caminhos (AI SDK direto e `@nestjs/ai`):

- **Chave só no env** (ou no cofre), lida pelo `ConfigService`. Nunca em código, log, resposta, teste ou commit; `.env.example` com placeholder.
- **Tenant e escopo:** todo dado que entra no prompt vem de uma busca por `id` **e** tenant ou dono (`SKILL.md` §7). O modelo nunca escolhe o tenant: ele vem do usuário autenticado. Em tool, pelo contexto montado pelo service ([ai-tools.md](ai-tools.md) § 1).
- **Sem texto do usuário fora da chamada:** nem log, nem telemetria (§ 5), nem rastreio de erros (§ 6).
- **Saída não confiável:** validada pelo schema e pela regra de negócio; nunca executada, nem renderizada como HTML sem escape.

## 10. Opção: `@nestjs/ai`, com ADR do projeto

O `@nestjs/ai` (`docs.nestjs.com/ai/overview` e `/ai/models`) roda sobre o próprio `ai` 7 e traz o que o § 3 lista como limitação. Está em Experimentar (0.0.x, Nest 12, depende de `@nestjs/resilience`, também em Experimentar). Usar só com as salvaguardas do anel (`qa:deps-update` → `references/adoption.md`): ADR do projeto, versão exata (`"0.0.2"`), `ignore` de minor e patch no bot, uso isolado no módulo `ai/`, testes do comportamento usado e só em feature nova.

Como seria, no mesmo módulo `ai/` (o `AiModule` do pacote substitui o `AiModelsModule` local):

- `AiModule.forRootAsync({ inject: [ConfigService], useFactory })` com `models` por nome (o mesmo `default`/`fast`) e `defaults` (`timeout`, `retry`, `maxSteps`, `maxOutputTokens`, `budget`).
- A feature injeta o `AiService` e chama `this.ai.generateText({ model: "fast", label: "tickets.triage", ... })` ou `generateObject({ schema })`. O `@InjectModel()` entrega o modelo cru e **perde** timeout, fallback, budget e `onUsage`: só com motivo.

O que muda em relação ao AI SDK direto:

| Ponto | AI SDK direto (padrão) | `@nestjs/ai` |
| --- | --- | --- |
| Modelos por nome | `customProvider` no `AiModelsModule` | `models` no `AiModule` do pacote |
| Timeout e retry | `timeout`, `maxRetries` por chamada | `defaults`, por modelo ou por chamada, com backoff e `retry-after` |
| Fallback entre provedores | não tem | `fallback: ['default', 'backup']`, `fallbackIf` |
| Orçamento | não tem | `budget` (`maxTokens`, `maxCost`), `AiBudgetExceededError` |
| Custo | só tokens (`usage`) | `pricing` por modelo, `cost` no resultado |
| Log de uso | middleware no `wrapLanguageModel` | `onUsage` com `label`, modelo, `usage`, `cost`, duração |
| Saída estruturada | `Output.object` + `NoObjectGeneratedError` | `generateObject` + `AiOutputError` (não repetido, sem fallback) |
| Erro do provedor | `APICallError`/`RetryError` → 503 no filtro | `AiModelError` → `@Catch(AiModelError)` com 503 (sem filtro, vira 500) |

Quando o `@nestjs/ai` chegar a Adotar (≥ 1.0 e 6 meses), ele vira o padrão desta referência. A troca fica restrita ao módulo `ai/` e às chamadas nos services: os nomes dos modelos, os rótulos, os prompts e as regras de segurança não mudam.

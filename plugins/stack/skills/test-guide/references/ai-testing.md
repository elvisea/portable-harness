# Testes de feature de IA (filtro do `stack:test-guide`)

Padrão do harness para testar feature que chama LLM com o AI SDK (`ai` 7.x) direto, como em `stack:nestjs` → `references/ai.md`. O service roda de verdade (instruções, `Output.object`, tools, tratamento de erro); só a rede fica de fora, trocada por um modelo falso do `ai/test` injetado nos **mesmos nomes** do `customProvider`.

**Confira a API na versão instalada** (`node_modules/ai/package.json` e a página "Testing" em `https://ai-sdk.dev/docs/ai-sdk-core/testing`, ou o Context7). Os nomes e os comportamentos abaixo foram conferidos na doc e executados contra o `ai` 7.0.183 em 27/11/2026. A especificação do modelo muda de número entre majors (`MockLanguageModelV3` na 6, `V4` na 7).

## 1. Regra

- **Teste e CI nunca chamam o provedor real**, e nenhum teste exige chave de API. Quando a validação da config pede a chave para o app subir (e2e com o `AppModule`), o setup do teste põe um valor fixo e falso (`"test-not-a-key"`), e o override do § 3 garante que ninguém o usa. Chave de verdade em arquivo de teste, no setup ou no workflow de CI dos testes é achado de review.
- **Não mocke o SDK** (`vi.mock("ai")`, `jest.mock("@ai-sdk/anthropic")`, `jest.spyOn` no `generateText`): o teste deixa de exercitar o schema, as instruções, as tools e o tratamento de erro, e quebra a cada versão. Troque o **modelo**, não a função.
- A app no ar para o `sdd:evaluate` usa o mesmo modelo falso, trocado por configuração e travado fora do ambiente de avaliação: `stack:nestjs` → `references/ai-eval-fake.md`.
- Teste com o provedor real, se o time quiser (conferir um prompt contra o modelo), fica **fora da suíte padrão**: arquivo e script próprios (ex.: `*.live-spec.ts` e `pm run test:ai-live`), que só rodam com opt-in explícito (variável como `AI_LIVE=1` mais a chave do dev) e **nunca** na CI. O runner padrão exclui o padrão desse arquivo.

## 2. O que o `ai/test` oferece

| Item | Para quê |
| --- | --- |
| `MockLanguageModelV4` | modelo falso para `generateText` e `streamText`. `doGenerate` (e `doStream`) aceita uma função, um resultado fixo ou uma **lista** (um resultado por chamada, em ordem). Grava o que recebeu em `doGenerateCalls` (e `doStreamCalls`). |
| `MockEmbeddingModelV4` | modelo falso de embedding; grava em `doEmbedCalls`. |
| `mockValues(...v)` | função que devolve um valor por chamada e repete o último. |
| `mockId` | ID incremental. |
| `simulateReadableStream` | stream com `chunks`, `initialDelayInMs` e `chunkDelayInMs`. Importe de `ai`: o export do `ai/test` está deprecated. |

O `ai` 7 é só ESM (`"type": "module"`, sem `require` nos `exports`). Vitest importa direto. Com Jest em CommonJS (o padrão do Nest CLI), confira na doc do runner como carregar ESM de `node_modules`; a receita não foi conferida aqui.

## 3. Injetar o modelo falso

Troque o provider `AI_MODELS` do `AiModelsModule` (`stack:nestjs` → `references/ai.md` § 2) por um `customProvider` com os mocks **nos mesmos nomes** (`default`, `fast`). Sem `fallbackProvider`, nome que falta vira `NoSuchModelError`: o teste acusa nome errado no service. As respostas ficam num helper do módulo `ai/`:

```ts
// src/common/ai/testing/ai-fakes.ts
import { APICallError } from "ai";

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};
export const textReply = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage,
  warnings: [],
});
export const toolCallReply = (toolName: string, input: unknown, toolCallId = "call-1") => ({
  content: [{ type: "tool-call" as const, toolCallId, toolName, input: JSON.stringify(input) }],
  finishReason: { unified: "tool-calls" as const, raw: undefined },
  usage,
  warnings: [],
});
// erro HTTP do provedor; retry-after-ms "0" faz o retry do SDK não esperar backoff (§ 5)
export const providerError = (statusCode: number) =>
  new APICallError({
    message: `provider ${statusCode}`,
    url: "https://provider.test",
    requestBodyValues: {},
    statusCode,
    responseHeaders: { "retry-after-ms": "0" },
  });
```

```ts
// src/modules/tickets/services/triage-ticket.service.spec.ts (trecho, Vitest)
import { Test } from "@nestjs/testing";
import { customProvider } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { AiModelsModule } from "../../../common/ai/ai-models.module";
import { AI_MODELS } from "../../../common/ai/ai.models";
import { textReply } from "../../../common/ai/testing/ai-fakes";
import { TRIAGE_INSTRUCTIONS } from "../tickets.prompts";
import { TriageTicketService } from "./triage-ticket.service";

async function setup(fast: MockLanguageModelV4) {
  const moduleRef = await Test.createTestingModule({ imports: [AiModelsModule], providers: [TriageTicketService] })
    .overrideProvider(AI_MODELS) // o factory real não roda: sem ConfigService e sem chave
    .useValue(customProvider({ languageModels: { default: new MockLanguageModelV4(), fast } }))
    .compile();
  return moduleRef.get(TriageTicketService);
}

it("classifica o ticket com o schema e as instruções da triagem", async () => {
  const fast = new MockLanguageModelV4({ doGenerate: textReply(JSON.stringify({ category: "billing", priority: "high" })) });
  const service = await setup(fast);

  await expect(service.execute({ message: "Cobraram duas vezes" })).resolves.toEqual({ category: "billing", priority: "high" });

  const [call] = fast.doGenerateCalls;
  expect(call.prompt[0]).toEqual({ role: "system", content: TRIAGE_INSTRUCTIONS });
  expect(call.prompt.at(-1)).toMatchObject({ role: "user", content: [{ type: "text", text: "Cobraram duas vezes" }] });
  expect(call.responseFormat).toMatchObject({ type: "json" });
});
```

- No teste do módulo inteiro (ou e2e), importe o módulo da feature e use o mesmo `.overrideProvider(AI_MODELS)`. Num e2e com o `AppModule`, a validação da config ainda pede a chave: valor falso no setup (§ 1).
- O override tira também os middlewares dos nomes (log de uso, `defaultSettingsMiddleware`), então o `maxOutputTokens` por nome não aparece em `doGenerateCalls`. Teste o middleware à parte, com `wrapLanguageModel({ model: new MockLanguageModelV4(...), middleware })`.

## 4. O que conferir no que foi enviado

Cada item de `doGenerateCalls` é o que o provedor receberia:

| Campo | O que provar |
| --- | --- |
| `prompt[0]` (`role: "system"`) | as `instructions` chegam inteiras (persona do tenant, regras) |
| `prompt` com `role: "user"` | o texto do usuário vai na mensagem do usuário, **nunca** dentro do system |
| `responseFormat` | `{ type: "json", schema }` quando a chamada usa `Output.object` |
| `tools` | só as tools liberadas para esse caso (nome e `inputSchema`) |
| `doGenerateCalls.length` | número de passos do loop e de retries |

Asserção no **comportamento**, não na fiação: o que foi enviado (dado do tenant certo, texto do usuário no lugar certo) e o resultado (saída, erro de domínio, resultado da tool). Conferir só que o mock foi chamado é teste de fiação ([fundamentals.md](fundamentals.md)).

## 5. Falhas

| Caso | Modelo falso | O que provar |
| --- | --- | --- |
| 429 ou 529 do provedor | `doGenerate: async () => { throw providerError(429) }` | com os retries do `AI_CALL_DEFAULTS` (`maxRetries: 2`) e `retry-after-ms: "0"`, sai `RetryError` após 3 chamadas, sem esperar; o filtro devolve 503. No teste do service, `RetryError.isInstance(e)` e `e.lastError.statusCode` |
| Erro sem retry | o mesmo erro numa chamada com `maxRetries: 0` | sai o `APICallError` direto, numa chamada só. Use `maxRetries: 0` onde o teste controla a chamada (helper, middleware), para não esperar o backoff padrão (2 s, depois 4 s) |
| Timeout | `doGenerate: ({ abortSignal }) => new Promise((_, reject) => abortSignal?.addEventListener("abort", () => reject(abortSignal.reason)))` | com `timeout: 20` na chamada, sai um erro com `name` `TimeoutError` em ~20 ms, sem retry; o filtro devolve 503 |
| Timeout no service | `doGenerate: async () => { throw new DOMException("timeout", "TimeoutError") }` | o `timeout` do `AI_CALL_DEFAULTS` (30 s) não baixa no teste; o mock lança o erro que o SDK propagaria e o teste prova que ele sai do service sem virar outro erro (o 503 fica no teste do filtro) |
| Saída inválida | `textReply("não é json")` ou JSON fora do schema | `NoObjectGeneratedError` vira a exceção de domínio da feature no service (`references/ai.md` § 4), e o log não leva o `text` |

O 503 se prova no teste do filtro (com `APICallError`, `RetryError` e `TimeoutError` construídos) ou num e2e com o filtro registrado como no app. Timeout com fake timers do runner não foi conferido: use o timer real com valor baixo.

## 6. Tools

- **Lógica da tool:** chame o `execute` com o contexto, sem modelo: `await lookupOrder.execute!({ orderId: "o1" }, { toolCallId: "t1", messages: [], context: { tenantId: "t1", userId: "u1" } })`. Prove o filtro por tenant (pedido de outro tenant não volta) e a validação.
- **Loop de várias etapas:** `doGenerate` com uma lista, `[toolCallReply("lookupOrder", { orderId: "o1" }), textReply("Pedido enviado.")]`. Confira `result.steps[0].toolResults`, a segunda chamada com a mensagem `role: "tool"` em `doGenerateCalls[1].prompt` e o `stopWhen` (o loop para no limite).
- **Contexto da chamada:** a chamada passa `toolsContext: { lookupOrder: { tenantId, userId } }`, montado pelo service a partir do usuário autenticado. Prove que o `inputSchema` em `doGenerateCalls[0].tools` não tem `tenantId` nem `userId`, e que um `orderId` de outro tenant, mandado pelo modelo falso, não volta.
- **Erro da tool:** o modelo recebe o texto do erro do `execute` (`output: { type: "error-text" }` na mensagem `role: "tool"` de `doGenerateCalls[1].prompt`). Com o `execute` lançando um erro interno, prove que esse texto é o genérico, sem a mensagem original.
- **Aprovação:** com `toolApproval: { refundOrder: "user-approval" }`, a primeira chamada devolve `tool-approval-request` e o `execute` não roda. Acrescente o `tool-approval-response` às mensagens, chame de novo e prove que a tool roda (ou, negada, que não roda). Teste também a rota de decisão: aprovação de outro tenant e segunda resposta ao mesmo pendente.
- Padrão de tools e agentes: `stack:nestjs` → `references/ai-tools.md`.

## 7. Streaming

`doStream: async () => ({ stream: simulateReadableStream({ chunks }) })`, com as partes `text-start`, `text-delta`, `text-end` e `finish` (com `finishReason` e `usage`), como na página "Testing" da doc. Com `initialDelayInMs`/`chunkDelayInMs` dá para provar cancelamento e o log de uso do `wrapStream`.

## 8. Embeddings

Padrão de embeddings e busca vetorial: `stack:nestjs` → `references/ai-embeddings.md`. O `MockEmbeddingModelV4` entra no `customProvider` em `embeddingModels`, no mesmo nome (`default`), pelo mesmo `overrideProvider(AI_MODELS)` do § 3:

```ts
// src/common/ai/testing/ai-fakes.ts (acréscimo)
import { MockEmbeddingModelV4 } from "ai/test";

// vetor determinístico na dimensão registrada: o teste não depende do provedor
export const fakeEmbeddingModel = (dimensions: number, maxEmbeddingsPerCall = 2048) =>
  new MockEmbeddingModelV4({
    maxEmbeddingsPerCall,
    doEmbed: async ({ values }) => ({
      embeddings: values.map((_, i) => Array.from({ length: dimensions }, (_, d) => (d === i % dimensions ? 1 : 0))),
      usage: { tokens: values.length },
      warnings: [],
    }),
  });
```

```ts
// no setup do teste do job ou do service
const embedding = fakeEmbeddingModel(EMBEDDING_MODELS.default.dimensions);
moduleBuilder.overrideProvider(AI_MODELS).useValue(customProvider({ languageModels: { /* ... */ }, embeddingModels: { default: embedding } }));
```

| O que provar | Como |
| --- | --- |
| Os textos enviados | `embedding.doEmbedCalls[i].values` tem os chunks da aplicação, na ordem |
| Divisão do SDK | com `maxEmbeddingsPerCall` baixo (ex.: 2) e 5 valores, `doEmbedCalls.length` é 3 e o resultado volta na ordem dos valores |
| Idempotência do job | com o repository devolvendo os hashes já gravados, a segunda execução não chama o modelo (`doEmbedCalls` não cresce) e não regrava |
| Job de versão velha | com o `lockVersion` devolvendo outra versão (ou `null`, documento removido), o job devolve `"stale"` e não grava |
| Modelo e dimensão gravados | o repository recebe o `embeddingTag("default")` do registro, nunca um valor da feature |
| Erro do provedor | `doEmbed: async () => { throw providerError(429) }`: com o `maxRetries: 2` do `AI_EMBED_DEFAULTS` e o `retry-after-ms: "0"` do helper, sai `RetryError` após 3 chamadas, sem esperar (conferido); o job falha com o erro limpo do `toEmbeddingJobError` (mensagem só com rótulo e status, sem o texto) e sem gravar o grupo; um 400 sai como `UnrecoverableError`; na busca, o filtro devolve 503 |

- O override tira os middlewares do nome, como no § 3: o `providerOptions` da dimensão e o log de uso não aparecem em `doEmbedCalls`. Teste-os à parte, com `wrapEmbeddingModel({ model: fakeEmbeddingModel(3), middleware })`, e confira `doEmbedCalls[0].providerOptions` (conferido: chega `{ openai: { dimensions } }`).
- **Query vetorial no banco real de teste:** o repository é coberto contra o banco do e2e (`stack:nestjs` → `references/architecture.md` § 8), com `migrate deploy` (a migration cria a extensão e o índice) e uma imagem do Postgres com pgvector. Sem provedor: grave vetores fixos de um-quente (`[1,0,0,…]` na dimensão da coluna) pelo próprio repository e prove o filtro por tenant (o vetor idêntico de outro tenant não volta), a exclusão de linha de outro modelo ou dimensão, que chunk de documento removido por soft delete não volta, o escopo (`own` só traz o do dono, `none` não traz nada), a ordem por distância e o `LIMIT`. Banco sem a extensão falha na migration, e o teste acusa a imagem errada.

## 9. Opção: `@nestjs/ai`

Projeto com o `@nestjs/ai` (ADR do projeto, `references/ai.md` § 10) usa o `@nestjs/ai/testing` (`docs.nestjs.com/ai/testing`, conferida em 27/11/2026; o pacote é 0.0.x, então confira os nomes na versão instalada):

| AI SDK direto (padrão) | `@nestjs/ai` |
| --- | --- |
| `MockLanguageModelV4` | `FakeModel` (respostas em ordem) |
| `overrideProvider(AI_MODELS)` + `customProvider` | `overrideModels(Test.createTestingModule(...), { default: model })` |
| `doGenerateCalls[i].prompt` | `model.lastCall?.instructions`, `lastCall?.lastUserMessage` |
| `result.steps[i].toolResults` | `call.toolResults` |
| `providerError(429)` do helper (§ 3) | `providerError(529)` do pacote |
| `retry-after-ms: "0"` ou `maxRetries: 0` | `defaults.retry.backoff: { delay: 0 }` |
| `execute` da tool com `context` | `callTool(moduleRef, nome, args, { caller })` |
| `MockEmbeddingModelV4` | `FakeEmbeddingModel` + `overrideEmbeddingModels` |
| sem equivalente | `ManualWorkflowClock` + `worker.drain()` (`@nestjs/workflows`) |

## 10. No `.harness/testing.md`

Só se o projeto tem feature de IA: `ai`, `@ai-sdk/*`, `@nestjs/ai` ou o SDK de um provedor no `package.json`, ou um módulo `ai/` em `src`. Valem as regras do `SKILL.md`: o que os testes já fazem entra com o caminho real; o que este arquivo recomenda e o projeto ainda não usa entra como **Proposta**. Os caminhos dos §§ 3 a 6 são ilustrativos e nunca vão para o guia como se fossem do projeto.

- § 5 "Sistemas externos": linha "Provedor de IA" com o que os testes fazem hoje (modelo falso, mock do SDK, provedor real) e como a CI provê; o modelo falso injetado, se ainda não é o padrão, como Proposta.
- § 6 "Não faça": mock do SDK ou do `generateText`, teste que exige chave.
- § 8 "Checklist ao implementar": chamada nova ao modelo → teste do service com o modelo falso (enviado + saída), um caso de erro do provedor e um de saída inválida; tool nova → teste do `execute` com o tenant; tool sensível → teste da aprovação.
- Projeto que hoje mocka o SDK ou chama o provedor nos testes: divergência em "A decidir", com a migração como proposta.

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
import { customProvider, wrapLanguageModel } from "ai";
import { usageLogMiddleware } from "./usage-log.middleware";

export function createAiModels(apiKey: string) {
  const anthropic = createAnthropic({ apiKey });
  const named = (id: string) => wrapLanguageModel({ model: anthropic(id), middleware: usageLogMiddleware });
  return customProvider({
    languageModels: {
      default: named("claude-sonnet-5-5"), // exemplo
      fast: named("claude-haiku-5-5"), // exemplo
    },
    // sem fallbackProvider: nome fora da lista falha, em vez de cair num modelo qualquer
  });
}
export type AiModels = ReturnType<typeof createAiModels>;
export const AI_MODELS = Symbol("AI_MODELS");
```

```ts
// src/common/ai/ai.module.ts
@Module({
  providers: [
    {
      provide: AI_MODELS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => createAiModels(config.getOrThrow<string>("ANTHROPIC_API_KEY")),
    },
  ],
  exports: [AI_MODELS],
})
export class AiModule {}
```

- A chave vem do `ConfigService` com `getOrThrow` e entra no schema validado da config (`SKILL.md` §5): sem ela, o app não sobe. `ANTHROPIC_API_KEY=` (ou a do provedor) vai no `.env.example`. Nunca `process.env` na feature.
- O provider é um valor de fábrica, sem classe para injetar: por isso o token `AI_MODELS` com `@Inject(AI_MODELS)` no service. O token do `SKILL.md` §2 é para repository com mais de uma implementação; este caso é outro, e o token continua sendo um só, no módulo `ai/`. Em teste, troque-o por `overrideProvider(AI_MODELS)`.
- Modelos de mais de um provedor cabem no mesmo `customProvider` (`default` num, `fast` noutro). O `createProviderRegistry` serve quando o projeto quer o provedor no nome (`anthropic:fast`); o padrão é o nome sem provedor.
- Configuração padrão por nome (como `maxOutputTokens` ou `providerOptions` do modelo) vai no `defaultSettingsMiddleware`, também por `wrapLanguageModel`. Doc: "Provider & Model Management" e `customProvider`.
- O ID do modelo pode vir da config (`AI_MODEL_DEFAULT`), se o projeto quiser trocar sem deploy. Pela mesma regra, validado na inicialização.

## 3. Políticas: as do AI SDK

Toda chamada (`generateText`, `streamText`) define as políticas de forma explícita. Para não repetir, o módulo `ai/` exporta uma constante, não um wrapper:

```ts
// src/common/ai/ai.defaults.ts
export const AI_CALL_DEFAULTS = { timeout: 30_000, maxRetries: 2, maxOutputTokens: 1_024 } as const;
```

| Política | No AI SDK | Nota |
| --- | --- | --- |
| Timeout | `timeout` (ms) ou `abortSignal` | `abortSignal` também cancela quando o cliente desconecta (stream). |
| Retry | `maxRetries` (padrão 2) | Cobre a chamada à API (erro que o provedor marca como repetível). Saída inválida não é repetida. |
| Limite de passos | `stopWhen: isStepCount(n)` | Obrigatório com tools. Na 6 era `stepCountIs`. |
| Tamanho da resposta | `maxOutputTokens` | Por chamada ou por nome, no `defaultSettingsMiddleware`. |
| Log de uso | middleware no `wrapLanguageModel` (§ 5) | Um lugar só, para todos os nomes. |
| Custo | `result.usage` (tokens) | O SDK não calcula o preço (§ 5). |

**Limitações** (o que o AI SDK não traz e o `@nestjs/ai` traz): orçamento por chamada (`budget` com `maxTokens` e `maxCost`), **fallback** entre modelos ou provedores depois dos retries, preço por modelo com `cost` no resultado, evento `onUsage` com rótulo e circuit breaker. Precisar de um deles é motivo para o ADR do `@nestjs/ai` (§ 10). Fazer à mão (um `try` que troca de modelo, um contador de gasto) também exige ADR do projeto: é a camada própria que a ordem de decisão evita.

## 4. Saída estruturada

`generateObject` está deprecated desde a 6. Use `generateText` com `output: Output.object({ schema })` e leia `result.output`. O schema é Zod (peer do `ai`) e fica num arquivo da feature, ao lado do prompt.

```ts
const { output, usage } = await generateText({
  ...AI_CALL_DEFAULTS,
  model: this.models.languageModel("fast"),
  output: Output.object({ schema: ticketTriageSchema }),
  instructions: TRIAGE_INSTRUCTIONS,
  prompt: input.message,
  telemetry: { functionId: "tickets.triage", recordInputs: false, recordOutputs: false },
});
```

- Saída que não é JSON ou não bate com o schema: `NoObjectGeneratedError` (`NoObjectGeneratedError.isInstance(e)`). Ele traz `text`, `finishReason` e `usage`. Trate no service: logue `finishReason` e `usage`, **nunca o `text`** (pode repetir o que o usuário escreveu), e lance uma exceção de domínio da feature, que o filtro mapeia (§ 6).
- Último passo que termina em chamada de tool, sem saída: `NoOutputGeneratedError` ao ler `result.output`. Mesmo tratamento.
- A saída do modelo é dado não confiável: o schema valida a forma, e a regra de negócio confere o conteúdo (valor fora do domínio, ID de outro tenant).

## 5. Custo e observabilidade

- **Rótulo:** toda chamada leva `telemetry.functionId` no formato `<feature>.<ação>`. Ele agrupa a telemetria por caso de uso.
- **Sem texto do usuário:** `recordInputs: false` e `recordOutputs: false` na `telemetry` (o padrão grava prompt e resposta nos spans). Nenhum log leva prompt, mensagem ou resposta.
- **Uso:** `result.usage` (`inputTokens`, `outputTokens`, `totalTokens`, e os de cache e raciocínio quando o provedor informa). Na 7, `usage` soma todos os passos; `finalStep.usage` é só o último; `totalUsage` está deprecated.
- **Log por chamada ao modelo:** um middleware (`wrapGenerate`, e `wrapStream` se houver stream) aplicado aos nomes no `ai.models.ts`. Ele loga modelo, `usage`, `finishReason` e duração, sem `params.prompt` nem o conteúdo. Forma e tipos na página "Language Model Middleware" da doc.

```ts
// src/common/ai/usage-log.middleware.ts (esboço; confira os tipos da versão instalada)
const logger = new Logger("Ai");
export const usageLogMiddleware: LanguageModelV4Middleware = {
  specificationVersion: "v4",
  wrapGenerate: async ({ doGenerate, model }) => {
    const started = Date.now();
    const result = await doGenerate();
    logger.log({ model: model.modelId, usage: result.usage, finishReason: result.finishReason, ms: Date.now() - started });
    return result;
  },
};
```

- **Custo em dinheiro:** o AI SDK não calcula. Os tokens no log bastam para a ferramenta de observabilidade calcular. Calcular no app (tabela de preço, limite de gasto) é o `pricing` e o `budget` do `@nestjs/ai`: motivo de ADR (§ 3).

## 6. Erros

- Falha do provedor (`APICallError`: rede, 429, 5xx, chave inválida) e retries esgotados (`RetryError`) viram **503** com mensagem própria ("Assistente indisponível no momento"), no mesmo filtro que mapeia domínio → HTTP (`SKILL.md` §4). Use `APICallError.isInstance(e) || RetryError.isInstance(e)`, como a doc recomenda, em vez de `instanceof` ou `@Catch(APICallError)`: o guard funciona mesmo com duas versões do pacote carregadas.
- A exceção de domínio da saída inválida (§ 4) também vira 503, ou o código que o projeto definir no catálogo de erros.
- **Nunca logue nem mande ao rastreio de erros o objeto de erro inteiro:** o `APICallError` traz `requestBodyValues` (o prompt enviado) e `responseBody`. Logue `statusCode`, `isRetryable` e o rótulo. O `scrubEvent` de [error-tracking.md](error-tracking.md) limpa a request HTTP, não os campos da exceção: no filtro, mande ao rastreio de erros um erro novo só com esses três dados (ex.: `new Error("AI provider unavailable")` com `statusCode` e o rótulo como contexto), nunca o `APICallError` original, e cubra isso no teste do filtro.

## 7. Camadas

- A chamada ao modelo fica no **service** do caso de uso (ou num service de IA da feature, chamado por ele), nunca no controller. O controller continua fino (`SKILL.md` §2).
- Prompt, instruções e schema de saída ficam em `<feature>.prompts.ts` (ex.: `src/modules/tickets/tickets.prompts.ts`), como constantes ou funções puras que montam o texto. Nada de prompt literal no meio do service.
- **Persona por tenant é dado**, não código: vem do banco pelo repository e entra como parâmetro da função do prompt. Um `if (tenant === ...)` no prompt é o anti-padrão.
- O texto do usuário vai na mensagem do usuário (`prompt` ou `messages`), nunca concatenado nas `instructions`. Na 7, mensagem de sistema dentro de `prompt` ou `messages` é rejeitada por padrão: não ligue `allowSystemInMessages` com conteúdo vindo do usuário.
- Rota que chama modelo é endpoint caro: rate limit com `@nestjs/throttler` (`SKILL.md` §7).

## 8. Seções reservadas

- **Testes:** a definir na #293.
- **Tools e agentes:** a definir na #294.
- **Embeddings:** a definir na #295.

Até lá, tool, agente ou embedding numa feature segue o § 3 (limite de passos explícito), o § 9 (tenant e escopo em toda tool e em toda busca) e a seção "Framework primeiro" do `SKILL.md`: a solução vem da doc do AI SDK, e um desvio dela (ou uma camada própria) exige ADR do projeto ou a `spec.md` § 8. Com usuário presente, pergunte antes.

## 9. Segurança

Vale nos dois caminhos (AI SDK direto e `@nestjs/ai`):

- **Chave só no env** (ou no cofre), lida pelo `ConfigService`. Nunca em código, log, resposta, teste ou commit; `.env.example` com placeholder.
- **Tenant e escopo:** todo dado que entra no prompt vem de uma busca por `id` **e** tenant ou dono (`SKILL.md` §7). O modelo nunca escolhe o tenant: ele vem do usuário autenticado.
- **Sem texto do usuário fora da chamada:** nem log, nem telemetria (§ 5), nem rastreio de erros (§ 6).
- **Saída não confiável:** validada pelo schema e pela regra de negócio; nunca executada, nem renderizada como HTML sem escape.

## 10. Opção: `@nestjs/ai`, com ADR do projeto

O `@nestjs/ai` (`docs.nestjs.com/ai/overview` e `/ai/models`) roda sobre o próprio `ai` 7 e traz o que o § 3 lista como limitação. Está em Experimentar (0.0.x, Nest 12, depende de `@nestjs/resilience`, também em Experimentar). Usar só com as salvaguardas do anel (`qa:deps-update` → `references/adoption.md`): ADR do projeto, versão exata (`"0.0.2"`), `ignore` de minor e patch no bot, uso isolado no módulo `ai/`, testes do comportamento usado e só em feature nova.

Como seria, no mesmo módulo `ai/`:

- `AiModule.forRootAsync({ inject: [ConfigService], useFactory })` com `models` por nome (o mesmo `default`/`fast`) e `defaults` (`timeout`, `retry`, `maxSteps`, `maxOutputTokens`, `budget`).
- A feature injeta o `AiService` e chama `this.ai.generateText({ model: "fast", label: "tickets.triage", ... })` ou `generateObject({ schema })`. O `@InjectModel()` entrega o modelo cru e **perde** timeout, fallback, budget e `onUsage`: só com motivo.

O que muda em relação ao AI SDK direto:

| Ponto | AI SDK direto (padrão) | `@nestjs/ai` |
| --- | --- | --- |
| Modelos por nome | `customProvider` num provider de fábrica | `models` no `AiModule` |
| Timeout e retry | `timeout`, `maxRetries` por chamada | `defaults`, por modelo ou por chamada, com backoff e `retry-after` |
| Fallback entre provedores | não tem | `fallback: ['default', 'backup']`, `fallbackIf` |
| Orçamento | não tem | `budget` (`maxTokens`, `maxCost`), `AiBudgetExceededError` |
| Custo | só tokens (`usage`) | `pricing` por modelo, `cost` no resultado |
| Log de uso | middleware no `wrapLanguageModel` | `onUsage` com `label`, modelo, `usage`, `cost`, duração |
| Saída estruturada | `Output.object` + `NoObjectGeneratedError` | `generateObject` + `AiOutputError` (não repetido, sem fallback) |
| Erro do provedor | `APICallError`/`RetryError` → 503 no filtro | `AiModelError` → `@Catch(AiModelError)` com 503 (sem filtro, vira 500) |

Quando o `@nestjs/ai` chegar a Adotar (≥ 1.0 e 6 meses), ele vira o padrão desta referência. A troca fica restrita ao módulo `ai/` e às chamadas nos services: os nomes dos modelos, os rótulos, os prompts e as regras de segurança não mudam.

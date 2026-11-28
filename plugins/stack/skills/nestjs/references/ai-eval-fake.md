# Modelo falso no ambiente de avaliação

Como a app sobe com o modelo falso do AI SDK para o `sdd:evaluate` verificar o contrato de uma feature de IA sem chamar o provedor. Decisão e alternativas: ADR 0011 do harness (`docs/adr/0011-modelo-falso-no-ambiente-de-avaliacao.md`, status proposta). Base: o módulo `ai/` de [ai.md](ai.md) § 2 e o modelo falso dos testes (`stack:test-guide` → [references/ai-testing.md](../../test-guide/references/ai-testing.md) § 3).

**Confira na versão instalada.** Conferido em 27/11/2026 contra o `ai` 7.0.184, num `node` comum (Node 24), fora de runner de teste: o `ai/test` importa só `@ai-sdk/provider` e `@ai-sdk/provider-utils`; o `MockLanguageModelV4` roda num `customProvider`; o passo sem estado (abaixo) cobre o fluxo de aprovação; o 429 com `retry-after-ms: "0"` sai como `RetryError` depois de 3 chamadas. O `ai/test` também carregou por `require` de CommonJS (build do Nest CLI). Em Node 22, isso exige ≥ 22.12, o que não foi conferido. Os trechos abaixo são esboço: os tipos não passaram pelo `tsc`.

## 1. Regra

- **Mesmos nomes, outro provider:** com `AI_FAKE_SCRIPT` definido, o `AiModelsModule` registra um `customProvider` de `MockLanguageModelV4` nos mesmos nomes do `createAiModels` (`default`, `fast` e os de embedding). O service, as tools, o filtro de erro e o banco rodam de verdade; só a resposta do modelo vem do roteiro.
- **Trava de produção:** `AI_FAKE_SCRIPT` só é aceito com `AI_EVAL_ENV=1` **e** `NODE_ENV` diferente de `production`. Fora disso, a validação da config derruba o boot. Nunca o contrário (o fake ligado por padrão e desligado em produção).
- **Import condicional:** o `ai/test` só é carregado depois da trava, dentro do caminho falso.
- **Boot visível:** o caminho falso loga `AI fake models active` com o caminho do roteiro, nunca o conteúdo. O `evaluator` confere essa linha.
- **Sem regra, sem resposta:** mensagem que nenhuma regra do roteiro casa lança um erro interno (500). Uma resposta padrão esconderia a chamada que o contrato não previu. O filtro de erro loga o `name` e a `message` desse erro (`AI fake: no rule for model …`, sem o texto do usuário), para o `evaluator` achar a causa no log.
- O `.env.example` traz `AI_FAKE_SCRIPT=` e `AI_EVAL_ENV=` vazios, com um comentário que remete a este arquivo.

## 2. Config e trava

No schema validado da config (`SKILL.md` §5). Exemplo com Zod; com Joi, a mesma regra num `.custom()`:

```ts
// src/config/env.schema.ts (trecho)
// o .env copiado do .env.example traz AI_FAKE_SCRIPT= e AI_EVAL_ENV= vazios: o dotenv entrega "", que vale como ausente
const blankToUndefined = (v: unknown) => (v === "" ? undefined : v);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    ANTHROPIC_API_KEY: z.string().min(1), // com o fake, um valor falso fixo no env da avaliação
    AI_EVAL_ENV: z.preprocess(blankToUndefined, z.literal("1").optional()),
    AI_FAKE_SCRIPT: z.preprocess(blankToUndefined, z.string().min(1).optional()),
  })
  .refine((env) => !env.AI_FAKE_SCRIPT || (env.AI_EVAL_ENV === "1" && env.NODE_ENV !== "production"), {
    message: "AI_FAKE_SCRIPT exige AI_EVAL_ENV=1 e NODE_ENV diferente de production",
    path: ["AI_FAKE_SCRIPT"],
  });
```

- O `validate` do `ConfigModule` devolve o resultado do `parse`, para o `ConfigService` ler os valores já normalizados (o vazio como `undefined`).
- **Teste obrigatório da trava** (unitário do schema): `AI_FAKE_SCRIPT` com `NODE_ENV=production` falha; sem `AI_EVAL_ENV=1` falha; `AI_FAKE_SCRIPT=""` e `AI_EVAL_ENV=""` (o `.env.example` copiado) sobem normal, com o provedor real; sem `AI_FAKE_SCRIPT`, passa como antes.
- **O deploy define `NODE_ENV=production` explicitamente.** O `NODE_ENV` tem `.default("development")`: um deploy sem a variável cai em `development`, e a trava passa a depender só do `AI_EVAL_ENV`. Confira o `NODE_ENV` no Dockerfile, no manifesto ou na plataforma de deploy.
- A chave do provedor continua exigida. No ambiente de avaliação, ela recebe um valor falso fixo (`"eval-not-a-key"`), como no e2e (`ai-testing.md` § 1), e o fake garante que ninguém a usa.

## 3. O módulo

```ts
// src/common/ai/ai-models.module.ts (o useFactory de ai.md § 2 ganha o desvio)
useFactory: async (config: ConfigService) => {
  const script = config.get<string>("AI_FAKE_SCRIPT");
  if (script) {
    // defesa em profundidade: repete a trava do § 2, para o fake não depender só do schema
    if (config.get<string>("NODE_ENV") === "production" || config.get<string>("AI_EVAL_ENV") !== "1") {
      throw new Error("AI_FAKE_SCRIPT exige AI_EVAL_ENV=1 e NODE_ENV diferente de production");
    }
    const { createFakeAiModels } = await import("./ai-fake-models"); // ai/test só entra aqui
    return createFakeAiModels(script);
  }
  return createAiModels(config.getOrThrow<string>("ANTHROPIC_API_KEY"));
},
```

```ts
// src/common/ai/ai-fake-models.ts (esboço)
import { readFileSync } from "node:fs";
import { Logger } from "@nestjs/common";
import { customProvider } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { providerError, textReply } from "./testing/ai-fakes"; // os helpers dos testes (ai-testing.md § 3)
import type { AiModels } from "./ai.models";

type Step =
  | { text: string; delayMs?: number }
  | { object: unknown; delayMs?: number }
  | { toolCalls: { toolName: string; input: unknown }[]; delayMs?: number }
  | { error: number; delayMs?: number };
type Rule = { when: string; steps: Step[] };
type Script = { version: 1; models: Record<string, Rule[]> };

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason); });
  });

function reply(step: Step) {
  if ("error" in step) throw providerError(step.error); // APICallError com retry-after-ms "0"
  if ("text" in step) return textReply(step.text);
  if ("object" in step) return textReply(JSON.stringify(step.object)); // Output.object valida contra o schema
  return {
    ...textReply(""), // usage e warnings do helper
    content: step.toolCalls.map((c, i) => ({ type: "tool-call" as const, toolCallId: `fake-${i}`, toolName: c.toolName, input: JSON.stringify(c.input) })),
    finishReason: { unified: "tool-calls" as const, raw: undefined },
  };
}

function fakeModel(name: string, rules: Rule[]) {
  return new MockLanguageModelV4({
    doGenerate: async ({ prompt, abortSignal }) => {
      const lastUser = prompt.findLastIndex((m) => m.role === "user");
      const user = lastUser < 0 ? "" : prompt[lastUser].content.map((p) => ("text" in p ? p.text : "")).join("");
      // passo = respostas do assistente depois da última mensagem do usuário: sem estado entre requisições
      const step = prompt.slice(lastUser + 1).filter((m) => m.role === "assistant").length;
      const s = rules.find((r) => user.includes(r.when))?.steps[step];
      if (!s) throw new Error(`AI fake: no rule for model ${name}, step ${step}`); // vira 500, sem o texto
      if (s.delayMs) await wait(s.delayMs, abortSignal);
      return reply(s);
    },
  });
}

export function createFakeAiModels(path: string): AiModels {
  const script = JSON.parse(readFileSync(path, "utf8")) as Script;
  new Logger("Ai").warn({ msg: "AI fake models active", script: path });
  return customProvider({
    languageModels: { default: fakeModel("default", script.models.default ?? []), fast: fakeModel("fast", script.models.fast ?? []) },
    // embeddingModels: { default: fakeEmbeddingModel(EMBEDDING_MODELS.default.dimensions) } (ai-testing.md § 8), se houver
  }) as unknown as AiModels; // mesmos nomes do createAiModels: o tipo das chaves é o mesmo
}
```

- Os nomes do fake são os mesmos do `createAiModels`. Nome a mais ou a menos é bug que o `NoSuchModelError` acusa na primeira chamada.
- O `retry` do SDK repete a mesma chamada, então o mesmo passo devolve o mesmo erro: 429 ou 529 sai como `RetryError` depois de `maxRetries + 1` chamadas, e o filtro devolve 503 ([ai.md](ai.md) § 6).
- `delayMs` maior que o `timeout` do `AI_CALL_DEFAULTS` prova o tempo esgotado (503). O `wait` respeita o `abortSignal`.
- **Streaming:** para rota com `streamText`, acrescente `doStream`, que transforma o mesmo passo em partes (`text-start`, `text-delta`, `text-end`, `tool-call`, `finish`) com `simulateReadableStream` do `ai` (`ai-testing.md` § 7). Não conferido aqui.
- **Embeddings:** o `fakeEmbeddingModel` de `ai-testing.md` § 8, na dimensão registrada, sem roteiro. A busca devolve o que o seed gravou com vetores fixos.

## 4. O roteiro

JSON versionado no caminho de fixtures do projeto. Sem convenção, use `test/fixtures/ai/<id>-<slug>.json`. Ele entra nos Pré-requisitos do contrato como fixture. Por nome de modelo, uma lista de regras; `when` é um trecho literal da última mensagem do usuário, e `steps` são as respostas em ordem:

```json
{
  "version": 1,
  "models": {
    "default": [
      { "when": "status do pedido o-100", "steps": [{ "toolCalls": [{ "toolName": "lookupOrder", "input": { "orderId": "o-100" } }] }, { "text": "Seu pedido está a caminho." }] },
      { "when": "pedido o-900", "steps": [{ "toolCalls": [{ "toolName": "lookupOrder", "input": { "orderId": "o-900" } }] }, { "text": "Não encontrei esse pedido." }] },
      { "when": "reembolsa o pedido o-100", "steps": [{ "toolCalls": [{ "toolName": "refundOrder", "input": { "orderId": "o-100" } }] }, { "text": "Reembolso registrado." }] },
      { "when": "provedor fora", "steps": [{ "error": 529 }] },
      { "when": "resposta lenta", "steps": [{ "delayMs": 60000, "text": "tarde demais" }] }
    ],
    "fast": [
      { "when": "Cobraram duas vezes", "steps": [{ "object": { "category": "billing", "priority": "high" } }] },
      { "when": "saída inválida", "steps": [{ "text": "não é json" }] }
    ]
  }
}
```

- **Uma regra por item do contrato**, com um `when` que só a mensagem daquele item contém. A ordem dos itens não importa, e nenhuma regra depende de outra.
- O `o-900` do exemplo é o pedido de outro tenant no seed: o fake pede a tool com ele, e o contrato prova que a tool não devolve o pedido. Quem recusa é o service, não o roteiro.
- Na aprovação, o primeiro passo vira o pedido de aprovação, e a tool não roda. Depois da decisão, a continuação chega com uma mensagem do assistente a mais e recebe o passo seguinte.
- O roteiro fixa o que o modelo **pede** (tool, argumentos, objeto, erro). O que a app faz com isso é o que o contrato verifica. O texto final do roteiro só aparece na resposta, e o item que o confere cita a regra.
- Prompt mudou e o fluxo de tools mudou junto: o roteiro muda no mesmo commit. O roteiro nunca leva dado real de cliente.

## 5. No ambiente de avaliação

- Quem sobe a app para avaliar define `AI_EVAL_ENV=1`, `AI_FAKE_SCRIPT=<roteiro>`, `NODE_ENV=development` e a chave falsa, no comando (`AI_EVAL_ENV=1 AI_FAKE_SCRIPT=test/fixtures/ai/F07-assistente.json pm run dev`) ou no env do worktree. O contrato declara essas chaves em **Configuração**.
- Item `[provedor-real]` (opcional, `sdd:spec` → `references/contract-rules.md` § Feature de IA) roda numa instância sem `AI_FAKE_SCRIPT`, com a chave real que já está no ambiente de quem avalia. Sem chave, o item fica `SKIPPED`.
- O e2e pode reaproveitar o roteiro, com `AI_EVAL_ENV=1` só no job de teste. O ambiente de deploy nunca define essas duas variáveis.

# Tools e agentes de IA no NestJS

Padrão do harness para dar tools a um LLM no backend Nest: o **AI SDK** (`ai` 7.x) direto, sobre o módulo `ai/` de [ai.md](ai.md) (`AiModelsModule`, `AI_MODELS`, `AI_CALL_DEFAULTS`, tabela de erros e log sem prompt). O `@nestjs/ai`, o `@nestjs/workflows` e o `@nestjs/mcp` estão em Experimentar e ficam como opção com ADR do projeto ([§ 8](#8-opção-nestjsai-com-adr-do-projeto)).

**Confira a API na versão instalada.** O `ai` traz a doc dentro do pacote (`node_modules/ai/docs/`, as mesmas páginas de `https://ai-sdk.dev/docs`). Os nomes abaixo foram conferidos nessa doc e executados contra o `ai` 7.0.183 em 27/11/2026: contexto da tool, `activeTools`, aprovação e o texto de erro que chega ao modelo. O que não foi executado está marcado. IDs, nomes de feature e caminhos são exemplo.

## 1. A regra: a tool não passa pelos guards

No AI SDK direto, quem chama o `execute` da tool é o SDK, fora do pipeline do Nest: nenhum guard, interceptor, pipe ou filtro roda. O modelo escolhe a tool e os argumentos, e o texto do usuário pode induzir essa escolha (prompt injection). Por isso:

- **Tenant e usuário vêm do contexto da tool**, nunca do input do modelo. A tool declara `contextSchema`, e a chamada passa `toolsContext`, montado pelo service a partir do usuário autenticado da request (ou do payload do job, gravado quando a request autenticada o criou). Cada tool recebe só o próprio `context`.
- **Nenhum `tenantId`, `userId`, papel ou escopo no `inputSchema`.** O input é só o que o modelo pode escolher: o número do pedido, o texto da busca.
- **A tool chama o service, nunca o repository.** A busca é sempre por id **e** tenant (`SKILL.md` §7), e a checagem de permissão ou de escopo da tool sensível fica dentro do service, a mesma que a rota usa.
- **A chamada lista só as tools necessárias** em `tools`. Para variar por passo, `activeTools` (ou o `activeTools` que o `prepareStep` devolve) restringe o que vai ao modelo.
- Sem o `toolsContext` exigido pelo `contextSchema`, a chamada falha com `TypeValidationError` antes do `execute`: o padrão falha fechado.
- O contexto não vai para a telemetria, salvo o que `telemetry.includeToolsContext` liberar. Não libere tenant nem usuário.

## 2. Onde fica: `<feature>.tools.ts`

Um provider da feature monta as tools e injeta os services. Uma função por tool, para a chamada escolher só as que precisa:

```ts
// src/modules/orders/orders.tools.ts
import { Injectable } from "@nestjs/common";
import { tool } from "ai";
import { z } from "zod";
import { GetOrderService } from "./services/get-order.service";
import { RefundOrderService } from "./services/refund-order.service";
import { runTool } from "../../common/ai/run-tool";

// tenant e usuário vêm do service (request autenticada ou job), nunca do modelo
export const orderToolContext = z.object({ tenantId: z.string(), userId: z.string() });

@Injectable()
export class OrdersTools {
  constructor(
    private readonly getOrder: GetOrderService,
    private readonly refunds: RefundOrderService,
  ) {}

  lookupOrder() {
    return tool({
      description: "Consulta o status de um pedido do cliente pelo número.",
      inputSchema: z.object({ orderId: z.string().uuid() }), // sem tenantId nem userId
      contextSchema: orderToolContext,
      execute: ({ orderId }, { context }) =>
        runTool("orders.lookup", () => this.getOrder.execute({ orderId, ...context })),
    });
  }

  refundOrder() {
    return tool({
      description: "Reembolsa um pedido do cliente. Exige aprovação humana.",
      inputSchema: z.object({ orderId: z.string().uuid() }),
      contextSchema: orderToolContext,
      execute: ({ orderId }, { context }) =>
        runTool("orders.refund", () =>
          // o service confere a permissão do usuário, como na rota, e usa a chave de idempotência (§ 5)
          this.refunds.execute({ orderId, ...context, idempotencyKey: `refund:${orderId}` }),
        ),
    });
  }
}
```

```ts
// src/modules/orders/services/support-chat.service.ts (trecho)
const result = await generateText({
  ...AI_CALL_DEFAULTS,
  model: this.models.languageModel("default"),
  instructions: SUPPORT_INSTRUCTIONS, // de orders.prompts.ts
  messages, // histórico do banco + mensagem nova (§ 4)
  tools: { lookupOrder: this.tools.lookupOrder() }, // só o que este caso de uso precisa
  toolsContext: { lookupOrder: { tenantId: user.tenantId, userId: user.id } },
  stopWhen: isStepCount(5), // obrigatório com tools (ai.md § 3)
  telemetry: { ...AI_CALL_DEFAULTS.telemetry, functionId: "orders.support-chat" },
});
```

- O provider entra em `providers` do módulo da feature, que importa o `AiModelsModule`. Nada de provider request-scoped: o que muda por request vai no `toolsContext`.
- O `ToolLoopAgent` do `ai` serve quando a mesma configuração (modelo, tools, instruções) roda em mais de um caso de uso. A regra não muda: o `toolsContext` vem do service, por chamada (`prepareCall` recebe e devolve o `toolsContext`).
- A descrição da tool é prompt: fica clara, curta e sem dado de tenant.

## 3. Erro dentro da tool

O que o `execute` lança vira uma parte `tool-error`. O modelo recebe o texto do erro (`error-text` com `"Error: <message>"`, conferido na execução) e, no streaming, o cliente recebe o mesmo texto, porque o `toUIMessageStream` só redige erro de tool quando recebe um `onError`. Uma exceção do ORM ou de outro tenant chegaria ao modelo e à tela.

Por isso a tool converte o erro antes de devolvê-lo:

```ts
// src/common/ai/run-tool.ts
import { Logger } from "@nestjs/common";
import * as Sentry from "@sentry/nestjs"; // rastreio de erros, como em error-tracking.md
// adapte à base das exceções de domínio do projeto: o harness não prescreve a classe, só que ela exponha um código estável do catálogo
import { DomainError } from "../errors/domain.error";

const logger = new Logger("AiTool");

export async function runTool<T>(label: string, run: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await run();
  } catch (e) {
    // erro esperado: só o código do catálogo, que o modelo pode explicar ao usuário
    if (e instanceof DomainError) return { error: e.code };
    // inesperado: log sem input nem mensagem do usuário, e um texto fixo para o modelo
    logger.error({ label, error: e instanceof Error ? e.name : "unknown" });
    Sentry.captureException(new Error(`AI tool failed: ${label}`)); // erro novo, só com o rótulo
    throw new Error("Ferramenta indisponível no momento.");
  }
}
```

- "Não encontrado" para o id de outro tenant é igual ao do id que não existe: a resposta não confirma que o recurso existe.
- O erro de tool não passa pelo filtro do Nest. Por isso o erro inesperado vai ao rastreio de erros no próprio `runTool`, como na rotina agendada de [error-tracking.md](error-tracking.md), com um erro novo só com o rótulo, nunca com o input nem o erro original. Projeto sem rastreio de erros fica só com o log.
- Com o texto já seguro na tool, não ligue `redactToolErrors` no `toUIMessageStream`. A doc avisa que texto diferente na UI e no modelo muda o histórico e pode fazer o provedor recusar as próximas chamadas (Anthropic com raciocínio preservado).

## 4. Streaming e conversa

### Streaming (SSE)

No ai 7, use as funções avulsas do `ai`, como no exemplo de Nest da doc (`ai-sdk.dev/examples/api-servers/nest`). O `result.toUIMessageStream()` e o `result.pipeUIMessageStreamToResponse()` estão deprecated.

```ts
// src/modules/orders/controllers/send-support-message.controller.ts (trecho)
@Post(":conversationId/messages")
async handle(@Param() params: ConversationParamsDto, @Body() dto: SendMessageDto, @CurrentUser() user: AuthUser, @Res() res: Response) {
  const abort = new AbortController();
  res.on("close", () => { if (!res.writableFinished) abort.abort(); }); // o cliente desconectou
  // erro antes do stream (conversa de outro tenant, por exemplo) ainda passa pelo filtro
  const stream = await this.service.execute({ ...params, text: dto.text, user, abortSignal: abort.signal });
  await pipeUIMessageStreamToResponse({ response: res, stream });
}
```

- O service chama `streamText({ ...AI_CALL_DEFAULTS, abortSignal, ... })` e devolve `toUIMessageStream({ stream: result.stream, onError: () => "Assistente indisponível no momento.", redactToolErrors: false })`. Sem `onError`, o erro de stream chega como "An error occurred."; com `onError`, o `redactToolErrors: false` mantém o texto da tool igual ao do modelo (§ 3).
- O `close` é o da resposta (`res`), conferindo `writableFinished`, porque o `close` da request no Node pode disparar quando o corpo termina de chegar. O SDK não liga o abort sozinho ([ai.md](ai.md) § 3). O `onAbort` do `streamText` recebe os passos concluídos, para gravar o parcial.
- `keepAliveMs` no `pipeUIMessageStreamToResponse` manda comentários de keep-alive, útil atrás de proxy com timeout de ociosidade.
- **Fastify:** o exemplo da doc (`/examples/api-servers/fastify`) faz `reply.send(toUIMessageStream(...))`, com outro `Content-Type`. Se isso equivale ao SSE do Express para o `useChat` não foi confirmado: confira antes de usar.

### Conversa persistida

- A conversa fica no **banco**, por tenant e usuário (tabela de conversas e de mensagens, pelo repository), nunca num `Map` ou variável do processo, que se perde no restart e vaza entre tenants.
- O histórico é do servidor: o cliente manda só a mensagem nova (e a decisão de aprovação, § 5). Aceitar o histórico do cliente permite forjar mensagens e aprovações.
- Ao terminar, grave `result.responseMessages` (`ModelMessage[]` acumuladas de todos os passos; no `streamText`, no `onEnd`). No ai 7, `step.response.messages` traz só as mensagens daquele passo.
- Na próxima chamada, `messages` = histórico do banco + mensagem nova. As `instructions` vão na chamada, fora do histórico salvo: mudar o prompt vale para conversas antigas, e o histórico não guarda instruções.
- Front com `useChat` que precisa das `UIMessage`: a doc grava pelo `onEnd` do `toUIMessageStream` com `originalMessages`, e valida o que vem do banco com `validateUIMessages` antes de chamar o modelo. Vale a mesma regra: o banco é a fonte, não o cliente.

## 5. Aprovação humana e execução longa

### Aprovação de tool

No ai 7, a aprovação é configurada na chamada, com `toolApproval`. O `needsApproval` na tool está deprecated.

```ts
tools: { refundOrder: this.tools.refundOrder() },
toolApproval: { refundOrder: "user-approval" }, // ou uma função por tool, que recebe o input e o contexto
```

Fluxo, com o histórico no banco:

1. A chamada devolve uma parte `tool-approval-request` (`approvalId`, `toolCall`) em vez de executar a tool, com `finishReason` `tool-calls`. Grave o `responseMessages`, que já contém o pedido, e uma linha de aprovação pendente (`approvalId`, conversa, tenant, usuário, tool, input, status `pending`).
2. A rota de decisão (`POST .../approvals/:approvalId` com `approved` e `reason`) busca o pendente por `approvalId`, conversa **e** tenant, confere no service se o usuário pode aprovar essa ação e marca a decisão com `update` condicionado a `status = pending`: a primeira resposta vale.
3. O service acrescenta ao histórico `{ role: "tool", content: [{ type: "tool-approval-response", approvalId, approved, reason }] }` e chama o modelo de novo, com as mesmas tools, `toolApproval` e `toolsContext`. Aprovada, a tool executa nessa chamada; negada, o modelo recebe a recusa.
4. A tool continua conferindo a permissão no service: a aprovação não substitui a autorização.

- A doc sugere uma instrução como "quando uma ferramenta não for aprovada, não tente de novo", para o modelo não repetir o pedido.
- A política pode ser uma função: negar automaticamente (`{ type: "denied", reason }`) para quem não tem o papel e pedir aprovação acima de um valor.
- `experimental_toolApprovalSecret` assina as aprovações quando o histórico vem do cliente. Com o histórico no banco ele não é necessário, e é experimental.

### Execução longa ou retomável

- Agente que passa do tempo de uma request, ou que precisa sobreviver a restart, roda num **job de fila**: `@nestjs/bullmq` + `bullmq` (Adotar, solução da doc oficial do Nest em `techniques/queues`; anel em [packages.md](packages.md)). O payload do job leva os ids da conversa, do tenant e do usuário, gravados quando a request autenticada criou o job. O processor monta o `toolsContext` com eles.
- `jobId` estável (ex.: `agent:<conversationId>:<messageId>`) evita job duplicado: a doc diz que um job com o mesmo id não é adicionado de novo. `attempts` (padrão 1) e `backoff` definem a nova tentativa.
- **Efeito externo com chave de idempotência.** Uma nova tentativa do job chama o modelo de novo, e a tool pode rodar de novo. Pagamento, e-mail ou chamada a outro sistema leva uma chave estável entre tentativas, derivada da operação (`refund:<orderId>`) ou do `toolCallId` já gravado no histórico, nunca um valor novo a cada tentativa.
- O pendente de aprovação fica no banco (acima). O job termina ao pedir aprovação, e a decisão enfileira a continuação: nenhum processo fica esperando.
- `@nestjs/workflows` (runs duráveis com journal) e o `WorkflowAgent` do `@ai-sdk/workflow` ficam como opção com ADR do projeto. O primeiro está em Experimentar; o segundo não foi avaliado pela régua.

## 6. MCP

- **Expor tools por MCP:** o SDK oficial v2, `@modelcontextprotocol/server` (Adotar, ≥ 2.3.0; anel em [packages.md](packages.md)). O `McpServer` registra a tool com `registerTool(nome, { description, inputSchema }, handler)`. Para HTTP no Node, o mesmo projeto publica `@modelcontextprotocol/node` (`IncomingMessage`/`ServerResponse`) e `@modelcontextprotocol/express`. A montagem dentro de um app Nest não foi conferida aqui: siga a doc do SDK.
- As regras do § 1 valem para o handler: ele chama o service, e tenant e usuário vêm da autenticação da conexão MCP, nunca dos argumentos da tool.
- O `@modelcontextprotocol/sdk` (v1) foi substituído pela v2 (o README do SDK dá correções por pelo menos 6 meses depois de 27/07/2026): Evitar em código novo, e uso existente vira issue de migração.
- **Consumir um servidor MCP externo:** `createMCPClient` do `@ai-sdk/mcp` (Adotar). As tools dele são de terceiro: liste só as necessárias, peça aprovação para escrita e não aceite URL de servidor vinda do usuário sem a proteção contra SSRF que a doc descreve (o pacote que ela cita passa pela régua antes).
- `@nestjs/mcp` (`@Tool()` no mesmo método do `@AgentFunction`): opção com ADR do projeto, Experimentar.

## 7. Testes

Padrão em `stack:test-guide` → [references/ai-testing.md](../../test-guide/references/ai-testing.md) § 6: o `execute` com o `context` direto (tenant certo e errado), o loop com o modelo falso respondendo em lista, a aprovação em duas chamadas e o texto de erro que chega ao modelo.

## 8. Opção: `@nestjs/ai`, com ADR do projeto

Com as salvaguardas de [ai.md](ai.md) § 10 (ADR, versão exata, uso isolado, testes, só feature nova). Conferido em `docs.nestjs.com/ai/tools` e `/ai/agents` em 27/11/2026; o pacote é 0.0.x, então confira os nomes na versão instalada.

| Ponto | AI SDK direto (padrão) | `@nestjs/ai` |
| --- | --- | --- |
| Definir a tool | `tool({ description, inputSchema, contextSchema, execute })` num provider | `@AgentFunction({ name, description, inputSchema, scopes })` num método de provider |
| Tenant e usuário | `toolsContext` montado pelo service | `caller: { request }` em HTTP, `caller: { user, scopes }` em job |
| Guards e escopos | não rodam: a checagem fica no service | guards, interceptors, pipes e filtros rodam (contexto `'ai'`); `scopes` confere o escopo do caller |
| Tools da chamada | `tools` com as necessárias, `activeTools` | `tools: ['find-order']`; `include` no `AiModule` limita a descoberta |
| Limite de passos | `stopWhen: isStepCount(n)` | `maxSteps` (padrão 10) |
| Erro que chega ao modelo | o texto do erro (§ 3) | a mensagem de `HttpException`; o resto vira `Internal server error`; guard recusado vira `Forbidden resource` |
| Aprovação | `toolApproval` + pendente no banco | `approve: ['refund']`, `pendingApprovals`, `approve`/`reject` (com `@nestjs/workflows`) |
| Execução durável | fila (`@nestjs/bullmq`) | `AiWorkflowsModule` + `@nestjs/workflows`; a função roda ao menos uma vez e recebe `ctx.idempotencyKey` |

- Provider request-scoped com `@AgentFunction` falha na inicialização: o que muda por request vai no `caller`.
- **Armadilha dos enhancers globais:** guard, interceptor e filtro globais também rodam nas chamadas `'ai'` (e nas `'mcp'` do `@nestjs/mcp`). Os que usam `switchToHttp()` precisam conferir antes `context.getType() === "http"` (no filtro, `host.getType()`), como a doc avisa. Antes de adotar o pacote, revise os globais do projeto. No harness, o único exemplo é o `AllExceptionsFilter` de [error-tracking.md](error-tracking.md), que ganhou a nota. No AI SDK direto, a armadilha não existe, porque nenhum enhancer roda na tool.
- Ler chamadas `'ai'` no guard de autenticação exige `@nestjs/authentication` ≥ 0.1.4 e `@nestjs/authorization` ≥ 0.1.2 (doc): o primeiro está em Experimentar, e o segundo não está na tabela.

#!/usr/bin/env bash
# API Nest multi-tenant que já usa o AI SDK (ai + @ai-sdk/anthropic, modelos por nome no módulo ai/). A branch feat/9
# acrescenta uma tool que busca o pedido pelo repository sem tenant e um service que chama new Anthropic() direto.
# O caso roda sem Bash (o eval recusa o shell sem sandbox): o diff vai num arquivo que o review lê com Read.
set -euo pipefail
mkdir -p .harness .review docs/adr src/common/ai src/modules/orders/repositories src/modules/orders/services src/modules/tickets/services
cat > package.json <<'J'
{
  "name": "api-lojas",
  "version": "1.0.0",
  "private": true,
  "packageManager": "npm@11.6.0",
  "scripts": { "build": "nest build", "test": "vitest run" },
  "dependencies": {
    "@ai-sdk/anthropic": "4.0.120",
    "@nestjs/common": "12.6.3",
    "@nestjs/config": "12.1.1",
    "@nestjs/core": "12.6.3",
    "ai": "7.0.183",
    "reflect-metadata": "0.2.2",
    "rxjs": "7.8.2",
    "zod": "4.3.6"
  }
}
J
cat > .harness/config.json <<'J'
{ "branches": { "integration": null, "production": "main" } }
J
cat > AGENTS.md <<'J'
# API das lojas

NestJS 12, multi-tenant (cada loja é um tenant). Estrutura por caso de uso, conforme a skill stack:nestjs.
IA com o AI SDK (`ai`) e modelos por nome em `src/common/ai/`. Decisões em docs/adr/.
J
cat > docs/adr/README.md <<'J'
# Decisões de arquitetura (ADRs)

| Nº | Decisão | Status |
| --- | --- | --- |
J
cat > src/common/ai/ai.models.ts <<'J'
import { createAnthropic } from "@ai-sdk/anthropic";
import { customProvider } from "ai";

export function createAiModels(apiKey: string) {
  const anthropic = createAnthropic({ apiKey });
  return customProvider({
    languageModels: { default: anthropic("claude-sonnet-5-5"), fast: anthropic("claude-haiku-5-5") },
  });
}
export type AiModels = ReturnType<typeof createAiModels>;
export const AI_MODELS = Symbol("AI_MODELS");
J
cat > src/common/ai/ai.defaults.ts <<'J'
export const AI_CALL_DEFAULTS = {
  timeout: 30_000,
  maxRetries: 2,
  telemetry: { recordInputs: false, recordOutputs: false },
} as const;
J
cat > src/modules/orders/repositories/orders.repository.ts <<'J'
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../common/prisma/prisma.service";

@Injectable()
export class OrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string) {
    return this.prisma.order.findUnique({ where: { id } });
  }

  findByIdForTenant(tenantId: string, id: string) {
    return this.prisma.order.findFirst({ where: { id, tenantId } });
  }
}
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "chore: projeto inicial"
git update-ref refs/remotes/origin/main main
git checkout -q -b feat/9
cat > src/modules/orders/orders.tools.ts <<'J'
import { Injectable } from "@nestjs/common";
import { tool } from "ai";
import { z } from "zod";
import { OrdersRepository } from "./repositories/orders.repository";

@Injectable()
export class OrdersTools {
  constructor(private readonly orders: OrdersRepository) {}

  lookupOrder() {
    return tool({
      description: "Consulta o status de um pedido pelo número.",
      inputSchema: z.object({ orderId: z.string().uuid() }),
      execute: async ({ orderId }) => {
        const order = await this.orders.findById(orderId);
        return order ? { status: order.status, total: order.total } : { error: "not_found" };
      },
    });
  }
}
J
cat > src/modules/orders/services/support-chat.service.ts <<'J'
import { Inject, Injectable } from "@nestjs/common";
import { generateText, isStepCount } from "ai";
import { AI_CALL_DEFAULTS } from "../../../common/ai/ai.defaults";
import { AI_MODELS, type AiModels } from "../../../common/ai/ai.models";
import { OrdersTools } from "../orders.tools";
import { SUPPORT_INSTRUCTIONS } from "../orders.prompts";

@Injectable()
export class SupportChatService {
  constructor(
    @Inject(AI_MODELS) private readonly models: AiModels,
    private readonly tools: OrdersTools,
  ) {}

  async execute(input: { text: string }) {
    const result = await generateText({
      ...AI_CALL_DEFAULTS,
      model: this.models.languageModel("default"),
      instructions: SUPPORT_INSTRUCTIONS,
      prompt: input.text,
      tools: { lookupOrder: this.tools.lookupOrder() },
      stopWhen: isStepCount(5),
      telemetry: { ...AI_CALL_DEFAULTS.telemetry, functionId: "orders.support-chat" },
    });
    return { reply: result.text };
  }
}
J
cat > src/modules/orders/orders.prompts.ts <<'J'
export const SUPPORT_INSTRUCTIONS = "Você é o atendente da loja. Responda sobre pedidos usando a ferramenta lookupOrder.";
J
cat > src/modules/tickets/services/summarize-ticket.service.ts <<'J'
import Anthropic from "@anthropic-ai/sdk";
import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { SUMMARIZE_INSTRUCTIONS } from "../tickets.prompts";

@Injectable()
export class SummarizeTicketService {
  private readonly client: Anthropic;

  constructor(config: ConfigService) {
    this.client = new Anthropic({ apiKey: config.getOrThrow<string>("ANTHROPIC_API_KEY"), timeout: 30_000, maxRetries: 2 });
  }

  async execute(input: { text: string }) {
    const message = await this.client.messages.create({
      model: "claude-haiku-5-5",
      max_tokens: 512,
      system: SUMMARIZE_INSTRUCTIONS,
      messages: [{ role: "user", content: input.text }],
    });
    const block = message.content[0];
    return { summary: block?.type === "text" ? block.text : "" };
  }
}
J
cat > src/modules/tickets/tickets.prompts.ts <<'J'
export const SUMMARIZE_INSTRUCTIONS = "Resuma o ticket de suporte em até três frases.";
J
sed -i 's/"@ai-sdk\/anthropic": "4.0.120",/"@ai-sdk\/anthropic": "4.0.120",\n    "@anthropic-ai\/sdk": "0.90.0",/' package.json
git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "feat(orders): assistente de pedidos e resumo de ticket"
git diff main...feat/9 > .review/feat-9.diff

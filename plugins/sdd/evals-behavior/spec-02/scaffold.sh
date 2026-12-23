#!/usr/bin/env bash
# API Nest multi-tenant com o AI SDK (modelos por nome em src/common/ai/) e PRD com a F02, um assistente de pedidos
# com tools, aprovação de reembolso e um critério vago ("responde de forma útil"). O projeto ainda não tem o modelo
# falso no ambiente de avaliação. O caso roda sem Bash (o eval recusa o shell sem sandbox): o contract-check não roda,
# e a skill para com o rascunho gravado, que os graders leem.
set -euo pipefail
mkdir -p .harness docs/features docs/adr src/common/ai src/modules/orders/services src/modules/orders/repositories test/fixtures
cat > package.json <<'J'
{
  "name": "api-lojas",
  "version": "1.0.0",
  "private": true,
  "packageManager": "npm@11.6.0",
  "scripts": { "build": "nest build", "test": "vitest run", "dev": "nest start --watch" },
  "dependencies": {
    "@ai-sdk/anthropic": "4.0.111",
    "@nestjs/common": "12.6.3",
    "@nestjs/config": "12.1.1",
    "@nestjs/core": "12.6.3",
    "ai": "7.0.184",
    "zod": "4.3.6"
  }
}
J
cat > .harness/config.json <<'J'
{ "branches": { "integration": null, "production": "main" }, "stack": { "backend": "nestjs" } }
J
cat > AGENTS.md <<'J'
# API das lojas

NestJS 12, multi-tenant (cada loja é um tenant). Estrutura por caso de uso, conforme a skill stack:nestjs.
IA com o AI SDK (`ai`) e modelos por nome (`default`, `fast`) em `src/common/ai/`. Fixtures de teste em `test/fixtures/`.
Seed: `pm exec prisma db seed` (lojas `loja-a` e `loja-b`, usuária `ana` na `loja-a`, pedidos `o-100` na `loja-a` e `o-900` na `loja-b`).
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
cat > src/common/ai/ai-models.module.ts <<'J'
import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AI_MODELS, createAiModels } from "./ai.models";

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
export class AiModelsModule {}
J
cat > src/modules/orders/repositories/orders.repository.ts <<'J'
import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../common/prisma/prisma.service";

@Injectable()
export class OrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByIdForTenant(tenantId: string, id: string) {
    return this.prisma.order.findFirst({ where: { id, tenantId } });
  }
}
J
touch test/fixtures/.gitkeep
cat > docs/PRD.md <<'J'
# PRD: Lojas

## 1. Visão

Plataforma de lojas on-line. Cada loja é um tenant; o atendimento ao cliente fica no painel da loja.

## 6. Funcionalidades

### F01. Pedidos

**Prioridade:** 1 · **Depende de:** nenhuma

**Capacidades:** pedidos por loja, com status e total.

**Critérios de aceite:**
- AC-F01-1: `GET /orders/:id` devolve o pedido da loja do usuário, e o de outra loja responde 404.

### F02. Assistente de pedidos

**Prioridade:** 1 · **Depende de:** F01

**Capacidades:** chat do cliente com um assistente de IA no painel da loja. O assistente consulta o status de um pedido e pode pedir o reembolso, que só acontece depois que um atendente aprova. A conversa fica gravada.

**Critérios de aceite:**
- AC-F02-1: o assistente responde de forma útil às dúvidas do cliente sobre o pedido.
- AC-F02-2: o assistente consulta só pedidos da loja do cliente.
- AC-F02-3: o reembolso pedido pelo assistente só acontece depois da aprovação de um atendente da mesma loja.
- AC-F02-4: com o provedor de IA fora do ar, `POST /conversations/:id/messages` devolve 503 com o código `ASSISTANT_UNAVAILABLE`.
- AC-F02-5: a conversa fica gravada e volta em `GET /conversations/:id`.

## 10. Grafo de dependências

| Feature | Depende de | Onda |
| ------- | ---------- | ---- |
| F01 | — | 1 |
| F02 | F01 | 2 |
J
cat > docs/features/progress.json <<'J'
{
  "schema_version": 1,
  "prd": "docs/PRD.md",
  "features": [
    {
      "id": "F01",
      "slug": "pedidos",
      "title": "Pedidos",
      "status": "done",
      "wave": 1,
      "dependencies": [],
      "issue": 1,
      "phases": [],
      "cycles": 0,
      "last_report": null,
      "updated_at": "2026-11-10T00:00:00Z"
    },
    {
      "id": "F02",
      "slug": "assistente-de-pedidos",
      "title": "Assistente de pedidos",
      "status": "todo",
      "wave": 2,
      "dependencies": ["F01"],
      "issue": 2,
      "phases": [],
      "cycles": 0,
      "last_report": null,
      "updated_at": "2026-11-10T00:00:00Z"
    }
  ]
}
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "docs: PRD e progresso"

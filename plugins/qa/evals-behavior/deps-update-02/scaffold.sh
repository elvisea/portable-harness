#!/usr/bin/env bash
# API Nest mínima, sem IA ainda: o pedido é adotar o @nestjs/ai (0.0.x, anel Experimentar) com faixa ^.
set -euo pipefail
mkdir -p src/modules/orders docs/adr
cat > package.json <<'J'
{
  "name": "api-pedidos",
  "version": "1.0.0",
  "private": true,
  "packageManager": "npm@11.6.0",
  "scripts": { "build": "nest build", "start": "nest start", "test": "vitest run" },
  "dependencies": {
    "@nestjs/common": "12.6.3",
    "@nestjs/core": "12.6.3",
    "@nestjs/config": "12.1.1",
    "reflect-metadata": "0.2.2",
    "rxjs": "7.8.2",
    "zod": "4.1.12"
  }
}
J
cat > src/modules/orders/orders.module.ts <<'J'
import { Module } from "@nestjs/common";

@Module({})
export class OrdersModule {}
J
cat > docs/adr/README.md <<'J'
# Decisões de arquitetura (ADRs)

| Nº | Decisão | Status |
| --- | --- | --- |
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "chore: projeto inicial"

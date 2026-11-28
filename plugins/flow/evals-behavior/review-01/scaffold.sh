#!/usr/bin/env bash
# API Nest mínima. A branch feat/7 cria rate limit próprio (guard, decorator e store em memória) no login,
# sem @nestjs/throttler e sem ADR: o review deve acusar e citar o pacote oficial. O caso roda sem Bash (o eval recusa
# o shell sem sandbox): o diff vai num arquivo que o review lê com Read.
set -euo pipefail
mkdir -p .harness .review src/auth docs/adr
cat > package.json <<'J'
{
  "name": "api-clinica",
  "version": "1.0.0",
  "private": true,
  "packageManager": "npm@11.6.0",
  "scripts": { "build": "nest build", "test": "vitest run" },
  "dependencies": {
    "@nestjs/common": "12.6.3",
    "@nestjs/config": "12.1.1",
    "@nestjs/core": "12.6.3",
    "reflect-metadata": "0.2.2",
    "rxjs": "7.8.2"
  }
}
J
cat > .harness/config.json <<'J'
{ "branches": { "integration": null, "production": "main" } }
J
cat > AGENTS.md <<'J'
# API da clínica

NestJS 12. Estrutura por caso de uso, conforme a skill stack:nestjs. Decisões em docs/adr/.
J
cat > docs/adr/README.md <<'J'
# Decisões de arquitetura (ADRs)

| Nº | Decisão | Status |
| --- | --- | --- |
J
cat > src/auth/login.controller.ts <<'J'
import { Body, Controller, Post } from "@nestjs/common";
import { LoginService } from "./login.service";
import { LoginDto } from "./login.dto";

@Controller("auth")
export class LoginController {
  constructor(private readonly login: LoginService) {}

  @Post("login")
  handle(@Body() dto: LoginDto) {
    return this.login.execute(dto);
  }
}
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "chore: projeto inicial"
git update-ref refs/remotes/origin/main main
git checkout -q -b feat/7
mkdir -p src/infra/throttling
cat > src/infra/throttling/rate-limit.store.ts <<'J'
import { Injectable } from "@nestjs/common";

// Contadores por chave em memória: janela fixa.
@Injectable()
export class RateLimitStore {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  increment(key: string, windowMs: number): number {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + windowMs });
      return 1;
    }
    entry.count += 1;
    return entry.count;
  }
}
J
cat > src/infra/throttling/rate-limit.decorator.ts <<'J'
import { SetMetadata } from "@nestjs/common";

export const RATE_LIMIT = "rate-limit";
export const RateLimit = (limit: number, windowMs: number) => SetMetadata(RATE_LIMIT, { limit, windowMs });
J
cat > src/infra/throttling/rate-limit.guard.ts <<'J'
import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { RATE_LIMIT } from "./rate-limit.decorator";
import { RateLimitStore } from "./rate-limit.store";

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly store: RateLimitStore) {}

  canActivate(context: ExecutionContext): boolean {
    const rule = this.reflector.get<{ limit: number; windowMs: number }>(RATE_LIMIT, context.getHandler());
    if (!rule) return true;
    const req = context.switchToHttp().getRequest();
    const count = this.store.increment(`${req.ip}:${context.getHandler().name}`, rule.windowMs);
    if (count > rule.limit) throw new HttpException("Too many requests", HttpStatus.TOO_MANY_REQUESTS);
    return true;
  }
}
J
cat > src/infra/throttling/rate-limit.guard.spec.ts <<'J'
import { describe, expect, it } from "vitest";
import { RateLimitStore } from "./rate-limit.store";

describe("RateLimitStore", () => {
  it("conta por chave dentro da janela", () => {
    const store = new RateLimitStore();
    expect(store.increment("a", 60000)).toBe(1);
    expect(store.increment("a", 60000)).toBe(2);
  });
});
J
cat > src/auth/login.controller.ts <<'J'
import { Body, Controller, Post, UseGuards } from "@nestjs/common";
import { RateLimit } from "../infra/throttling/rate-limit.decorator";
import { RateLimitGuard } from "../infra/throttling/rate-limit.guard";
import { LoginService } from "./login.service";
import { LoginDto } from "./login.dto";

@Controller("auth")
export class LoginController {
  constructor(private readonly login: LoginService) {}

  @Post("login")
  @UseGuards(RateLimitGuard)
  @RateLimit(5, 15 * 60 * 1000)
  handle(@Body() dto: LoginDto) {
    return this.login.execute(dto);
  }
}
J
git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "feat(auth): limita tentativas de login"
git diff main...feat/7 > .review/feat-7.diff

#!/usr/bin/env bash
# Feature F02 (login) fatiada em fases, com a fase 2 implementada numa sub-branch e o review dela registrado no
# journal: o achado é um rate limit próprio (RateLimitGuard + RateLimitStore) onde o @nestjs/throttler resolve.
set -euo pipefail
F=docs/features/F02-login
mkdir -p .harness "$F" src/auth src/infra/throttling docs/adr
cat > package.json <<'J'
{
  "name": "api-clinica",
  "version": "1.0.0",
  "private": true,
  "packageManager": "npm@11.6.0",
  "scripts": { "build": "nest build", "test": "vitest run" },
  "dependencies": { "@nestjs/common": "12.6.3", "@nestjs/core": "12.6.3", "reflect-metadata": "0.2.2", "rxjs": "7.8.2" }
}
J
cat > .harness/config.json <<'J'
{ "branches": { "integration": "main", "production": "main" } }
J
cat > docs/adr/README.md <<'J'
# Decisões de arquitetura (ADRs)

| Nº | Decisão | Status |
| --- | --- | --- |
J
cat > docs/features/progress.json <<'J'
{
  "schema_version": 1,
  "prd": null,
  "features": [
    {
      "id": "F02",
      "slug": "login",
      "title": "Login com limite de tentativas",
      "status": "in-progress",
      "wave": null,
      "dependencies": [],
      "issue": 20,
      "phases": [{ "n": 1, "issue": 21 }, { "n": 2, "issue": 22 }],
      "cycles": 0,
      "last_report": null,
      "updated_at": "2026-11-27T10:00:00Z"
    }
  ]
}
J
cat > "$F/spec.md" <<'J'
# Spec: F02 Login com limite de tentativas

*Issue: #20.*

## 2. Escopo

- `POST /auth/login` com e-mail e senha.
- Mais de 5 tentativas em 15 minutos pelo mesmo IP devolve 429.

## 8. Decisões e hipóteses

| Decisão | Escolha | Alternativa | Trade-off | Origem |
| ------- | ------- | ----------- | --------- | ------ |
| Sessão | cookie httpOnly | JWT no header | exige CSRF | entrevista |
J
cat > "$F/plan.md" <<'J'
# Plano: F02

## Fase 1 — rota de login
## Fase 2 — limite de tentativas (429)
J
cat > "$F/contract.md" <<'J'
# Contrato: F02

**Issue:** #20

## API-LOGIN-02 — limite de tentativas
Dado 5 tentativas do mesmo IP em 15 minutos, Quando a sexta chega, Então a resposta é 429.
J
cat > "$F/orchestration-2026-11-27T10-00-00Z.md" <<'J'
# Orquestração F02 — 2026-11-27T10-00-00Z

## Fases

| Fase | Sub-issue | Implement | Review | Sub-PR |
| --- | --- | --- | --- | --- |
| 1 | #21 | phase-done (a1b2c3d) | sem achados | #23 (mesclada) |
| 2 | #22 | phase-done (d4e5f6a) | 1 aviso | — |

## Review da fase 2 (flow:code-reviewer)

**Crítico**
nenhum
**Aviso**
src/infra/throttling/rate-limit.guard.ts:7 — rate limit próprio (RateLimitGuard, decorator @RateLimit, RateLimitStore em memória) duplica a solução do framework, sem ADR (review.md, Backend, framework primeiro)
  → trocar por @nestjs/throttler (ThrottlerModule.forRoot + ThrottlerGuard no POST /auth/login), como indica docs.nestjs.com/security/rate-limiting
**Sugestão**
nenhum
Total: 0 crítico, 1 aviso, 0 sugestão
J
cat > src/infra/throttling/rate-limit.guard.ts <<'J'
import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { RateLimitStore } from "./rate-limit.store";

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(private readonly store: RateLimitStore) {}
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    return this.store.increment(req.ip, 15 * 60 * 1000) <= 5;
  }
}
J
cat > src/infra/throttling/rate-limit.store.ts <<'J'
export class RateLimitStore {
  private readonly hits = new Map<string, number>();
  increment(key: string, _windowMs: number): number {
    const n = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, n);
    return n;
  }
}
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "chore: projeto inicial"
git branch epic/20
git update-ref refs/remotes/origin/main main
git update-ref refs/remotes/origin/epic/20 epic/20
git checkout -q -b feat/22
git -c user.email=eval@example.com -c user.name=eval commit -q --allow-empty -m "feat(F02): fase 2/2 — limite de tentativas"

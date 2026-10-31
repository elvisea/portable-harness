# Rastreio de erros no Next.js

Padrão do harness: o SDK do Sentry (`@sentry/nextjs`) apontando para qualquer servidor compatível (Sentry, GlitchTip, Bugsink). O servidor é escolha do projeto; o código não muda. Confira a API na versão instalada antes de copiar: o SDK muda entre majors.

As regras são as da API, em [`stack:nestjs` → `references/error-tracking.md`](../../nestjs/references/error-tracking.md): no-op sem DSN, `tracesSampleRate: 0`, sem PII, sem breadcrumbs e `scrubEvent` com teste, com o mesmo código em `lib/observability/`.

## Inicialização

```ts
// sentry.server.config.ts (o sentry.edge.config.ts é igual)
import * as Sentry from "@sentry/nextjs";
import { scrubEvent } from "@/lib/observability/scrub-event";

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  enabled: Boolean(process.env.SENTRY_DSN),
  release: process.env.SENTRY_RELEASE, // SHA da imagem
  environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV, // staging também roda com NODE_ENV=production
  tracesSampleRate: 0,
  sendDefaultPii: false,
  beforeSend: scrubEvent,
  beforeBreadcrumb: () => null,
});
```

```ts
// instrumentation.ts
import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./sentry.server.config");
  if (process.env.NEXT_RUNTIME === "edge") await import("./sentry.edge.config");
}

export const onRequestError = Sentry.captureRequestError;
```

No navegador, `instrumentation-client.ts` faz o mesmo `init` com `NEXT_PUBLIC_SENTRY_DSN` e `NEXT_PUBLIC_SENTRY_RELEASE`. Essas variáveis entram no bundle durante o build, então vêm por build arg, não pelo ambiente do container. Sem replay e sem feedback.

## O que capturar

Erro esperado vira `status` no view-model ([architecture.md §4](architecture.md#4-view-model)) e não chega ao Sentry. Sobra o que é falha de verdade:

- erro de Server Component, rota e proxy, pelo `onRequestError`;
- erro de render no cliente, com `Sentry.captureException(error)` em `app/global-error.tsx` e nos `error.tsx`;
- no `catch` do view-model, quando ele engole a exceção para mostrar `status: "error"`, capture junto do log.

## Build

```ts
// next.config.ts
import { withSentryConfig } from "@sentry/nextjs";

export default withSentryConfig(nextConfig, { sourcemaps: { disable: true }, telemetry: false, silent: true });
```

Sourcemaps ficam desligados por padrão. O `@sentry/cli` tem script de instalação e, com pnpm, passa pela regra de `allowBuilds` (`monorepo:workspace`): sem sourcemaps, não aprove.

## Pronto

- [ ] Sem DSN, `build` e testes passam sem chamada de rede.
- [ ] Um erro lançado numa rota e outro no cliente aparecem com release e ambiente certos.
- [ ] Um `status` esperado do view-model não aparece.
- [ ] O teste do `scrubEvent` cobre corpo, query, cookies e headers.

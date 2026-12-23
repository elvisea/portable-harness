# Rastreio de erros no NestJS

Padrão do harness: o SDK do Sentry (`@sentry/nestjs`) apontando para qualquer servidor compatível (Sentry, GlitchTip, Bugsink). O servidor é escolha do projeto; o código não muda. Confira a API na versão instalada antes de copiar: o SDK muda entre majors.

## `instrument.ts`

Roda antes de tudo, então lê `process.env` direto: é a exceção à regra do `SKILL.md` §5, porque o módulo de configuração ainda não existe. Sem DSN, é no-op: dev, teste e e2e não mandam nada.

```ts
// src/instrument.ts
import * as Sentry from "@sentry/nestjs";
import { scrubEvent } from "./common/observability/scrub-event";

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  enabled: Boolean(process.env.SENTRY_DSN),
  release: process.env.SENTRY_RELEASE, // SHA da imagem
  environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV, // staging também roda com NODE_ENV=production
  tracesSampleRate: 0,
  sendDefaultPii: false,
  beforeSend: scrubEvent,
  beforeBreadcrumb: () => null, // breadcrumbs de console e HTTP podem levar dado pessoal
});
```

```ts
// src/main.ts
import "./instrument"; // primeiro import do arquivo
import { NestFactory } from "@nestjs/core";
```

Em ESM (NestJS 12), import no topo não basta para instrumentar: rode com `node --import ./dist/instrument.js dist/main.js`.

## O que capturar

Só 5xx e exceção não tratada. Os 4xx de domínio são fluxo normal e viram ruído.

O `SentryGlobalFilter` e o `@SentryExceptionCaptured()` não capturam `HttpException`, mas capturam exceção de domínio, que é outra classe: um 404 de domínio viraria evento. Por isso a captura fica no filtro que faz o mapeamento para HTTP (`SKILL.md` §4), depois de definir o status:

```ts
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const { status, body } = toHttpError(exception);
    if (status >= 500) Sentry.captureException(exception);
    host.switchToHttp().getResponse().status(status).json(body);
  }
}
```

O filtro acima supõe HTTP. Filtro global também recebe os outros contextos do app (WebSocket, microservice e, com os pacotes em Experimentar, `'ai'` do `@nestjs/ai` e `'mcp'` do `@nestjs/mcp`). Num app assim, confira `host.getType() === "http"` antes do `switchToHttp()` ([ai-tools.md](ai-tools.md) § 8).

Rotina agendada não passa pelo filtro: capture na própria rotina.

```ts
@Cron(CronExpression.EVERY_HOUR)
async handle() {
  try {
    await this.service.execute();
  } catch (error) {
    Sentry.captureException(error);
    this.logger.error(error);
  }
}
```

## Privacidade

`sendDefaultPii: false` não basta: o evento ainda pode levar corpo e query, inclusive dentro da `url`. O `scrubEvent` remove o que resta e **tem teste**, porque um campo novo do SDK ou uma mudança nele vira vazamento silencioso. Breadcrumbs já saem pelo `beforeBreadcrumb`. O tipo é local, para o teste não depender do SDK, e o código não usa API do Node, para servir também ao runtime edge do Next.

```ts
// src/common/observability/scrub-event.ts
const SENSITIVE_HEADERS = new Set(["authorization", "cookie", "set-cookie", "x-api-key"]);

type ScrubbableRequest = { url?: string; data?: unknown; query_string?: unknown; cookies?: unknown; headers?: Record<string, string> };

export function scrubEvent<E extends { request?: ScrubbableRequest; user?: unknown }>(event: E): E {
  if (event.request) {
    delete event.request.data;
    delete event.request.query_string;
    delete event.request.cookies;
    event.request.url = event.request.url?.split("?")[0];
    const headers = Object.entries(event.request.headers ?? {});
    event.request.headers = Object.fromEntries(headers.filter(([k]) => !SENSITIVE_HEADERS.has(k.toLowerCase())));
  }
  delete event.user;
  return event;
}
```

O teste monta um evento com corpo, query (também na `url`), cookie e `authorization` e confere que nada disso sai. Teste também o caso sem `request`.

## Build e dependências

- **Sourcemaps** ficam desligados por padrão. Ligar expõe código no servidor de erros e pede o `@sentry/cli` no build.
- **`@sentry/cli`** tem script de instalação. Com pnpm, ele passa pela regra de `allowBuilds` (`monorepo:workspace`): sem sourcemaps, não aprove.
- **Variáveis:** `SENTRY_DSN` e `SENTRY_RELEASE` no `.env.example`, sem valor. A release é o SHA da imagem: no compose, `SENTRY_RELEASE: ${API_TAG}` (`monorepo:deploy`).

## Pronto

- [ ] Sem DSN, a API sobe e o teste passa sem nenhuma chamada de rede.
- [ ] Um erro 500 de teste aparece no servidor com release e ambiente certos; um 404 de domínio não aparece.
- [ ] A falha de uma rotina agendada aparece.
- [ ] O teste do `scrubEvent` cobre corpo, query, cookies e headers.

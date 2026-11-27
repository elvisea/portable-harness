# Pacotes do NestJS por anel de maturidade

Anel de cada pacote pela régua de maturidade do `qa:deps-update` (`references/adoption.md`). O anel mede só maturidade: **Adotar** pode entrar; **Experimentar** não é padrão, mesmo oficial, e só entra com ADR do projeto, versão exata, uso isolado num módulo, testes e só em feature nova; **Avaliar** não vai para produção sem exceção explícita do dono do projeto, registrada em ADR; **Evitar** não entra. O anel mais baixo que o pacote atinge vence. Ser oficial pesa só na ordem de decisão abaixo.

**Ordem de decisão:** doc oficial do NestJS (Context7 quando disponível) → solução oficial em Adotar → biblioteca madura em Adotar → código próprio só com ADR do projeto. Camada própria nunca é o plano B quando há biblioteca madura.

A tabela é reavaliada a cada release do plugin `stack`. Pacote fora dela: confira pela régua antes de adotar e registre o anel na spec (§ 8) ou no ADR. Um ADR do projeto vence a tabela.

## Tabela (avaliação de 27/11/2026)

Dados do registro npm em 27/11/2026 (`pm view <pacote> version time peerDependencies maintainers --json`; advisories pelo endpoint de advisories do registro; downloads da última semana, 20 a 26/11, como sinal). Nenhum dos pacotes tinha advisory aberto nem estava deprecated.

| Pacote | Anel | Versão | 1ª release | Última release | Peer deps | Mantenedores (npm) | Downloads/semana | Observação |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `@nestjs/config` | Adotar | 12.1.1 | 08/12/2019 (1.0.0 em 07/07/2021) | 06/11/2026 | `@nestjs/common` ^11 ou ^12, `rxjs` ^7.1 | 2 (equipe Nest) | 12,4 mi | Configuração validada na inicialização (§5 do `SKILL.md`). |
| `@nestjs/throttler` | Adotar | 6.8.0 | 26/02/2021 | 16/11/2026 | `@nestjs/core`/`common` ^7 a ^12 | 2 (equipe Nest) | 6,6 mi | Rate limit. |
| `@nestjs/schedule` | Adotar | 12.0.4 | 14/12/2019 (1.0.0 em 07/07/2021) | 13/11/2026 | `@nestjs/core`/`common` ^11 ou ^12 | 2 (equipe Nest) | 7,1 mi | Cron, intervalos e timeouts. |
| `@nestjs/core` ≥ 12.1: `app.enableCsrfProtection()` | Adotar | 12.6.3 | 14/05/2017 | 26/11/2026 | `@nestjs/common` ^12 | 1 (conta da organização Nest) | 24,4 mi | CSRF embutido, sem pacote. Entrou na 12.1.0 (23/09/2026); herda o anel do `@nestjs/core`. Limitações abaixo. |
| `@nestjs/cache-manager` | Adotar | 12.0.5 | 05/04/2023 (já 1.0.0) | 13/11/2026 | `@nestjs/core`/`common` ^9 a ^12, `rxjs` ^7.8, `cache-manager` ≥ 6, `keyv` ≥ 5 | 2 (equipe Nest) | 3,3 mi | Cache da doc oficial. Os peers obrigatórios `cache-manager` e `keyv` herdam este anel (régua: dependência obrigatória de pacote oficial em Adotar). |
| `cache-manager` | Adotar | 7.2.9 | 07/04/2013 (1.0.0 em 23/05/2015) | 27/06/2026 | nenhuma | **1** | 6,2 mi | Adotar **por herança do `@nestjs/cache-manager`**: última release 27/06/2026 (dentro de 6 meses) e nenhum advisory aberto (registro, 27/11/2026). Usado sozinho, fora do par, fica em Avaliar: um mantenedor só (uma pessoa publica e fez 93 dos 100 commits dos últimos 6 meses, GitHub, 27/11/2026). |
| `keyv` | Adotar | 6.1.0 | 07/07/2017 (1.0.0 em 02/08/2017) | 06/10/2026 | nenhuma | 2 no registro | 220,9 mi | Adotar **por herança do `@nestjs/cache-manager`**: última release 06/10/2026 (dentro de 6 meses) e nenhum advisory aberto (registro, 27/11/2026). Usado sozinho, fora do par, fica em Avaliar: o mantenedor do `cache-manager` concentra quase todos os commits, e o segundo nome no registro não tem atividade recente. |
| `ai` (AI SDK) | Adotar | 7.0.183 | nome desde 2014; major 7 em 25/06/2026 | 26/11/2026 | `zod` ^3.25.76 ou ^4.1.8 | 5 (Vercel) | 44,8 mi | Padrão para IA enquanto o `@nestjs/ai` estiver em Experimentar. É peer dep do próprio `@nestjs/ai`. |
| `@ai-sdk/<provedor>` (ex.: `@ai-sdk/anthropic`, `@ai-sdk/openai`) | Adotar | 4.0.110 (`anthropic`), 4.0.125 (`openai`) | 12/04/2024 (1.0.0 em 18/11/2024); major 4 em 25/06/2026 | 26/11/2026 | `zod` ^3.25.76 ou ^4.1.8 | 2 no registro | 23,0 mi (`anthropic`), 24,1 mi (`openai`) | Pacote do provedor para o AI SDK, na mesma major do `ai` 7. Organização por trás (repositório `vercel/ai`, o mesmo do `ai`). Outro provedor da família: confira pela régua. Uso em [ai.md](ai.md). |
| `@ai-sdk/mcp` | Adotar | 2.0.106 | 24/10/2025 (1.0.0 em 22/12/2025) | 26/11/2026 | `zod` ^3.25.76 ou ^4.1.8 | 2 no registro | 9,7 mi | Cliente MCP do AI SDK (`createMCPClient`), para consumir servidor MCP externo, com o transporte HTTP embutido (nunca o da v1). Organização por trás (repositório `vercel/ai`). Uso em [ai-tools.md](ai-tools.md) § 6. |
| `@nestjs/bullmq` | Adotar | 12.0.2 | 02/03/2022 (1.0.0 em 09/11/2022) | 13/11/2026 | `bullmq` ^3 a ^6, `@nestjs/core`/`common` ^10 a ^12 | 2 (equipe Nest) | 3,1 mi | Fila da doc oficial (`techniques/queues`; o `@nestjs/bull` está em manutenção). A doc manda instalar junto `bullmq` e `ioredis`, que herdam este anel e também cumprem Adotar sozinhos. Uso para agente longo em [ai-tools.md](ai-tools.md) § 5. |
| `bullmq` | Adotar | 6.7.10 | 04/04/2015 (1.0.1 em 27/10/2019) | 24/11/2026 | opcionais: `ioredis`, `redis` ou `pg` (backend) | 1 no registro, organização Taskforce.sh | 13,4 mi | Organização por trás e dois mantenedores com commits nos últimos 6 meses (GitHub, 27/11/2026). |
| `ioredis` | Adotar | 6.1.0 | 28/03/2015 | 23/11/2026 | nenhuma | 4 (Redis) | 43,6 mi | Cliente Redis que a doc da fila manda instalar. |
| `@fastify/csrf-protection` | Adotar | 8.0.2 | 13/05/2022 | 09/10/2026 | nenhuma | 3 (equipe Fastify) | 191 mil | Alternativa **com token**, só no adapter Fastify, para navegador muito antigo. |
| `argon2` | Avaliar | 0.45.2 | 19/12/2015 | 03/11/2026 | nenhuma | **1** | 3,6 mi | Hashing citado pela doc como alternativa. 0.x e um mantenedor só (publica e fez quase todos os commits). Módulo nativo. |
| `bcrypt` | Avaliar | 6.0.0 | 21/02/2011 (1.0.0 em 05/12/2016) | **11/05/2025** | nenhuma | 5 (organização) | 7,9 mi | Hashing citado pela doc como alternativa. Sem release há mais de 6 meses: não cumpre Adotar, e o repositório segue com commits em 2026 (não é abandonado). Lê só os primeiros 72 bytes da senha; módulo nativo. |
| `csrf-csrf` | Avaliar | 4.1.0 | 24/09/2022 | 01/11/2026 | nenhuma | **1** | 309 mil | Alternativa **com token** no Express, citada pela doc. Cai em Avaliar por ter um mantenedor só: uma pessoa publica e fez quase todos os commits (GitHub, 27/11/2026). |
| `pgvector` (helper npm do pgvector) | Avaliar | 0.3.1 | 18/06/2021 | 04/11/2026 | nenhuma | **1** | 1,1 mi | 0.x e um mantenedor só (publica no registro e fez todos os 100 commits dos últimos 6 meses, GitHub, 27/11/2026). **Não é necessário:** o vetor vai como texto `'[0.1,0.2]'` (`JSON.stringify`, o mesmo que o `toSql` dele faz) com cast `::vector` no `Prisma.sql` ([ai-embeddings.md](ai-embeddings.md) § 3). A extensão do Postgres (pgvector) não é pacote npm e entra por migration. |
| `@nestjs/ai` | Experimentar | 0.0.2 | 05/11/2026 | 06/11/2026 | `@nestjs/core`/`common`/`testing` ^12, `ai` ^7, `@nestjs/workflows` e `@nestjs/resilience` < 1 | 2 (equipe Nest) | 3,6 mil | 0.0.x e 22 dias de vida. Padrão: `ai` direto. |
| `@nestjs/authentication` | Experimentar | 0.1.8 | 29/09/2026 | 26/11/2026 | `@nestjs/core`/`common`/`websockets`/`microservices` ^12, `rxjs` ^7.1, `reflect-metadata` | 2 (equipe Nest) | 31,8 mil | 0.x e 2 meses de vida. Traz o `PasswordHasher` (scrypt do `node:crypto`) que a doc indica para senha. Padrão: `scrypt` do `node:crypto` direto, com os mesmos parâmetros. |
| `@nestjs/resilience` | Experimentar | 0.0.3 | 25/09/2026 | 27/10/2026 | `@nestjs/core`/`common`/`websockets`/`microservices` ^12, `graphql` ^16 ou ^17 | 2 (equipe Nest) | 28,8 mil | 0.0.x e 2 meses de vida. |
| `@nestjs/workflows` | Experimentar | 0.0.5 | 01/10/2026 | 06/11/2026 | `@nestjs/core`/`common`/`cqrs` ^11 ou ^12 | 2 (equipe Nest) | 6,7 mil | 0.0.x e 2 meses de vida. |
| `@nestjs/mcp` | Experimentar | 0.0.5 | 04/11/2026 | 26/11/2026 | `@nestjs/core`/`common` ^12, `@modelcontextprotocol/client` e `server` ^2.4 | 2 (equipe Nest) | 29,7 mil | 0.0.x e 23 dias de vida. |
| `@modelcontextprotocol/server` | Experimentar | 2.4.0 | 01/04/2026 (2.0.0 em 27/07/2026) | 23/10/2026 | nenhuma (depende de `zod` ^4.2) | 6 (organização MCP) | 33,0 mi | SDK oficial do MCP v2 (mesmo repositório e mantenedores do `@modelcontextprotocol/sdk`). Experimentar por ter menos de 6 meses desde a primeira release estável (2.0.0 em 27/07/2026; 1ª publicação, alfa, em 01/04/2026): sobe para Adotar na reavaliação de 27/01/2027 se seguir cumprindo a régua. Advisories altos corrigidos em outubro de 2026 (GitHub Advisory Database, 27/11/2026). **Mínimo 2.3.0.** Uso em [ai-tools.md](ai-tools.md) § 6. |
| `@modelcontextprotocol/client` | Experimentar | 2.4.0 | 01/04/2026 (2.0.0 em 27/07/2026) | 23/10/2026 | nenhuma | 6 (organização MCP) | 21,1 mi | Cliente da v2. **Mínimo 2.3.0** (advisories). Para consumir servidor MCP, o padrão é o `@ai-sdk/mcp`. |
| `@modelcontextprotocol/node` | Experimentar | 2.1.2 | 01/04/2026 (2.0.0 em 27/07/2026) | 23/10/2026 | `@modelcontextprotocol/server` ^2.4 | 6 (organização MCP) | 8,8 mi | Transporte HTTP da v2 para `IncomingMessage`/`ServerResponse`. |
| `@modelcontextprotocol/express` | Experimentar | 2.0.2 | 01/04/2026 (2.0.0 em 27/07/2026) | 02/10/2026 | `express` ^4.18 ou ^5, `@modelcontextprotocol/server` ^2.3 | 6 (organização MCP) | 2,8 mi | Helpers de Express da v2. **Mínimo 2.0.2** (advisory). |
| `@modelcontextprotocol/sdk` (v1) | Evitar | 1.32.2 | 11/11/2024 (1.0.0 em 25/11/2024) | 23/10/2026 | `zod` ^3.25 ou ^4, `@cfworker/json-schema` ^4.1.1 | 5 (organização MCP) | 87,8 mi | **Substituído pela v2** (`@modelcontextprotocol/server` e `client`): o README do SDK diz que a v1 recebe correções e atualizações de segurança por pelo menos 6 meses depois de 27/07/2026. Não entra em código novo; uso existente vira issue de migração e, até lá, fica ≥ 1.32.0 (advisories altos corrigidos em outubro de 2026). |

Quatro dos cinco pacotes `@nestjs/*` em Experimentar exigem Nest 12; o `@nestjs/workflows` aceita o 11. Os `@modelcontextprotocol/*` v2 não dependem do Nest. O `harness doctor` avisa quando um deles aparece no `package.json` sem versão exata ou sem o `ignore` de minor e patch no bot (convenção `experimental-deps-guarded`). Pacote que muda de anel nesta tabela muda também a lista da convenção no harness, na mesma release.

## CSRF

O padrão é a proteção embutida `app.enableCsrfProtection()` do `@nestjs/core` ≥ 12.1 (doc oficial, `docs.nestjs.com/security/csrf`, conferida em 27/11/2026). Ela confere `Sec-Fetch-Site` e `Origin`, funciona nos adapters Express, Fastify e Node, sem pacote, cookie ou mudança no cliente, e aceita as opções `trustedOrigins` e `exclude`. Limitações que a doc lista:

- `GET`, `HEAD` e `OPTIONS` nunca são checados: handler desses métodos não muda estado;
- as origens do CORS **não** entram sozinhas em `trustedOrigins`: liste-as também;
- middleware registrado antes da proteção roda sem a checagem;
- o upgrade de WebSocket não é verificado (gateway que autentica por cookie confere o `Origin` do handshake);
- proxy que reescreve o `Host` exige ajuste (preservar o `Host` ou pôr a origem pública em `trustedOrigins`; o `X-Forwarded-Host` é ignorado).

A proteção embutida cobre os navegadores atuais. Proteção com token é a alternativa da doc só para quem precisa atender navegador muito antigo, que não manda nenhum dos dois headers:

- **Fastify:** `@fastify/csrf-protection` (Adotar), registrado em ADR do projeto que mostre o caso real de navegador antigo.
- **Express:** o `csrf-csrf` está em Avaliar e fica **bloqueado em produção** até subir de anel. Só entra por exceção explícita do dono do projeto, com ADR que mostre o caso real de navegador antigo. Sem esse ADR, o `/flow:review` acusa.

## IA

Enquanto o `@nestjs/ai` estiver em Experimentar, o padrão para IA é o AI SDK (`ai`) direto, com o `@ai-sdk/<provedor>`; como usar em [ai.md](ai.md). O `@nestjs/ai` é opção com ADR do projeto e as salvaguardas do anel; vira padrão quando chegar a Adotar (≥ 1.0 e 6 meses de vida). As regras de segurança valem nos dois caminhos.

## Fila

A solução da doc oficial (`docs.nestjs.com/techniques/queues`, conferida em 27/11/2026) é o `@nestjs/bullmq` com `bullmq` e `ioredis`, os três em Adotar. Agente de IA longo ou retomável roda como job dessa fila ([ai-tools.md](ai-tools.md) § 5). O `@nestjs/workflows` (runs duráveis) está em Experimentar: só com ADR do projeto.

## MCP

Consumir servidor MCP externo usa o `@ai-sdk/mcp` (Adotar), com o transporte HTTP embutido. Expor tools por MCP fica só com ADR do projeto: o SDK oficial v2 (`@modelcontextprotocol/server`, e `node` ou `express` para HTTP) está em Experimentar até 27/01/2027, seis meses depois da 2.0.0 estável, e o `@nestjs/mcp` também está em Experimentar. O `@modelcontextprotocol/sdk` (v1) está em Evitar para uso novo, por ter sido substituído pela v2. Como usar em [ai-tools.md](ai-tools.md) § 6.

## Busca vetorial

Embeddings vêm do AI SDK (`ai`, Adotar) com o `@ai-sdk/<provedor>` que tenha modelo de embedding (o `@ai-sdk/anthropic` não tem; o `@ai-sdk/openai` tem). Os vetores ficam no Postgres com a extensão pgvector, por migration, e o Prisma lê e escreve a coluna por SQL cru parametrizado, sem pacote npm: o helper `pgvector` está em Avaliar e não traz nada que o `JSON.stringify` com cast não faça. Com Drizzle, o tipo `vector` é nativo do `drizzle-orm`. O limite de taxa de saída (`outboundRateLimit`) do `@nestjs/resilience` está em Experimentar: sem ele, a indexação usa o `limiter` do worker do BullMQ e o retry do SDK, e o limite por tokens fica como limitação registrada. Como usar em [ai-embeddings.md](ai-embeddings.md).

## Hashing e cifra

A doc oficial (`docs.nestjs.com/security/encryption-hashing`, conferida em 27/11/2026) indica o `PasswordHasher` do `@nestjs/authentication` para senha, e ele está em Experimentar. Pela ordem de decisão, o padrão é o mesmo algoritmo sem o pacote: `scrypt` do `node:crypto` com N=2^17, r=8, p=1 (cerca de 128 MiB por hash), salt aleatório guardado junto do hash e comparação com `timingSafeEqual`. `argon2` e `bcrypt` estão em Avaliar: só com ADR do projeto e a exceção do dono. Cifra usa o `node:crypto` (algoritmo autenticado, como `aes-256-gcm`), sem pacote.

## Cache

A solução da doc é o `@nestjs/cache-manager` (Adotar), com os peers obrigatórios `cache-manager` e `keyv`, que herdam o anel dele enquanto tiverem release nos últimos 6 meses e nenhum advisory alto ou crítico aberto (confira na reavaliação da tabela). Use os três juntos, como a doc manda, sem ADR. Usar `cache-manager` ou `keyv` sozinhos, fora do par, é Avaliar.

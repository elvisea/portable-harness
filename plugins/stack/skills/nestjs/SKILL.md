---
name: nestjs
description: Regras para escrever ou revisar código NestJS — estrutura por caso de uso (um controller com handle(), um service com execute() e um docs com applyDecorators por rota, spec por controller e por service), arquitetura em camadas (controller → service → repository → Prisma, com select, builder Prisma e mapper), módulos coesos, injeção de dependência por construtor, DTO com class-validator e ValidationPipe, exceções de domínio mapeadas para HTTP num filtro, configuração centralizada sem process.env espalhado, Prisma (generate, migrate dev vs deploy), testes unitários e e2e, Swagger. Use ao ligar Sentry ou GlitchTip; ao chamar LLM ou IA no backend Nest ("chamar Claude/OpenAI no backend", "integrar um modelo de linguagem", "saída estruturada do LLM", "IA na API", "dar tools ao LLM", "agente com aprovação humana", "chat com streaming no Nest", "servidor MCP no Nest", "gerar embeddings", "busca semântica", "busca vetorial com pgvector", "RAG no Nest"); antes de escrever infraestrutura própria num projeto Nest ("preciso de rate limit", "fazer um guard de CSRF", "hashear/criptografar senha", "cache", "agendar tarefa", "tem pacote pronto para X no Nest?"); e ao criar ou alterar módulo, rota, caso de uso, controller, service, docs do Swagger, repository, select, builder, mapper, DTO, guard, filtro, config ou schema Prisma num projeto Nest, ou ao migrar service que injeta PrismaService para repository. NÃO use para Next.js (use stack:nextjs), para schema Zod compartilhado com o front (use monorepo:contracts), para gerar a estrutura de um módulo novo (use stack:scaffold), para gerar o guia de testes do projeto (use stack:test-guide) nem para IA no frontend ou fora do Nest (chat no Next.js, script, outro backend), nem para classificar pacote sem implementar nada, do Nest ou não (use qa:deps-update).
argument-hint: "[tópico, ex.: architecture | dto | errors | config | prisma | tests | ai | ai-tools | ai-embeddings | ai-eval-fake]"
---

# NestJS

Regras do projeto (`AGENTS.md`, `.harness/review.md`) e o módulo de referência (`stack.reference` no `.harness/config.json`) vencem as gerais abaixo, com uma exceção: a estrutura por caso de uso e as camadas de dados só cedem a ADR do projeto (`docs/adr/`). A referência define nomes e forma concreta, não a granularidade. Confira a API na versão instalada (`node -p "require('@nestjs/core/package.json').version"`; doc via Context7) antes de usar algo novo.

**Estrutura por caso de uso:** cada rota tem o seu `controllers/<acao>-<recurso>.controller.ts` (método `handle()`), o seu `services/<acao>-<recurso>.service.ts` (método `execute()`) e o seu `docs/<acao>-<recurso>.docs.ts` (`applyDecorators`), cada um com spec. Nada de um controller e um service por módulo. Forma e exemplo em [references/architecture.md](references/architecture.md) §2. Divergência só com ADR do projeto.

**Arquitetura de acesso a dados:** o padrão do harness está em [references/architecture.md](references/architecture.md), para qualquer ORM (Prisma detalhado, equivalentes no Drizzle): só o repository injeta o client do banco; `select` e builder ficam em `repositories/`; mapper em `mappers/`, no service. Leia antes de criar ou alterar repository, select, builder, mapper ou service que toca banco. Divergência só com ADR do projeto.

**Constantes:** limite, prazo, TTL ou tamanho vira constante nomeada com a unidade, no menor alcance que cobre os usos, nunca num `constants.ts` global: [references/constants.md](../../references/constants.md), comum à API e ao front.

A skill comunitária `nestjs-best-practices` (repositório `kadajett/agent-nestjs-skills`) complementa esta com regras detalhadas de arquitetura, segurança e performance. Use as duas; em conflito, vale o projeto.

## Framework primeiro

**Antes de escrever qualquer serviço de infraestrutura próprio** (guard, store, interceptor, wrapper, cliente, escrita direta em tabela de biblioteca), consulte a doc oficial do NestJS da versão instalada: pelo Context7 quando o MCP estiver disponível, senão a página em `docs.nestjs.com`. Use a solução que a doc indica, pela ordem de decisão e pelo anel de [references/packages.md](references/packages.md) (critérios no `qa:deps-update` → `references/adoption.md`).

| Necessidade | Solução (ponto de partida; anel no [packages.md](references/packages.md)) |
| --- | --- |
| Rate limit | `@nestjs/throttler` (`ThrottlerModule` + `ThrottlerGuard`; storage próprio só pela interface `ThrottlerStorage`) |
| CSRF | `app.enableCsrfProtection()` do `@nestjs/core` ≥ 12.1; limitações e alternativa com token na seção CSRF do `packages.md` |
| Hashing de senha | `scrypt` do `node:crypto` com os parâmetros da doc (N=2^17, r=8, p=1), comparação com `timingSafeEqual`; `@nestjs/authentication` (`PasswordHasher`), `argon2` e `bcrypt` conforme o anel |
| Cifra | `node:crypto` (`createCipheriv` com algoritmo autenticado, como `aes-256-gcm`; chave por `scrypt` ou do cofre) |
| Configuração | `@nestjs/config` (§5) |
| Agendamento | `@nestjs/schedule` |
| Cache | `@nestjs/cache-manager`, com os peers `cache-manager` e `keyv` que a doc manda instalar |
| Transação | base única `PrismaRepository`/`DrizzleRepository` ([references/architecture.md](references/architecture.md) §6) |
| IA (LLM) | AI SDK `ai` + `@ai-sdk/<provedor>`, modelos por nome no `customProvider`, políticas do SDK ([references/ai.md](references/ai.md)); `@nestjs/ai` só com ADR |
| Modelo falso no ambiente de avaliação | `MockLanguageModelV4` nos mesmos nomes, por `AI_FAKE_SCRIPT` com a trava de produção na config ([references/ai-eval-fake.md](references/ai-eval-fake.md)) |
| Tools e agentes de IA | `tool()` do AI SDK em `<feature>.tools.ts`, chamando o service, com tenant e usuário no `toolsContext`; aprovação por `toolApproval` ([references/ai-tools.md](references/ai-tools.md)) |
| Embeddings e busca vetorial | `embedMany` do AI SDK com o modelo por nome em `embeddingModels` e dimensão registrada; pgvector com índice HNSW na migration, busca no `<entidade>.sql.ts` com tenant e modelo no `WHERE`; indexação por job do `@nestjs/bullmq` ([references/ai-embeddings.md](references/ai-embeddings.md)) |
| Fila e job longo | `@nestjs/bullmq` + `bullmq` + `ioredis` (doc oficial, `techniques/queues`); `@nestjs/workflows` só com ADR |
| MCP | `@ai-sdk/mcp` para consumir; expor só com ADR (`@modelcontextprotocol/server` v2 e `@nestjs/mcp` em Experimentar) |
| Auth | a API ou o adapter do provedor adotado no projeto; nunca escrita direta nas tabelas da biblioteca de auth (usuários, contas, sessões), nem no seed |

- A tabela é ponto de partida, não lista fechada: necessidade fora dela (upload, eventos, health check, WebSocket) também começa pela doc oficial.
- **Desviar** da solução da doc exige motivo registrado: ADR do projeto ou a `spec.md` § 8 da feature. Com usuário presente, pergunte antes de escrever o código próprio. Sem usuário (subagente ou sessão `claude -p`, sem ninguém para responder; um orquestrador interativo pergunta, mesmo com `--yes`, que autoriza commits, não desvios), registre como hipótese e pare a fase em vez de seguir com a implementação própria.
- Pacote em Experimentar (`@nestjs/ai`, `@nestjs/authentication`, `@nestjs/resilience`, `@nestjs/workflows`, `@nestjs/mcp`, `@modelcontextprotocol/*` v2) não é padrão: só com ADR do projeto, versão exata, uso isolado num módulo, testes e em feature nova. Para IA, o padrão é o AI SDK (`ai`) direto ([references/ai.md](references/ai.md)).

## 1. Módulos

- Um módulo por contexto de negócio, coeso. Ele exporta só o que outros módulos precisam (normalmente um service ou uma interface).
- Sem import circular entre módulos; `forwardRef` é sinal de fronteira errada.
- Infra compartilhada (Prisma, config, logger, filas) em módulos próprios, importados onde preciso; `@Global()` só para o que é realmente global.
- Registro de módulo novo no módulo raiz, na ordem que o arquivo já usa.
- Arquivos que toda feature edita (seed de dev, catálogo de erros, schema, módulo raiz, contas de dev) conflitam entre branches paralelas: um arquivo por feature ou domínio e um índice que só lista ([references/registry-files.md](references/registry-files.md)).

## 2. Injeção de dependência

- Dependência pelo **construtor**, `private readonly`. Nada de `new Service()` dentro de outro service.
- Repository: a **classe concreta** em `providers` (a interface `IXRepository` documenta o contrato; o teste mocka a classe). Token (`{ provide: X_REPOSITORY, useClass: … }` + `@Inject`) só quando houver mais de uma implementação real, como gateway externo com fake. Detalhes em [references/architecture.md](references/architecture.md).
- Controller fino, uma rota: recebe, valida (DTO), chama o `execute()` do service do caso de uso e devolve. Regra de negócio no service; acesso ao banco no repository.

## 3. DTO e validação

- `ValidationPipe` global com `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`.
- Todo corpo, query e param tem DTO com `class-validator` e, quando preciso, `class-transformer` (`@Type(() => Number)` em query).
- DTO de resposta separado da entidade do banco: nunca devolva o model Prisma cru (vaza campo interno, senha, `deletedAt`). Use um mapper: função pura em `mappers/`, chamada pelo service. O repository não devolve DTO.
- `PartialType`/`PickType`/`OmitType` do `@nestjs/swagger` (não do `@nestjs/mapped-types`) para manter o Swagger correto.
- Paginação com limite máximo validado.

## 4. Erros

- O domínio lança **exceções de domínio** (`UserNotFoundError`, `EmailAlreadyUsedError`), sem conhecer HTTP.
- **Um** lugar mapeia domínio → HTTP (404, 409, 422) e erros conhecidos do Prisma (`P2002` → 409, `P2025` → 404; com mais de um campo único na tabela, `P2002` se distingue pelo campo violado, para o código de erro dizer qual): o filtro de exceção (`@Catch()`) ou um util chamado pelo service, conforme o `AGENTS.md`. O repository não traduz erro.
- Resposta de erro sem stack nem mensagem interna; detalhe vai para o log com contexto (o valor recebido e o formato esperado).
- Nada de `try/catch` que engole erro e devolve `null`.
- **IA:** erro do provedor vira 503 no mesmo filtro, sem logar o prompt ([references/ai.md](references/ai.md) §6).
- **Rastreio de erros** (SDK do Sentry, servidor compatível, sem PII e no-op sem DSN): [references/error-tracking.md](references/error-tracking.md).

## 5. Configuração

- `@nestjs/config` com schema validado na inicialização (zod ou Joi): app não sobe com config inválida.
- Acesso por `ConfigService` tipado ou por objetos de config com `registerAs`. **Nada de `process.env` fora do módulo de config**, exceto no `instrument.ts` ([references/error-tracking.md](references/error-tracking.md)).
- Segredo só em env/cofre; `.env.example` com placeholders.

## 6. Prisma

Detalhes em [references/prisma.md](references/prisma.md). O essencial:

- **NestJS 12:** os pacotes `@nestjs/*` são só ESM. O Jest exige Node 24.9+ para carregá-los (ou migre os testes para Vitest), e o `@nestjs/cli`/`schematics` 12 pedem TypeScript 6. Subir do 11 é migração de plataforma: runtime, CI, Docker e lockfile juntos (`qa:deps-update` → `references/major-migration.md`).
- `prisma generate` depois de mudar o schema e no build/CI (o client gerado não é versionado, salvo regra do projeto), por um script `db:generate`; em monorepo com Turborepo, tarefa `db:generate` da qual build, typecheck e test dependem ([references/prisma.md](references/prisma.md)).
- **`migrate dev`** só em desenvolvimento (cria migration e pode resetar o banco local). **`migrate deploy`** em CI, staging e produção.
- Nunca `migrate reset` nem `db push --accept-data-loss` em banco compartilhado.
- Migration revisada antes do PR: o SQL gerado é o que vai rodar.
- Consultas com `select` explícito, em constantes de `<entidade>.select.ts`; `where`/`data` com regra (filtro, busca, escopo fail-closed, soft delete com `ACTIVE_X_WHERE`, `connect`) em `<entidade>-prisma.builder.ts` com spec (§2); transação via `runInTransaction` do repository para escrita em mais de uma tabela, com `tx` repassado; o método vem da base única `PrismaRepository` e nenhum repository o reimplementa (ver [references/architecture.md](references/architecture.md) §5–6).

**Docker:** a imagem de produção parte do modelo `templates/docker/nest/` do plugin (`Dockerfile`, `entrypoint.sh` com a migração, `.dockerignore`). O que ele garante, os ajustes (porta, health, Drizzle, sem banco, gerenciador) e como conferir estão em [references/docker.md](references/docker.md).

## 7. Segurança

- Guard de autenticação global com exceção explícita (`@Public()`); autorização por papel ou dono do recurso no service ou num guard dedicado.
- Busca por `id` **e** dono/tenant (evita IDOR).
- `helmet`, CORS com lista de origens vinda da config, rate limit (`@nestjs/throttler`) em login e endpoints caros.
- Nada de `$queryRawUnsafe` com entrada do usuário.

## 8. Testes

- **Unitário** (`*.spec.ts`): uma spec por controller e uma por service. A do service cobre regra e erros, com o repository mockado como objeto (`{ findById: vi.fn() } as unknown as XRepository`) ou por `overrideProvider`; nunca imitando o client do Prisma. Builder e mapper com spec sem mock.
- **e2e** (`test/*.e2e-spec.ts`) com `supertest` sobre o app real e banco de teste isolado (schema ou banco por execução; `migrate deploy` antes). Requisições simultâneas (teste de corrida) precisam do servidor ouvindo numa porta (`app.listen(0)` e `request(url)`): com `request(app.getHttpServer())` sem listen, cada chamada sobe e derruba o servidor e as requisições em paralelo falham de forma intermitente.
- Bug corrigido vem com teste de regressão. Nenhum teste enfraquecido para passar.

## 9. Swagger

- `@ApiTags` no controller. Operação e respostas (`@ApiOperation`, `@ApiOkResponse({ type })`, os erros que o service lança) num decorator composto por rota: `docs/<acao>-<recurso>.docs.ts` com `applyDecorators(...)`, reexportado em `docs/index.ts`. O controller usa `@<Acao><Recurso>Docs()`, sem `@ApiOperation` solto.
- DTOs com `@ApiProperty`.
- Documento gerado no bootstrap; desligado ou protegido em produção conforme o projeto.

## 10. Gates

`gates` (plugin `flow`). O `lint` padrão do Nest roda com `--fix`: o projeto precisa de um `lint:check` sem a flag para servir de gate.

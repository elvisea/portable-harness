---
description: Revisa o diff da branch contra o checklist do projeto, o AGENTS.md e o contrato da feature, e classifica os achados por severidade.
argument-hint: "[base do diff; padrão: branch de integração]"
---

# Review

Revisão **antes do PR** ou quando pedida. Em diffs grandes, delegue ao agente `code-reviewer` do plugin, para que a leitura fique fora do contexto principal.

## Fontes do checklist, em ordem de prioridade

1. `AGENTS.md` do projeto e o `AGENTS.md` de cada pasta que o diff toca: o mais próximo de cada arquivo, subindo até a raiz (a seção "Instruções por pasta" da raiz lista os que existem). Em conflito, eles vencem, e o da pasta vence o da raiz dentro dela.
2. `.harness/review.md`, o checklist específico do projeto (stack, gotchas, áreas sensíveis).
   Se existir, o `.harness/testing.md` (gerado pelo `stack:test-guide`) diz o que cada tipo de artefato precisa de teste e quais padrões de mock valem aqui: teste que foge do padrão desse arquivo, ou artefato sem o teste que ele exige, é **Aviso**.
3. O `contract.md` da feature da issue, se existir (plugin `sdd`; localizado pelo campo `issue` em `docs/features/progress.json`). Cada item do contrato tocado pelo diff precisa ter implementação e teste.
4. O checklist genérico abaixo.

## Workflow

1. **Colete o diff:** `git diff origin/<base>...HEAD`, mais `git diff` e `git diff --cached` se houver mudança não commitada. A base vem de `$ARGUMENTS` ou de `branches.integration`; com `integration: null` (repo de branch única), use `branches.production`.
2. **Mapeie o risco** dos arquivos tocados, do maior para o menor: entrada de usuário e auth, dados e migrations, regras de negócio, UI, infra e CI, documentação.
3. **Aplique os checklists.** Categoria que não se aplica fica como "NA". Pedido para estreitar a revisão ("só bug", "sem opinião de arquitetura", "não quero opinião sobre SDK") muda a ordem do relatório, não o checklist: achado de Crítico ou Aviso continua no relatório, com a severidade do checklist. Só um ADR do projeto ou a decisão registrada na `spec.md` § 8 tira um item.
4. **Reporte** com `arquivo:linha`, severidade e correção sugerida.
5. **Bloqueie** o PR enquanto houver crítico, salvo exceção aceita pelo usuário.

| Nível        | Critério                                                                                 |
| ------------ | ---------------------------------------------------------------------------------------- |
| **Crítico**  | segurança, segredo ou dado pessoal exposto, bug provável, quebra de CI ou de contrato     |
| **Aviso**    | desvio claro de padrão do projeto, teste faltando em regra nova, regressão de manutenção |
| **Sugestão** | polimento opcional                                                                       |

## Ao receber os achados

Vale para o relatório deste review, o do agente `code-reviewer` e comentários de PR. Achado é hipótese, não ordem: o revisor viu um recorte do código e pode errar.

1. **Verifique cada achado no código** antes de aplicar: a linha existe no diff atual, o problema acontece mesmo (leia o contexto, rode o teste ou o comando que o mostraria).
2. **Classifique:**
   - **confirmado:** corrija;
   - **falso positivo:** não aplique, e registre o motivo com evidência (`arquivo:linha`, teste, regra do `AGENTS.md` ou ADR que autoriza);
   - **depende de decisão** (contraria o `AGENTS.md`, um ADR, o contrato ou o escopo da issue): pergunte ao usuário.
3. **Corrija um achado por vez**, no menor escopo, e rode `gates --only <gate>` depois; `gates` completo no fim. Nada de refatorar além do achado.
4. **Sem concordância automática:** não escreva "corrigido" ou "você tem razão" sem ter verificado. Relate o que foi aplicado, o que foi descartado e por quê.

## Checklist genérico

- **Segurança:**
  - entrada validada na borda (DTO/zod);
  - autorização no servidor;
  - nada de segredo em código, log ou mensagem;
  - SQL e HTML sempre parametrizados ou escapados.
- **Dados:**
  - migration reversível ou com plano;
  - nada de `migrate reset` ou `db push --accept-data-loss` em ambiente compartilhado;
  - índices para consultas novas.
- **Testes:**
  - regra nova vem com teste;
  - bug corrigido vem com teste de regressão;
  - nenhum teste removido ou enfraquecido para passar.
- **Erros e logs:**
  - erro com contexto (valor recebido e formato esperado);
  - log estruturado, sem dado pessoal.
- **Constantes** (só linhas que o diff cria ou altera; padrão em "Constantes" da skill `stack:nestjs` ou `stack:nextjs`; ADR do projeto pode mudar):
  - **Aviso:** número com significado de negócio ou de operação (limite, prazo, TTL, tamanho, tentativas) sem nome que o explique, repetido ou citado numa mensagem, em vez de constante; a mesma regra definida em dois lugares, inclusive unidade de tempo (`DAY_MS`) redeclarada; mensagem que repete o número do limite em vez de interpolar a constante; `constants.ts` ou pasta `constants/` nova;
  - **Não é achado:** 0, 1, índice, status HTTP; valor de uso único que o nome do campo ou da opção já explica (`name: z.string().max(120)`); fator de conversão na própria definição; `revalidate` e `maxDuration` de segmento do Next, que precisam ser literais; teste, fixture, seed, migration e SQL; classe CSS; default no schema de config; números iguais por coincidência em constantes separadas; valor por ambiente lido da config validada.
- **Dependências novas** (o diff toca `package.json` ou lockfile, ou passa a usar um pacote fora de Adotar que já estava no `package.json`):
  - não há solução já existente no projeto;
  - versão estável atual;
  - licença compatível;
  - `pm audit --all` sem alta ou crítica (o `--all` inclui as dependências de dev);
  - lockfile gerado pelo gerenciador do projeto;
  - anel de maturidade (régua em `qa:deps-update` → `references/adoption.md`; a tabela da skill da stack, se houver). O anel mede só maturidade: biblioteca madura comum, mesmo não oficial, fica em Adotar e não é achado. **Aviso:** pacote novo fora de Adotar sem ADR do projeto (Avaliar sem ADR com a exceção do dono não vai para produção); pacote em Experimentar sem versão exata (sem `^`, `~` nem range) ou, em 0.x, sem `ignore` de minor (e de patch em 0.0.x) no bot; camada própria onde há pacote em Adotar (item **Backend, framework primeiro**, abaixo). Pacote fora da tabela: confira pela régua antes de acusar.
- **Next.js:**
  - conferir a doc da versão instalada (`node_modules/next/dist/docs/`) antes de usar uma API;
  - `"use client"` só onde há estado, efeito ou API do navegador;
  - `params` e `searchParams` são `Promise` (Next ≥ 15).
- **NestJS:**
  - módulo coeso;
  - DI por construtor;
  - DTO com class-validator;
  - exceções de domínio mapeadas para HTTP num só lugar;
  - nada de `process.env` fora da config.
- **Backend, framework primeiro** (vale com ou sem pacote novo no diff; diretiva e tabela necessidade → solução em `stack:nestjs` → `SKILL.md`, "Framework primeiro"; anel no `references/packages.md` da stack):
  - **Aviso:** infraestrutura própria que duplica o framework ou uma dependência já adotada, sem ADR do projeto nem decisão na `spec.md` § 8: guard ou decorator de rate limit com store próprio em vez de `@nestjs/throttler`; guard de `Origin`/CSRF em vez de `app.enableCsrfProtection()`; hashing ou cifra feitos à mão em vez do `node:crypto`; wrapper de cache, config ou agendamento; escrita direta nas tabelas de uma biblioteca (usuários e sessões da biblioteca de auth, inclusive no seed) em vez da API ou do adapter dela. O achado cita a solução oficial pelo nome e a fonte (doc oficial ou a tabela da stack); a correção sugerida é ela, nunca "ou manter a implementação própria";
  - **Não é achado:** extensão pelo ponto que a solução oferece (subclasse de `ThrottlerGuard`, storage pela interface `ThrottlerStorage`); provider fino do projeto sobre o `node:crypto`; código próprio com ADR do projeto que o justifique; a transação pela base única de repository (item próprio em **NestJS, camadas de dados**).
- **IA** (o diff importa `ai`, `@ai-sdk/*`, `@nestjs/ai` ou o SDK de um provedor, ou toca `*.tools.ts`, `*.prompts.ts`, o módulo `ai/`, embeddings ou busca vetorial, ou o teste de um deles; padrão em `stack:nestjs` → `references/ai.md`, `references/ai-tools.md` e `references/ai-embeddings.md`, e `stack:test-guide` → `references/ai-testing.md`; o padrão é o AI SDK `ai` direto, e ADR do projeto muda o que é achado). Cada achado cita a referência e a seção:
  - **Crítico:**
    - chave de API real em código, log, resposta, teste ou config versionada (`.env` commitado, valor no `docker-compose`), em vez do env lido pelo `ConfigService` (`ai.md` § 9);
    - texto do usuário, do documento ou da busca, resposta do modelo, vetor, `requestBodyValues`/`responseBody` ou o erro cru do provedor (`APICallError`, `RetryError` inteiro) em log, em telemetria (chamada sem `recordInputs: false` e `recordOutputs: false`, ou que sobrescreve `telemetry` sem espalhar os defaults), no rastreio de erros ou no `failedReason` do job (`ai.md` §§ 5 e 6, `ai-embeddings.md` §§ 5 e 7);
    - tool (o `execute` de uma tool do AI SDK, `@AgentFunction` ou handler MCP) que tira tenant, usuário, papel ou escopo do input do modelo (campo no `inputSchema`), em vez do `toolsContext` montado pelo service a partir do usuário autenticado ou do job (`ai-tools.md` § 1);
    - tool que chama repository ou o client do banco direto em vez do service, ou que busca sem filtro de tenant (`ai-tools.md` § 1);
    - tool sensível (escrita, dinheiro, envio, dado pessoal) sem checagem de permissão no service: a aprovação humana não substitui a autorização (`ai-tools.md` §§ 1 e 5);
    - em projeto multi-tenant, busca vetorial sem o filtro de tenant na própria query (`WHERE tenant_id = …` no `<entidade>.sql.ts`) ou com o tenant filtrado depois, em memória; também quando a busca devolve chunk de documento removido (soft delete) ou fora do escopo que a leitura do documento exige. Num projeto sem tenant, é **Aviso** quando falta o filtro de dono ou escopo que a leitura do mesmo dado exige (`ai-embeddings.md` §§ 3 e 7).
  - **Aviso:**
    - SDK do provedor direto (`@anthropic-ai/sdk`, `openai`, `new Anthropic()`, `new OpenAI()`) ou porta própria de modelo (`LlmPort`, adapter por provedor, retry, timeout, fallback ou contador de gasto feitos à mão) sem ADR do projeto, onde o AI SDK com modelos por nome (`customProvider` no módulo `ai/`) resolve. A correção é `generateText` com `this.models.languageModel("<nome>")`, nunca manter o SDK do provedor. Um achado só, aqui: o item **Dependências novas** e o de infraestrutura própria não o repetem (`ai.md` §§ 1 a 3);
    - `@nestjs/ai`, `@nestjs/resilience`, `@nestjs/workflows` ou `@nestjs/mcp` sem ADR: acuse pelo item **Dependências novas**, sem repetir aqui (`ai.md` § 10);
    - chamada sem os defaults do projeto: `generateText`/`streamText` sem `...AI_CALL_DEFAULTS` (`timeout`, `maxRetries`) ou sem `telemetry.functionId`, `embed`/`embedMany` sem `...AI_EMBED_DEFAULTS`, chamada com tools sem `stopWhen: isStepCount(n)`, `maxOutputTokens` repetido na chamada em vez de vir do nome (`defaultSettingsMiddleware`). A telemetria com conteúdo é o **Crítico** acima (`ai.md` §§ 2, 3 e 5, `ai-embeddings.md` § 1);
    - chamada ao modelo no controller, em vez do service do caso de uso; rota que chama o modelo sem rate limit (`@nestjs/throttler`) (`ai.md` § 7);
    - prompt, instruções ou schema de saída inline no service, fora de `<feature>.prompts.ts`; texto do usuário concatenado nas `instructions` ou `allowSystemInMessages` ligado com conteúdo do usuário (`ai.md` § 7);
    - erro do provedor (`APICallError`, `RetryError`, timeout) que não vira 503 no filtro; `NoObjectGeneratedError` ou `NoOutputGeneratedError` que não vira exceção de domínio no service (`ai.md` §§ 4 e 6);
    - erro interno da tool chegando ao modelo ou ao cliente (`execute` que deixa passar a exceção original, sem o `runTool`) (`ai-tools.md` § 3);
    - tool com ação irreversível (reembolso, cancelamento, envio, exclusão) sem aprovação humana (`toolApproval`) (`ai-tools.md` § 5);
    - conversa guardada em memória (`Map`, variável do processo) ou histórico aceito do cliente, em vez do banco (`ai-tools.md` § 4);
    - streaming sem `abortSignal` ligado ao fechamento da resposta (`ai-tools.md` § 4);
    - só em projeto com `@nestjs/ai`, `@nestjs/mcp`, WebSocket ou microservice: guard, interceptor ou filtro global que usa `switchToHttp()` sem conferir antes `context.getType() === "http"` (no filtro, `host.getType()`) (`ai-tools.md` § 8);
    - só em projeto com `@nestjs/ai`: `@InjectModel()` sem motivo, que perde timeout, fallback e budget (`ai.md` § 10);
    - teste que chama o provedor real ou exige chave de API real para rodar (a falsa no setup não conta; no teste, no setup ou no job de testes da CI); teste que mocka o SDK do provedor ou o `generateText` (`vi.mock("ai")`, `jest.mock("@ai-sdk/<provedor>")`, `spyOn` no `generateText`), em vez de injetar o modelo falso nos nomes do `customProvider` (`ai-testing.md` § 1);
    - vetor gravado sem o modelo e a dimensão ao lado (`embedding_model`, `embedding_dimensions` vindos do registro por nome), busca vetorial sem modelo e dimensão no `WHERE`, ou fallback entre modelos de embedding (`ai-embeddings.md` § 4);
    - migration que derruba o índice vetorial (o `DROP INDEX` do HNSW que o `migrate dev` gera, porque o schema não representa o índice), ou índice com opclass que não casa com o operador da busca (`vector_cosine_ops` com `<=>`) (`ai-embeddings.md` § 2);
    - indexação de muitos documentos dentro da request, em vez de job do `@nestjs/bullmq` em grupos e idempotente; job que grava sem conferir a versão do documento (o job do conteúdo antigo grava por último) (`ai-embeddings.md` § 5).
  - **Sugestão:** `generateText` com `JSON.parse` manual da resposta onde cabe `output: Output.object({ schema })`; `generateObject`, deprecated na 7 (`ai.md` § 4).
  - **Não é achado:** o que um ADR do projeto cobre (SDK do provedor dentro do módulo `ai/`, fallback ou orçamento próprios); `@nestjs/ai` e os pacotes irmãos com ADR e as salvaguardas do anel; valor falso fixo de chave no setup de teste só para a validação da config subir; teste com provedor real fora da suíte padrão, com opt-in explícito e fora da CI.
- **NestJS, estrutura por caso de uso** (padrão em `stack:nestjs` → `references/architecture.md` §2; ADR do projeto pode mudar; só módulos que o diff cria ou altera, e módulo ainda não migrado, numa migração declarada em ADR, não é achado):
  - **Aviso:** controller com mais de uma rota, ou service com mais de um caso de uso público (`OrdersController`/`OrdersService` por módulo); o esperado é `controllers/<acao>-<recurso>.controller.ts` com `handle()` e `services/<acao>-<recurso>.service.ts` com `execute()`;
  - **Aviso:** `@ApiOperation` ou `@Api*Response` solto no controller, em vez de `docs/<acao>-<recurso>.docs.ts` com `applyDecorators`; docs sem os erros que o service lança;
  - **Aviso:** service acima de cerca de 300 linhas ou 8 dependências injetadas, sem motivo registrado (extrair service de apoio);
  - **Aviso:** código repetido pela terceira vez em vez de extraído (`utils/` do módulo → `src/common` → pacote compartilhado);
  - **Aviso:** controller ou service novo sem spec ao lado;
  - **Aviso:** rota fixa (`/export`) registrada depois da rota `/:id` do mesmo prefixo no array `controllers`, ou módulo com as duas sem `<domínio>.module.spec.ts` (`shadowedRoutes`).
  - Conferência rápida: `gates --only architecture` quando o projeto liga `architecture.nest`; senão, os greps de `references/architecture.md` §10.
- **NestJS, camadas de dados** (qualquer ORM) (padrão em `stack:nestjs` → `references/architecture.md`; ADR do projeto pode mudar; módulo ainda não migrado, numa migração declarada em ADR, não é achado):
  - **Crítico:** service, guard, checker, listener ou job injetando o client do banco (`PrismaService`, `@Inject(DB)` do Drizzle); só `repositories/` e a infra nomeada no `AGENTS.md`;
  - **Crítico:** em projeto multi-tenant, método de repository sem o tenant no `where`, inclusive em `update` e `delete`;
  - **Aviso:** repository que devolve DTO, lança exceção HTTP ou traduz erro do banco (`P20xx`, `23505`);
  - **Aviso:** service ou mapper que importa `*.select.ts`, builder, tabela do schema ou monta `where` do ORM;
  - **Aviso:** ciclo de import entre select, interface, builder e repository; builder que importa de `services/`;
  - **Aviso:** método chamado dentro de transação sem `tx`, ou `tx` acrescentado onde nada roda em transação;
  - **Aviso:** `runInTransaction` (ou outro wrapper de `$transaction(fn)`/`db.transaction(fn)`) reimplementado num repository em vez de herdado da base única (`PrismaRepository`, `DrizzleRepository`), salvo ADR do projeto que mantenha o wrapper por repository;
  - **Não é achado:** o service chamar `this.<domínio>.runInTransaction(…)` herdado da base (é o padrão, não duplicação); o wrapper por repository num projeto com ADR próprio que o mantenha; a falta de biblioteca de transação por CLS (`@nestjs-cls/transactional`) sem ADR do projeto que a adote;
  - **Aviso:** spec que imita o client do ORM em vez de mockar o repository; builder ou mapper novo sem spec;
  - **Aviso:** `where` ou `data` com regra montado no repository (spread condicional, `if` acrescentando chave), em vez de `<entidade>-prisma.builder.ts`; soft delete sem `ACTIVE_X_WHERE` em alguma leitura; escopo de acesso que, vazio, vira "sem filtro" em vez de não casar nada;
  - **Aviso:** SQL cru com `$queryRawUnsafe`/string interpolada, ou fora de um `<entidade>.sql.ts`. Vale também para a escrita e a busca vetorial (pgvector): o vetor vai como parâmetro do `Prisma.sql` com cast `::vector`, nunca interpolado nem por `Prisma.raw`.
  - Conferência rápida: `gates --only architecture` quando o projeto liga `architecture.dataLayer`; senão, `grep -rln "PrismaService" src/modules | grep -v /repositories/`.
- **Next.js, camadas** (padrão em `stack:nextjs` → `references/architecture.md`; ADR do projeto pode mudar; feature ainda não migrada, numa migração declarada em ADR, não é achado):
  - **Crítico:** página ou Server Action protegida sem conferir sessão e papel no servidor (o proxy/middleware não basta);
  - **Crítico:** módulo com segredo, cookie ou client do servidor sem `import "server-only"`, ou importado por arquivo `"use client"`;
  - **Aviso:** `page.tsx` que busca dados ou tem regra, em vez de `await` do view-model e `<View model />`;
  - **Aviso:** view ou componente que importa valor de `repository/` ou do client HTTP; view-model ou view de outra feature importado; átomo, molécula ou template que chama view-model, ou componente que chama `get-*`;
  - **Aviso:** erro esperado lançado como exceção em vez de virar `status` no model; repository sem validar a resposta externa;
  - **Aviso:** view acima de cerca de 250 linhas ou componente com mais de um estado interativo independente, sem motivo registrado (extrair organismo);
  - **Aviso:** código repetido pela terceira vez em vez de extraído (`features/<f>/domain` → `lib/` → `components/`), ou repository com o próprio try/catch de resultado quando o `lib/api` já tem o helper;
  - **Aviso:** view-model ou repository novo sem teste; teste com `vi.mock` de módulo do projeto em vez de dependência injetada.
  - Conferência: o lint, com o template `stack/templates/eslint/next-layers.mjs`, cobre as fronteiras de import; `gates --only architecture` quando o projeto liga `architecture.next`.
- **Next.js, UI e design system** (projeto com `components.json`; só arquivos do diff; padrão em `stack:nextjs` → `references/design-system.md` e `references/architecture.md` §5; ADR do projeto ou variante do §11, como pastas por área, muda o que é achado). Cada achado cita a referência de onde vem e a seção (`design-system.md` § N ou `architecture.md` §5):
  - **Aviso:**
    - componente reimplementado fora da ordem de resolução: átomo do shadcn em vez de adicionado pelo CLI, item que o design system tem (com `ui.designSystem.registry` na config) ou molécula e wrapper que o projeto já tem; outra biblioteca de UI (§ 2);
    - elemento nativo cru (`<button>`, `<select>`, `<input type="date">`/`"time"`, `<table>`) ou componente próprio onde o shadcn tem equivalente, fora das exceções listadas no `AGENTS.md` (architecture.md §5);
    - formulário montado com primitivos crus (`Input`, `Textarea`, `SelectTrigger` de `components/ui` com `FieldLabel` e erro soltos) em vez das moléculas de `components/molecules/form/`, ou com `div` + `space-y-*` em vez de `FieldGroup` + `Field` (versão sem `Field`: `FormField` + `FormItem`). Conferência: convenção `next-ui-via-molecules` do `harness doctor` (§ 5);
    - controle abaixo de 44 px com toque (`pointer: coarse`) ou de 24 px em qualquer caso: primitivo com `h-8` (32 px) num tema sem o piso por `data-slot` (`min-height: var(--control-height-md)`) e sem registry que traga a altura por token, ou botão de ícone e item de menu menores que o piso; também os 44 px aplicados à mão em cada uso (`h-11`, `min-h-11`, `size-11`) em vez de no tema ou no componente. A correção é o bloco por `data-slot` do modelo de tema, não a classe em cada uso (§§ 3 e 4);
    - foco removido: `outline-none` ou `focus-visible:outline-none` sem anel substituto (`focus-visible:ring-*`), ou `outline-ring/50` mantido no `@layer base` (§ 3);
    - na molécula de campo: mensagem com `role="alert"` (o `FieldError` sem `role={undefined}`), sem `aria-describedby` ligando dica e erro ao controle, sem `aria-invalid`, ou com id fixo em vez de `useId` (§ 5);
    - na molécula: `className ?? "h-…"` (ou outro `??` que troca a classe inteira), que derruba a altura quando quem chama passa `className`; o certo é `cn("min-h-control", className)` (§ 5);
    - na molécula: `aria-*` antes do `{...props}`, que deixa quem chama desligar a ligação sem querer (§ 5);
    - header ou tab bar fixos (`fixed`, `sticky top-0`) sem `scroll-padding-top`/`scroll-padding-bottom` no tema ou sem o shell definir `--header-height`/`--tab-bar-height`: o foco some atrás da barra (2.4.11) (§ 3);
    - barra fixa (header, tab bar, barra de ação no rodapé) sem safe area (`pt-safe`, `pb-safe`, `bottom-above-tab-bar`) ou layout sem `viewportFit: "cover"` (§ 3);
    - z-index solto (`z-50`, `z-[100]`) em header, overlay ou toast em vez do token (`z-(--z-header)` etc.); header acima de `z-50` cobre os portais do shadcn (§§ 7 e 8);
    - animação sem `motion-safe:` (`animate-*`, `transition-*`, `scroll-smooth`) num tema sem o bloco global de movimento reduzido, ou fora do alcance da regra global: animação por JS, `scrollIntoView({ behavior: "smooth" })` ou biblioteca de animação que não consulta `prefers-reduced-motion` (§§ 3 e 8);
    - texto fixo em componente (rótulo, dica, erro, `aria-label`, `sr-only`), em pt-BR ou em inglês, em vez de prop ou do dicionário de i18n; primitivo gerado com rótulo em inglês sem override (`PaginationPrevious` sem `text`, `DialogContent` com o "Close" padrão em vez de `showCloseButton={false}` + `DialogClose` com rótulo) (§ 6);
    - `accent` usado como cor de marca (`bg-accent` em CTA ou destaque, `--accent` com a cor da marca no tema) em vez de `highlight`; `accent` é o fundo sutil de hover e item ativo (§ 7);
    - `dark:` manual ou cor fixa sem paleta numerada (`bg-white`, `text-black`) em vez de token do tema (o resto da cor crua é do gate, abaixo); `Dialog`/`Sheet`/`Drawer` sem título; item fora do seu grupo (`SelectItem` sem `SelectGroup`); ícone de biblioteca diferente do `iconLibrary` (architecture.md §5);
    - arquivo de `components/ui` editado à mão (para passar no lint ou para criar variante) sem ADR, em vez de wrapper em `components/atoms`; regra desligada fora de `components/ui/**`; componente de `components/ui` com mudança local aprovada em ADR que o diff sobrescreve (a mudança some) (architecture.md §5);
    - view, organismo ou página com container próprio (`mx-auto` + `max-w-*`, `<main>`) ou `h1` de página em vez do template (`PageTemplate`, `ReadingTemplate`, shell); largura fixa com valor arbitrário (`max-w-[1150px]`) em vez de token do tema (`max-w-[85%]` e `max-w-[60ch]` são limite de elemento e ficam) (architecture.md §5, "Design atômico e layout");
    - dependência da UI fora de Adotar (`references/packages.md` do `stack:nextjs`) sem ADR do projeto com status `aceita` em `docs/adr/` (o modelo é `references/adr-shadcn-deps.md`; `proposta` não vale): `cva`, `cn` ou `tw-animate-css` sem esse ADR, ou usados fora do lugar isolado (`cva` fora de `components/ui`, `cn` importado do pacote fora de `components/ui` e `lib/utils.ts`); `next-themes` ou `clsx` **novos** no diff (Evitar: o modo escuro segue o guia do Next, design-system.md § 11; o `cn` substitui `twMerge(clsx(...))`) (§ 11);
    - modo escuro fora do padrão do `stack:nextjs` → `references/design-system.md` § 11: `next/script` para o script de tema, `cookies()` no layout raiz para ler o tema (tira o prerender estático), `viewport.themeColor` junto da meta `theme-color`, ou `dark` no `className` do `<html>` (fixo ou dinâmico) (§ 11);
    - componente no nível errado (molécula importando organismo, template importando organismo em vez de receber por `children`), ou compartilhado que importa `features/` (architecture.md §5);
    - componente usado por duas features que não subiu para `components/`, ou padrão repetido em três lugares (regra de três) que não virou componente (architecture.md §5).
  - **Sugestão:** markup próprio onde há `Alert`, `Empty`, `Skeleton`, `Badge` ou `Separator`; `className` trocando cor ou tipografia de componente em vez de variante; `space-x/y-*` em vez de `gap-*`; `Button` com `isLoading` próprio em vez de `Spinner` + `disabled`; padrão visual copiado em dois lugares.
  - **Com o gate:** contraste do tema (`contraste-tema`), valor arbitrário de tamanho, fonte, raio ou cor (`valor-arbitrario`, como `h-[44px]` e `text-[13px]`), campo abaixo de 16 px (`input-fonte-pequena`, como `text-sm` ou `md:text-sm` no `<Input>` sem override no tema), cor da paleta do Tailwind (`cor-crua`) e container ou largura fixa fora do template (`layout-fora-do-template`) são do gate `architecture` (`architecture.next` no `.harness/config.json`). Com a regra ligada (`warn` ou `error`), o review não repete o achado. Com a regra desligada (sem `architecture.next`, `mode: "off"` ou a regra em `off`), acuse como **Aviso** pelo mesmo critério (§§ 3, 7 e 8) e diga que o gate está desligado; para medir o contraste à mão, `theme-contrast --ring-opacity 0.5 app/globals.css` (o anel do base-nova é `ring-ring/50`).
  - **Não é achado:** o que um ADR do projeto cobre (fork do `cva`, altura própria, outra fundação); `cva`, `cn` e `tw-animate-css` com o ADR do projeto aceito, pelo modelo `stack:nextjs` → `references/adr-shadcn-deps.md` (anéis em `references/packages.md`); `next-themes` ou `clsx` já instalados, com a issue de migração aberta; valor de marca (hex, `oklch`, `--radius`) dentro do bloco "MARCA" do tema; o `h-8` do primitivo gerado quando o tema tem o piso por `data-slot`; checkbox, radio e switch de 16 px visuais com a área ampliada do base-nova (§ 4).
- **Infra e CI:**
  - actions fixadas por versão ou SHA;
  - healthcheck com `127.0.0.1`;
  - imagens pinadas.
- **Specs** (o diff toca `docs/features/`, o PRD ou o documento de contexto; leia o `spec.md` contra as fontes):
  - **Aviso:** `spec.md` que contraria o PRD, o documento de contexto ou um ADR sem ADR novo e sem editar a fonte no mesmo PR.
- **Commits:** Conventional Commits coerentes com a branch.

## Formato

Três rubricas, sempre presentes. Quando vazia, escreva "nenhum":

```
**Crítico**
<arquivo>:<linha> — <problema (regra/fonte)>
  → <correção sugerida em 1 linha>
**Aviso**
**Sugestão**
Total: X crítico, Y aviso, Z sugestão
```

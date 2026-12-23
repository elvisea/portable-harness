# Embeddings e busca vetorial no NestJS

Padrão do harness para gerar embeddings e buscar por similaridade no backend Nest: o **AI SDK** (`ai` 7.x) direto, sobre o módulo `ai/` de [ai.md](ai.md) (`AiModelsModule`, `AI_MODELS`, tabela de erros e log sem prompt), com os vetores no **Postgres com pgvector** e acesso pelo repository ([architecture.md](architecture.md)). O `@nestjs/ai` e o `@nestjs/resilience` estão em Experimentar e ficam como opção com ADR do projeto ([§ 9](#9-opção-nestjsai-com-adr-do-projeto)).

**Confira na versão instalada.** Conferido em 27/11/2026 e executado, num roteiro descartável fora do repositório, contra o `ai` 7.0.183, o `@ai-sdk/openai` 4.0.125, o Prisma 7.10.1 (com `@prisma/adapter-pg`) e o pgvector 0.8.7 no Postgres 18: o registro por nome, a dimensão enviada ao provedor, o `usage`, a migration, a escrita, a busca com filtro e o `SET LOCAL`, a busca com `JOIN` no documento ativo e escopo, o `FOR UPDATE` da versão e o erro limpo do job; os trechos de código passam no `tsc --strict` com `noUncheckedIndexedAccess` (com stubs para o que é do projeto). Doc: a página "Embeddings" do AI SDK (`node_modules/ai/docs/` ou `https://ai-sdk.dev/docs/ai-sdk-core/embeddings`), o README do pgvector (`https://github.com/pgvector/pgvector`) e "Postgres extensions" na doc do Prisma. O que não foi conferido está marcado. IDs de modelo, nomes de feature, tabela e dimensão são exemplo.

## 1. Modelo de embedding por nome

O modelo de embedding entra no mesmo `customProvider` de [ai.md](ai.md) § 2, em `embeddingModels`, separado dos `languageModels`. A feature pede `embeddingModel("default")` e não sabe o provedor. **A dimensão é fixa por nome**: fica registrada numa constante, que a configuração do modelo, a coluna do banco e a gravação usam.

```ts
// src/common/ai/ai.embeddings.ts
export const EMBEDDING_MODELS = {
  default: { provider: "openai", modelId: "text-embedding-3-small", dimensions: 1536 }, // exemplo
} as const;
export type EmbeddingModelName = keyof typeof EMBEDDING_MODELS;

/** O que vai gravado junto de cada vetor (§ 4). */
export const embeddingTag = (name: EmbeddingModelName) => {
  const { provider, modelId, dimensions } = EMBEDDING_MODELS[name];
  return { model: `${provider}/${modelId}`, dimensions };
};
export type EmbeddingTag = ReturnType<typeof embeddingTag>;

// telemetria ligada por padrão no ai 7 grava os textos: desligue aqui, como no AI_CALL_DEFAULTS
export const AI_EMBED_DEFAULTS = {
  maxRetries: 2,
  telemetry: { recordInputs: false, recordOutputs: false },
} as const;
```

```ts
// src/common/ai/ai.models.ts (trecho; o resto como em ai.md § 2)
import { createOpenAI } from "@ai-sdk/openai";
import { customProvider, defaultEmbeddingSettingsMiddleware, wrapEmbeddingModel } from "ai";
import { EMBEDDING_MODELS, type EmbeddingModelName } from "./ai.embeddings";
import { embeddingUsageLogMiddleware } from "./embedding-usage-log.middleware";

export function createAiModels(keys: { anthropic: string; openai: string }) {
  const openai = createOpenAI({ apiKey: keys.openai });
  const embedding = (name: EmbeddingModelName) => {
    const { modelId, dimensions } = EMBEDDING_MODELS[name];
    return wrapEmbeddingModel({
      model: openai.embedding(modelId),
      middleware: [
        embeddingUsageLogMiddleware,
        defaultEmbeddingSettingsMiddleware({ settings: { providerOptions: { openai: { dimensions } } } }),
      ],
    });
  };
  return customProvider({
    languageModels: { /* default, fast: ai.md § 2 */ },
    embeddingModels: { default: embedding("default") },
    // sem fallbackProvider, e nunca fallback entre modelos de embedding (§ 4)
  });
}
```

```ts
// src/common/ai/ai-models.module.ts (trecho: o useFactory de ai.md § 2 passa a montar as duas chaves)
useFactory: (config: ConfigService) =>
  createAiModels({
    anthropic: config.getOrThrow<string>("ANTHROPIC_API_KEY"),
    openai: config.getOrThrow<string>("OPENAI_API_KEY"),
  }),
```

- No `ai` 7 a chave do provider é `embeddingModels` e o método é `embeddingModel(nome)`. No `@ai-sdk/openai`, `openai.embedding(id)`; `textEmbeddingModel` e `textEmbedding` estão deprecated.
- O `@ai-sdk/anthropic` não tem modelo de embedding (`embeddingModel` lança `NoSuchModelError`). O embedding vem de outro provedor da família, com a própria chave no schema da config e no `.env.example` (`OPENAI_API_KEY=`), lida pelo `ConfigService` com `getOrThrow`, como em [ai.md](ai.md) § 2. `@ai-sdk/openai` está em Adotar; outro provedor passa pela régua antes ([packages.md](packages.md)).
- **Dimensão:** o `providerOptions` do provedor (`openai.dimensions`) vai no `defaultEmbeddingSettingsMiddleware` do nome, e a chamada não repete. O `ai` 7 também aceita `dimensions` na chamada; a doc avisa que o mapeamento depende do provedor e que o `providerOptions` explícito vence. Conferido: no `@ai-sdk/openai` os dois chegam ao corpo da requisição como `dimensions`. Modelo que não aceita dimensão customizada (`text-embedding-ada-002`) usa a nativa, e a constante registra essa.
- **Log de uso por chamada ao modelo:** middleware de embedding com `wrapEmbed`, que loga o modelo, `usage.tokens`, quantos valores e a duração, nunca os `values` nem os vetores. O `embedMany` divide os valores em várias chamadas (o `@ai-sdk/openai` 4.0.125 declara `maxEmbeddingsPerCall = 2048`, conferido no código), e o middleware roda em cada uma:

```ts
// src/common/ai/embedding-usage-log.middleware.ts
import { Logger } from "@nestjs/common";
import type { EmbeddingModelMiddleware } from "ai";

const logger = new Logger("AiEmbedding");

export const embeddingUsageLogMiddleware: EmbeddingModelMiddleware = {
  specificationVersion: "v4",
  wrapEmbed: async ({ doEmbed, model }) => {
    const started = Date.now();
    const result = await doEmbed();
    logger.log({ model: model.modelId, tokens: result.usage?.tokens, count: result.embeddings.length, ms: Date.now() - started });
    return result;
  },
};
```

- **Políticas da chamada:** `embed` e `embedMany` aceitam `maxRetries`, `abortSignal`, `headers`, `providerOptions`, `telemetry` e, só o `embedMany`, `maxParallelCalls` (padrão `Infinity`). **Não há `timeout`**: use `abortSignal: AbortSignal.timeout(ms)`. Por isso o `AI_CALL_DEFAULTS` de [ai.md](ai.md) § 3, que tem `timeout`, não serve aqui: espalhe o `AI_EMBED_DEFAULTS`.
- O retry do SDK respeita `retry-after-ms` e `retry-after` do 429 quando ficam entre 0 e 60 s (conferido no código do `ai` 7.0.183; a página de doc não diz).
- `cosineSimilarity(a, b)` do `ai` compara vetores em memória (dedup, teste). Busca sobre mais que algumas centenas de linhas é do banco, com índice (§ 3).

## 2. Schema e migration (Prisma)

Uma tabela por coisa indexada, com o vetor, o modelo e a dimensão lado a lado. O exemplo supõe que a tabela `documents` da feature tem `tenant_id`, `deleted_at` (soft delete, `ACTIVE_X_WHERE` de [architecture.md](architecture.md) § 2) e um `version` inteiro que sobe a cada mudança do conteúdo:

```prisma
model DocumentChunk {
  id                  String                   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  tenantId            String                   @map("tenant_id") @db.Uuid
  documentId          String                   @map("document_id") @db.Uuid
  chunkIndex          Int                      @map("chunk_index")
  content             String
  contentHash         String                   @map("content_hash")
  embedding           Unsupported("vector(1536)") // N = EMBEDDING_MODELS.default.dimensions
  embeddingModel      String                   @map("embedding_model")
  embeddingDimensions Int                      @map("embedding_dimensions")
  createdAt           DateTime                 @default(now()) @map("created_at")

  @@unique([tenantId, documentId, chunkIndex])
  @@index([tenantId, embeddingModel])
  @@map("document_chunks")
}
```

- **`Unsupported("vector(N)")` fica fora do client gerado:** o Prisma não lê nem escreve a coluna. Com ela obrigatória, o model perde `create`, `createMany` e `upsert` (conferido no 7.10.1; `findMany`, `update` e `deleteMany` continuam, sem o vetor). Isso é desejável: toda escrita do vetor passa pelo `<entidade>.sql.ts` (§ 3), que grava modelo e dimensão junto. O `id` usa `dbgenerated("gen_random_uuid()")` porque o `INSERT` cru não passa pelo `@default(uuid())` do client.
- **`vector(N)` com N fixo:** a coluna recusa outra dimensão (erro `22000`, `expected 1536 dimensions`). N = a dimensão registrada no § 1.
- **Limite do índice:** HNSW indexa `vector` até 2.000 dimensões e `halfvec` até 4.000. O padrão é ficar em até 2.000, reduzindo a dimensão no provedor quando o modelo aceita. Acima disso, índice de expressão em meia precisão (`USING hnsw ((embedding::halfvec(3072)) halfvec_cosine_ops)`), e a busca usa a mesma expressão (`embedding::halfvec(3072) <=> $1::halfvec(3072)`). A `vector` guarda até 16.000 dimensões sem índice.

**A migration**, revisada à mão (`prisma.md` → Migrations):

```bash
pm exec prisma migrate dev --name add_document_chunks --create-only   # gera sem aplicar
```

```sql
-- prisma/migrations/<timestamp>_add_document_chunks/migration.sql
CREATE EXTENSION IF NOT EXISTS vector; -- acrescentado à mão, antes do CREATE TABLE

-- CreateTable ... (gerado pelo Prisma, com "embedding" vector(1536) NOT NULL)

-- acrescentado à mão: o Prisma não gera índice HNSW
CREATE INDEX "document_chunks_embedding_hnsw_idx" ON "document_chunks" USING hnsw ("embedding" vector_cosine_ops);
```

- **A extensão vai na migration**, não no schema. A doc do Prisma marcou o preview `postgresqlExtensions` (`extensions = [vector]` no `datasource`) como deprecated no changelog de 10/09/2025 (lido na doc, não executado) e manda instalar a extensão numa migration criada com `--create-only`. Projeto que já usa o preview: issue de migração.
- **O opclass casa com o operador da busca:** `vector_cosine_ops` com `<=>` (distância de cosseno), `vector_l2_ops` com `<->` (L2) e `vector_ip_ops` com `<#>` (produto interno **negativo**). O padrão é cosseno. Índice com outro opclass não é usado pela busca.
- **Armadilha do `migrate dev`:** o schema não representa o índice HNSW, então a **próxima** migration que o `migrate dev` gerar traz `DROP INDEX "document_chunks_embedding_hnsw_idx"` (conferido no 7.10.1). Em projeto com índice vetorial, gere toda migration com `--create-only`, leia o SQL e apague esse `DROP INDEX` antes de aplicar. O review acusa migration que derruba o índice vetorial.
- **Banco com a extensão:** dev, CI e teste usam uma imagem do Postgres com o pgvector (ex.: `pgvector/pgvector:pg18`, com a versão fixada como as outras imagens). O `hnsw.iterative_scan` (§ 3) exige pgvector ≥ 0.8.0. Em banco gerenciado, confira se a extensão está liberada.
- O índice HNSW pode ser criado com a tabela vazia (não tem etapa de treino). Em tabela grande, a criação é lenta e usa `maintenance_work_mem`: faça fora do pico e, se preciso, com `CREATE INDEX CONCURRENTLY` numa migration só para ele (não conferido com o Prisma).
- O Prisma 8 (em RC em 27/11/2026) troca o `Unsupported(...)` por outra forma de declarar a coluna. Não conferido aqui: siga a doc da versão instalada.

## 3. Escrita e busca: `<entidade>.sql.ts` e o repository

SQL cru do vetor fica no `<entidade>.sql.ts`, com `Prisma.sql` parametrizado ([architecture.md](architecture.md) § 2), e **nunca** `$queryRawUnsafe` nem `Prisma.raw` com valor. O vetor vai como parâmetro de texto no formato `'[0.1,0.2,…]'` com cast `::vector`, sem pacote:

```ts
// src/common/database/pgvector.ts
/** Vetor como parâmetro do pgvector: '[0.1,0.2]', usado com ::vector no SQL. */
export function toVectorParam(values: readonly number[]): string {
  if (values.length === 0 || !values.every(Number.isFinite)) throw new Error("Invalid vector");
  // vetor zero: o índice de cosseno não o indexa e a distância de cosseno dele vira NaN
  if (values.every((v) => v === 0)) throw new Error("Zero vector");
  return JSON.stringify(values);
}
```

```ts
// src/modules/knowledge/repositories/document-chunk.sql.ts
import { Prisma } from "@prisma/client"; // ou o client gerado do projeto (Prisma 7)

// o vetor já chega serializado pelo repository (toVectorParam); o sql.ts não importa nada do módulo (architecture.md § 3)
export interface ChunkVectorWrite { chunkIndex: number; content: string; contentHash: string; embedding: string }

/** Grava ou substitui os chunks; idempotente pela chave (tenant, documento, índice). */
export const upsertChunksSql = (
  tenantId: string,
  documentId: string,
  tag: { model: string; dimensions: number },
  rows: ChunkVectorWrite[],
) => Prisma.sql`
  INSERT INTO document_chunks (tenant_id, document_id, chunk_index, content, content_hash, embedding, embedding_model, embedding_dimensions)
  VALUES ${Prisma.join(rows.map((r) => Prisma.sql`(${tenantId}::uuid, ${documentId}::uuid, ${r.chunkIndex}, ${r.content}, ${r.contentHash}, ${r.embedding}::vector, ${tag.model}, ${tag.dimensions})`))}
  ON CONFLICT (tenant_id, document_id, chunk_index) DO UPDATE SET
    content = EXCLUDED.content, content_hash = EXCLUDED.content_hash, embedding = EXCLUDED.embedding,
    embedding_model = EXCLUDED.embedding_model, embedding_dimensions = EXCLUDED.embedding_dimensions`;

// mesma forma do ChunkScope da interface do repository: o sql.ts não importa nada do módulo
type ScopeParam = { kind: "all" } | { kind: "own"; ownerId: string } | { kind: "none" };

const scopeSql = (scope: ScopeParam) =>
  scope.kind === "all" ? Prisma.empty
  : scope.kind === "own" ? Prisma.sql`AND d.owner_id = ${scope.ownerId}::uuid`
  : Prisma.sql`AND false`;

/** Vizinhos mais próximos do tenant, só do modelo e da dimensão pedidos e só de documento ativo no escopo do ator. */
export const searchChunksSql = (p: {
  tenantId: string; query: string; model: string; dimensions: number; limit: number; scope: ScopeParam;
}) => Prisma.sql`
  SELECT c.id, c.document_id AS "documentId", c.chunk_index AS "chunkIndex", c.content,
         c.embedding <=> ${p.query}::vector AS distance
  FROM document_chunks c
  JOIN documents d ON d.id = c.document_id AND d.tenant_id = c.tenant_id AND d.deleted_at IS NULL ${scopeSql(p.scope)}
  WHERE c.tenant_id = ${p.tenantId}::uuid AND c.embedding_model = ${p.model} AND c.embedding_dimensions = ${p.dimensions}
  ORDER BY c.embedding <=> ${p.query}::vector
  LIMIT ${p.limit}`;

// o filtro do WHERE roda depois da varredura do HNSW: sem isto, a busca pode devolver menos linhas que o LIMIT
export const ITERATIVE_SCAN_SQL = Prisma.sql`SET LOCAL hnsw.iterative_scan = strict_order`;
```

```ts
// src/modules/knowledge/repositories/document-chunk.repository.ts (trecho)
// ChunkWrite ({ chunkIndex, content, contentHash, embedding: number[] }), SearchChunksParams ({ embedding, tag, limit, scope }),
// ChunkScope ({ kind: "all" } | { kind: "own"; ownerId } | { kind: "none" }: escopo do ator resolvido pelo service, `none` nunca casa nada)
// e ChunkMatchRow ({ id, documentId, chunkIndex, content, distance }) ficam na interface do repository (architecture.md § 2);
// EmbeddingTag vem de common/ai/ai.embeddings.ts, e toVectorParam de common/database/pgvector.ts (util de infraestrutura, como a base PrismaRepository)
@Injectable()
export class DocumentChunkRepository extends PrismaRepository implements IDocumentChunkRepository {
  async upsertMany(tenantId: string, documentId: string, tag: EmbeddingTag, rows: ChunkWrite[], tx?: Prisma.TransactionClient) {
    if (rows.length === 0) return 0; // Prisma.join([]) lança erro
    const values = rows.map((r) => ({ ...r, embedding: toVectorParam(r.embedding) }));
    return (tx ?? this.prisma).$executeRaw(upsertChunksSql(tenantId, documentId, tag, values));
  }

  async searchSimilar(tenantId: string, params: SearchChunksParams): Promise<ChunkMatchRow[]> {
    const query = toVectorParam(params.embedding);
    // leitura em lote numa transação só, para o SET LOCAL valer na busca (como o $transaction([findMany, count]))
    const [, rows] = await this.prisma.$transaction([
      this.prisma.$executeRaw(ITERATIVE_SCAN_SQL),
      this.prisma.$queryRaw<ChunkMatchRow[]>(searchChunksSql({ tenantId, query, ...params.tag, limit: params.limit, scope: params.scope })),
    ]);
    return rows;
  }

  findIndexed(tenantId: string, documentId: string, tag: EmbeddingTag) {
    return this.prisma.documentChunk.findMany({
      where: { tenantId, documentId, embeddingModel: tag.model, embeddingDimensions: tag.dimensions },
      select: { chunkIndex: true, contentHash: true },
    });
  }

  deleteFrom(tenantId: string, documentId: string, fromIndex: number, tx?: Prisma.TransactionClient) {
    return (tx ?? this.prisma).documentChunk.deleteMany({ where: { tenantId, documentId, chunkIndex: { gte: fromIndex } } });
  }

  /** Chamado pelo caso de uso que remove o documento (soft delete), na mesma transação. */
  deleteByDocument(tenantId: string, documentId: string, tx: Prisma.TransactionClient) {
    return tx.documentChunk.deleteMany({ where: { tenantId, documentId } });
  }
}
```

```ts
// src/modules/knowledge/repositories/document.sql.ts (trecho)
/** Trava o documento ativo e devolve a versão: a gravação do job só segue se ainda for a que ele leu (§ 5). */
export const lockDocumentVersionSql = (tenantId: string, id: string) => Prisma.sql`
  SELECT version FROM documents
  WHERE id = ${id}::uuid AND tenant_id = ${tenantId}::uuid AND deleted_at IS NULL
  FOR UPDATE`;

// DocumentRepository (trecho)
async lockVersion(tenantId: string, id: string, tx: Prisma.TransactionClient): Promise<number | null> {
  const [row] = await tx.$queryRaw<{ version: number }[]>(lockDocumentVersionSql(tenantId, id));
  return row?.version ?? null;
}
```

- **Tenant na própria query**, como primeiro parâmetro do método ([architecture.md](architecture.md) § 5): o `WHERE tenant_id = …` está no SQL, nunca num filtro depois da busca em memória. Busca vetorial sem tenant, num projeto multi-tenant, devolve trechos de outro cliente ao prompt.
- **Modelo e dimensão no `WHERE` de toda busca:** vetor de outro modelo nunca entra no resultado (§ 4).
- **Documento removido não volta:** com soft delete, o caso de uso que remove o documento apaga os chunks na mesma transação (`deleteByDocument`), e a busca ainda faz `JOIN` com o documento ativo (`deleted_at IS NULL`), para o caso de chunk que sobrou (job em curso, migração). Sem isso, trecho de documento apagado continua chegando ao prompt.
- **Escopo do ator:** o mesmo `JOIN` leva o escopo que a leitura do documento exige (`ChunkScope` da interface do repository, resolvido pelo service a partir do usuário, como o `buildXScopedWhere` de [architecture.md](architecture.md) § 2): `own` filtra o dono, `none` não casa nada. Troque `owner_id` pela regra de acesso do projeto.
- O repository herda a base `PrismaRepository` (ADR 0009 do harness) e não reimplementa `runInTransaction`. O `$transaction([...])` da busca é leitura em lote, como o da paginação.
- **O índice só é usado** com `ORDER BY <coluna> <operador> <vetor>` ascendente e `LIMIT`. `ORDER BY 1 - (embedding <=> …) DESC` não usa o índice. A similaridade de cosseno para a tela é `1 - distance`, calculada no mapper.
- **Não selecione a coluna do vetor:** o client não desserializa o tipo. A busca devolve id, conteúdo e distância.
- **Filtro e recall:** com o HNSW, o `WHERE` e o `JOIN` (tenant, modelo, documento ativo, escopo) rodam depois da varredura do índice. Com o `hnsw.ef_search` padrão (40) e um filtro que casa 10% das linhas, voltam cerca de 4 linhas, mesmo com `LIMIT 10`. O `hnsw.iterative_scan = strict_order` (pgvector ≥ 0.8.0) continua varrendo até achar o bastante ou chegar a `hnsw.max_scan_tuples` (padrão 20.000). O `SET LOCAL` vale só dentro da transação (conferido). `relaxed_order` dá mais recall com ordem aproximada; `hnsw.ef_search` maior também aumenta o recall, ao custo de velocidade.
- **Muitos tenants:** o pgvector avisa que um índice aproximado compartilhado deixa os vetores de um tenant afetarem o recall e a velocidade dos outros, e sugere particionar por tenant (`PARTITION BY LIST`) ou tabelas separadas. Com poucos valores distintos, índice parcial (`WHERE (tenant_id = …)`). O índice B-tree em `(tenant_id, embedding_model)` permite ao planner fazer busca exata quando o tenant é pequeno. Particionar é decisão de ADR do projeto.
- `searchSimilar` recebe o vetor pronto: quem chama o modelo é o service (§ 6), nunca o repository.

## 4. Rastreio do modelo e troca de modelo

- **Cada linha grava `embedding_model` e `embedding_dimensions`**, vindos do `embeddingTag(nome)` (§ 1), nunca digitados na feature. Vetores de modelos diferentes não são comparáveis, mesmo com a mesma dimensão.
- **Sem fallback em embedding:** nenhum `fallbackProvider`, nenhum `try` que troca de modelo. Provedor fora = indexação falha e tenta depois (§ 5); busca falha com 503 ([ai.md](ai.md) § 6).
- **Trocar de modelo exige reindexar** tudo o que o modelo antigo gerou:
  - **Primeiro a decisão, em ADR do projeto:** com o schema do § 2, a chave única é (tenant, documento, índice) e o `ON CONFLICT … DO UPDATE` **sobrescreve** a linha do modelo antigo. Os dois modelos não convivem. Há três caminhos:
    - **Schema do § 2, sem mudança:** a reindexação troca linha a linha. Durante ela, a busca pelo modelo novo só acha o que já foi refeito, e a busca pelo antigo perde o que já foi trocado: **a busca perde linhas até a reindexação terminar**. Serve quando a perda temporária é aceitável (base pequena, janela de manutenção).
    - **`embedding_model` na chave única** (`@@unique([tenantId, documentId, chunkIndex, embeddingModel])`, com o `ON CONFLICT` na mesma lista): os dois modelos convivem. Registre o nome novo, reindexe por job (§ 5) com ele, troque o nome que a busca usa só no fim e então apague as linhas do modelo antigo (`deleteMany` por `embeddingModel`). A busca não perde linhas. O `findIndexed` e o `deleteFrom` do job passam a filtrar também pelo modelo.
    - **Tabela nova** para o modelo novo, com o próprio índice: mesmo procedimento, e a troca é de tabela. Quando a dimensão muda, a tabela ou a coluna nova é obrigatória (abaixo).
  - **Dimensão diferente:** o tipo `vector(N)` muda, então é mudança de schema em etapas (`prisma.md` → Migrations): coluna ou tabela nova com o índice → backfill por job → a busca passa a usar a nova → remove a antiga em outro deploy.
- Linha com modelo ou dimensão diferente do registrado é dado a reindexar, nunca a comparar.

## 5. Indexação em lote por job

Indexar documento inteiro roda num **job de fila**: `@nestjs/bullmq` + `bullmq` (Adotar; [ai-tools.md](ai-tools.md) § 5 tem as regras de `jobId`, `attempts` e job travado). O **chunking é da aplicação**: uma função pura da feature (`<feature>.chunking.ts`, com spec), que corta o texto em trechos e calcula o hash de cada um. O AI SDK e o pgvector não fazem isso.

```ts
// src/common/ai/embedding-job-error.ts
import type { Logger } from "@nestjs/common";
import { APICallError, RetryError } from "ai";
import { UnrecoverableError } from "bullmq";

/**
 * Erro do provedor para o BullMQ sem o corpo da requisição: o `failedReason` e o `stacktrace` do job ficam no Redis,
 * e o `APICallError` traz os textos em `requestBodyValues`. Loga só status, se repete e o rótulo (ai.md § 6).
 */
export function toEmbeddingJobError(label: string, e: unknown, logger: Logger): Error {
  const api = APICallError.isInstance(e) ? e : RetryError.isInstance(e) && APICallError.isInstance(e.lastError) ? e.lastError : undefined;
  const names = [e instanceof Error ? e.name : undefined, e instanceof Error && e.cause instanceof Error ? e.cause.name : undefined];
  const timeout = names.some((n) => n === "TimeoutError" || n === "AbortError");
  const statusCode = api?.statusCode;
  const isRetryable = timeout || (api?.isRetryable ?? false);
  logger.error({ label, statusCode, isRetryable, error: api ? "APICallError" : (names[0] ?? "unknown") });
  const message = `AI embedding failed: ${label}${statusCode ? ` (${statusCode})` : ""}`;
  // 400, 401, 403, entrada grande demais: repetir não muda nada, e o job não gasta as tentativas que restam
  return isRetryable ? new Error(message) : new UnrecoverableError(message);
}
```

```ts
// src/modules/knowledge/jobs/index-document.processor.ts (trecho)
import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Inject, Logger } from "@nestjs/common";
import type { Prisma } from "@prisma/client"; // ou o client gerado do projeto
import { embedMany } from "ai";
import type { Job } from "bullmq";
import { AI_EMBED_DEFAULTS, embeddingTag, type EmbeddingModelName } from "../../../common/ai/ai.embeddings";
import { AI_MODELS, type AiModels } from "../../../common/ai/ai.models";
import { toEmbeddingJobError } from "../../../common/ai/embedding-job-error";
import { chunkDocument } from "../knowledge.chunking";
import { DocumentChunkRepository } from "../repositories/document-chunk.repository";
import { DocumentRepository } from "../repositories/document.repository";

const GROUP = 100; // valores por embedMany: o progresso fica salvo a cada grupo
const MODEL = "default" satisfies EmbeddingModelName; // um nome só para o modelo chamado e o que vai gravado
const LABEL = "knowledge.index";

export interface IndexDocumentJob { tenantId: string; documentId: string; version: number }

@Processor("knowledge-index", { concurrency: 1, limiter: { max: 30, duration: 60_000 } }) // jobs por minuto: exemplo
export class IndexDocumentProcessor extends WorkerHost {
  private readonly logger = new Logger(IndexDocumentProcessor.name);

  constructor(
    @Inject(AI_MODELS) private readonly models: AiModels,
    private readonly documents: DocumentRepository,
    private readonly chunks: DocumentChunkRepository,
  ) {
    super();
  }

  async process(job: Job<IndexDocumentJob>) {
    const { tenantId, documentId, version } = job.data; // gravados quando a request autenticada criou o job
    const doc = await this.documents.findById(tenantId, documentId); // com ACTIVE_X_WHERE: removido não volta
    if (!doc || doc.version !== version) return "stale"; // removido ou alterado: o job da versão nova indexa

    const tag = embeddingTag(MODEL);
    const parts = chunkDocument(doc.content); // [{ chunkIndex, content, contentHash }]
    const done = new Map((await this.chunks.findIndexed(tenantId, documentId, tag)).map((c) => [c.chunkIndex, c.contentHash]));
    const pending = parts.filter((p) => done.get(p.chunkIndex) !== p.contentHash); // idempotente: o que já foi gravado não volta ao provedor

    for (let i = 0; i < pending.length; i += GROUP) {
      const group = pending.slice(i, i + GROUP);
      const embeddings = await this.embedGroup(group.map((p) => p.content));
      const rows = group.map((p, k) => {
        const embedding = embeddings[k];
        if (!embedding) throw new Error("Embedding count mismatch");
        return { ...p, embedding };
      });
      const written = await this.writeIfCurrent(tenantId, documentId, version, (tx) => this.chunks.upsertMany(tenantId, documentId, tag, rows, tx));
      if (!written) return "stale";
      await job.updateProgress(Math.round(((i + group.length) / pending.length) * 100));
    }
    // o documento encolheu
    const trimmed = await this.writeIfCurrent(tenantId, documentId, version, (tx) => this.chunks.deleteFrom(tenantId, documentId, parts.length, tx));
    return trimmed ? { chunks: parts.length, embedded: pending.length } : "stale";
  }

  private async embedGroup(values: string[]) {
    try {
      const { embeddings, usage } = await embedMany({
        ...AI_EMBED_DEFAULTS,
        model: this.models.embeddingModel(MODEL),
        values,
        maxParallelCalls: 1,
        abortSignal: AbortSignal.timeout(60_000),
        telemetry: { ...AI_EMBED_DEFAULTS.telemetry, functionId: LABEL },
      });
      this.logger.log({ label: LABEL, tokens: usage.tokens, count: values.length }); // sem texto
      return embeddings;
    } catch (e) {
      throw toEmbeddingJobError(LABEL, e, this.logger); // nunca o erro cru, que leva os textos ao Redis
    }
  }

  /** Grava só se o documento ainda está ativo e na versão que o job leu: o job do conteúdo antigo nunca grava por último. */
  private writeIfCurrent(tenantId: string, documentId: string, version: number, write: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    return this.chunks.runInTransaction(async (tx) => {
      if ((await this.documents.lockVersion(tenantId, documentId, tx)) !== version) return false;
      await write(tx);
      return true;
    });
  }
}
```

- **Progresso salvo e idempotente:** cada grupo é gravado assim que volta, e a nova execução (retry, job travado, reenfileiramento) relê o que já tem o mesmo hash, modelo e dimensão e manda ao provedor só o resto. Se o `embedMany` falha, ele rejeita sem resultado parcial: perde-se no máximo o grupo em curso. O `job.updateProgress` mostra o andamento; a garantia está no banco, não nele.
- **Versão do documento:** o caso de uso que altera o conteúdo sobe o `version` e enfileira o job com ele, na mesma transação. Cada gravação do job trava a linha do documento (`lockVersion`, `FOR UPDATE` no `document.sql.ts`) e só grava se a versão ainda é a lida. Assim, um job do conteúdo antigo que termina depois do novo não sobrescreve os vetores novos, mesmo com vários workers. `jobId` por documento e versão, sem `:` (`index-<documentId>-<versão>`), como em [ai-tools.md](ai-tools.md) § 5.
- **Erro do provedor:** o processor nunca deixa o erro cru do `embedMany` subir: o BullMQ grava `failedReason` e `stacktrace` no Redis, e o `APICallError` traz os textos em `requestBodyValues`. O `toEmbeddingJobError` loga só `statusCode`, `isRetryable` e o rótulo e relança um erro limpo: repetível (429, 5xx, timeout) para o `attempts` com `backoff` exponencial, e `UnrecoverableError` do `bullmq` para o que não adianta repetir (400, 401, entrada grande demais), que falha o job sem gastar as tentativas.
- **Grupos no app, divisão no SDK:** o `embedMany` já divide os valores pelo limite do provedor e manda até `maxParallelCalls` chamadas ao mesmo tempo. O grupo do app é para salvar o progresso e limitar a memória; `maxParallelCalls: 1` deixa um job com uma chamada por vez.
- **Limite de taxa de saída:** não há opção em Adotar que limite tokens ou chamadas por minuto ao provedor. O `outboundRateLimit` do `@nestjs/resilience` está em Experimentar: só com ADR (§ 9). Sem camada própria, o padrão combina o que já está em Adotar: o `limiter` do worker do BullMQ (global entre workers, conta **jobs** por janela, não chamadas), `concurrency` e `maxParallelCalls` baixos, o retry do SDK, que respeita o `retry-after` do 429 (§ 1), e o `attempts`/`backoff` do job. Para devolver o job à fila num 429 persistente, o BullMQ tem `worker.rateLimit(ms)` + `throw Worker.RateLimitError()` (exige `limiter` no worker; não conferido com o `@nestjs/bullmq`). Limite fino por tokens fica registrado como limitação.
- Rotina que reindexa muitos documentos enfileira um job por documento, nunca um job com tudo.

## 6. Busca no request

```ts
// src/modules/knowledge/services/search-knowledge.service.ts (trecho)
import { Inject, Injectable } from "@nestjs/common";
import { embed } from "ai";
import { AI_EMBED_DEFAULTS, embeddingTag, type EmbeddingModelName } from "../../../common/ai/ai.embeddings";
import { AI_MODELS, type AiModels } from "../../../common/ai/ai.models";
import { toKnowledgeMatch } from "../mappers/knowledge-match.mapper";
import type { ChunkScope } from "../repositories/document-chunk.repository.interface";
import { DocumentChunkRepository } from "../repositories/document-chunk.repository";

const MODEL = "default" satisfies EmbeddingModelName; // o mesmo nome do processor

@Injectable()
export class SearchKnowledgeService {
  constructor(
    @Inject(AI_MODELS) private readonly models: AiModels,
    private readonly chunks: DocumentChunkRepository,
  ) {}

  // o controller passa o tenant do usuário autenticado; o escopo sai do ator, como na leitura do documento
  async execute(tenantId: string, scope: ChunkScope, input: { query: string; limit: number }) {
    const { embedding } = await embed({
      ...AI_EMBED_DEFAULTS,
      model: this.models.embeddingModel(MODEL),
      value: input.query,
      abortSignal: AbortSignal.timeout(10_000),
      telemetry: { ...AI_EMBED_DEFAULTS.telemetry, functionId: "knowledge.search" },
    });
    const rows = await this.chunks.searchSimilar(tenantId, { embedding, tag: embeddingTag(MODEL), limit: input.limit, scope });
    return rows.map(toKnowledgeMatch); // mapper: similaridade = 1 - distance
  }
}
```

- O tenant vem do usuário autenticado (`@CurrentTenant()` no controller), nunca do corpo. `limit` validado no DTO com teto.
- Erro do provedor (`APICallError`, `RetryError`, timeout) vira 503 no filtro, como em [ai.md](ai.md) § 6. Sem resultado não é erro: lista vazia.
- Rota de busca chama o provedor a cada request: rate limit com `@nestjs/throttler` (`SKILL.md` §7).
- O trecho devolvido que entra num prompt é dado não confiável (prompt injection indireto, [ai-tools.md](ai-tools.md) § 3): entra como contexto, nunca como instrução.

## 7. Segurança e custo

- **Texto do usuário e do documento fora do log:** nem `values`, nem `value`, nem vetor no log, na telemetria (`recordInputs: false` no `AI_EMBED_DEFAULTS`) ou no rastreio de erros. O erro do provedor segue a regra de [ai.md](ai.md) § 6 (o `APICallError` traz o corpo da requisição com os textos).
- **`usage` registrado:** o middleware loga `usage.tokens` por chamada ao modelo (§ 1); o resultado do `embed`/`embedMany` traz `usage.tokens` somado, para o log do caso de uso com o rótulo. O AI SDK não calcula preço ([ai.md](ai.md) § 5).
- **Tenant** em toda escrita e busca (§ 3), e o conteúdo do chunk herda a permissão do documento: a busca leva o escopo do ator no `JOIN` com o documento (`ChunkScope`, § 3), o mesmo que a leitura do documento exige.
- **Remover um documento remove os chunks e os vetores dele:** o soft delete apaga os chunks na mesma transação (`deleteByDocument`, § 3), e a busca só considera documento ativo. A exclusão definitiva (pedido de exclusão de dado pessoal) faz o mesmo; FK com `ON DELETE CASCADE` cobre só a exclusão definitiva e exige a relação `@relation(..., onDelete: Cascade)` no model, ausente no exemplo do § 2.

## 8. Testes

- **Service e job:** `MockEmbeddingModelV4` no `customProvider` com os mesmos nomes, por `overrideProvider(AI_MODELS)`. Prove os textos enviados (`doEmbedCalls[i].values`), o agrupamento, o pulo do que já está indexado (rodar o job duas vezes chama o modelo uma vez), que o repository recebe modelo e dimensão do registro, que o job de versão velha não grava (`lockVersion` devolvendo outra versão) e que o erro do provedor sai sem o texto (`failedReason` limpo; 400 como `UnrecoverableError`). Padrão em `stack:test-guide` → [references/ai-testing.md](../../test-guide/references/ai-testing.md) § 8.
- **Query vetorial:** teste de integração do repository no banco real de teste (o mesmo do e2e, com `migrate deploy` e a imagem com pgvector), com vetores fixos, sem provedor. Prove o filtro por tenant, a exclusão de outro modelo, que chunk de documento removido (soft delete) não volta, o escopo (`own` e `none`) e a ordem por distância.

## 9. Opção: `@nestjs/ai`, com ADR do projeto

Com as salvaguardas de [ai.md](ai.md) § 10. Conferido em `docs.nestjs.com/ai/embeddings` em 27/11/2026; o pacote é 0.0.x, então confira os nomes na versão instalada.

| Ponto | AI SDK direto (padrão) | `@nestjs/ai` |
| --- | --- | --- |
| Registro | `embeddingModels` no `customProvider` | `embeddingModels` no `AiModule`, ao lado de `models` |
| Padrões da chamada | `AI_EMBED_DEFAULTS`, `abortSignal` para timeout | `embeddingDefaults` (`timeout`, `retry`, `maxParallelCalls`, `providerOptions`); os `defaults` do módulo não valem para embedding |
| Dimensão | `providerOptions` no `defaultEmbeddingSettingsMiddleware` do nome | `providerOptions` na definição do modelo |
| Chamada | `embed`/`embedMany` com `embeddingModel("default")` | `this.ai.embed({ label, value })`, `embedMany({ label, values })` |
| Uso e custo | middleware `wrapEmbed` + `usage.tokens` | `onEmbeddingUsage` (sem textos nem vetores), `pricing` e `cost` |
| Fallback | nenhum | nenhum: a doc diz que vetores de modelos diferentes não são comparáveis |
| Limite de saída | limitação registrada (§ 5) | `resilience` com política do `@nestjs/resilience` (Experimentar) |
| Teste | `MockEmbeddingModelV4` | `FakeEmbeddingModel` + `overrideEmbeddingModels` |

O armazenamento, o chunking e a busca não mudam: a doc do pacote também para nos vetores e deixa o banco com a aplicação.

## 10. Drizzle

Com Drizzle ([architecture.md](architecture.md) § 11), a coluna é nativa: `vector("embedding", { dimensions: 1536 })` do `drizzle-orm/pg-core` (desde a 0.31, segundo o README do `pgvector-node` e a doc do Drizzle), com o índice no schema (`index("…").using("hnsw", t.embedding.op("vector_cosine_ops"))`) e a distância por `cosineDistance(coluna, vetor)`. A extensão continua numa migration (`CREATE EXTENSION IF NOT EXISTS vector`). Valem as mesmas regras: modelo e dimensão gravados, tenant e modelo no `where`, `orderBy(cosineDistance(…))` ascendente (o `desc(1 - distância)` dos exemplos não usa o índice) e o `SET LOCAL hnsw.iterative_scan` dentro de `db.transaction`. Não executado aqui.

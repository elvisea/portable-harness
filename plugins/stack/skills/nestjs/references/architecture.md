# Arquitetura de módulo NestJS

Padrão do harness para a estrutura do módulo (um controller, um service e um docs por caso de uso) e para o acesso a dados. As camadas e as regras valem para todo projeto Nest, com qualquer ORM; os exemplos usam Prisma e a §11 traz os equivalentes no Drizzle. Vale salvo ADR do projeto (`docs/adr/`, via `/sdd:adr`) que registre outra decisão. Onde o projeto já tem módulo de referência (`stack.reference` em `.harness/config.json`), ele mostra a forma concreta; esta página diz as regras.

## 1. Camadas e direção

```
controller → service → repository → ORM (Prisma, Drizzle…)
                ↓
             mappers/ (Row → DTO de resposta)
```

- **Controller:** **uma rota**. Recebe, valida pelo DTO, chama o service do caso de uso e devolve o DTO de resposta.
- **Service:** **um caso de uso**. Regra de negócio, autorização por dono/tenant, 404, paginação (janela e meta), transação de caso de uso e mapeamento para a resposta.
- **Repository:** único lugar que fala com o ORM. Sem regra de negócio, sem HTTP.
- **Quem injeta o client do banco** (`PrismaService`, o `db` do Drizzle): só `repositories/*.repository.ts` e a base `PrismaRepository` (§6), que também termina em `.repository.ts`. Infraestrutura que precisa do client (health check, gravação de auditoria) é exceção **nomeada** no `AGENTS.md` da API: num monorepo, o do app; num repo só da API, o da raiz ou o da pasta da infraestrutura. Guard, checker, listener e job também passam pelo repository.

## 2. Layout

```
src/modules/<domínio>/
  controllers/
    <acao>-<recurso>.controller.ts       # uma rota, método handle()
    <acao>-<recurso>.controller.spec.ts
  services/
    <acao>-<recurso>.service.ts          # um caso de uso, método execute()
    <acao>-<recurso>.service.spec.ts
  docs/
    <acao>-<recurso>.docs.ts             # applyDecorators(ApiOperation, respostas, erros)
    index.ts                             # reexporta os docs
  dtos/   mappers/   testing/   utils/
  repositories/
    <entidade>.repository.interface.ts   # IXRepository + tipos Row, params, data e result
    <entidade>.repository.ts             # @Injectable() XRepository extends PrismaRepository implements IXRepository
    <entidade>.select.ts                 # select e orderBy fixos
    <entidade>-prisma.builder.ts         # where e data com regra (funções puras, com spec); critério abaixo
    <entidade>.sql.ts                    # opcional: SQL cru parametrizado (lock, consulta que o ORM não expressa)
  <domínio>.module.ts                    # + <domínio>.module.spec.ts quando a ordem das rotas importa
```

`<acao>-<recurso>` em kebab-case, verbo primeiro: `create-order`, `list-orders`, `get-order`, `update-order-status`. As classes seguem o nome do arquivo: `CreateOrderController`, `CreateOrderService`, `CreateOrderDocs`. Um módulo com sete rotas tem sete controllers e sete services; nada de `OrdersController` com todas as rotas nem `OrdersService` com um método por operação. Pode haver service sem rota (uma consulta que outro módulo usa, exportada); controller sem service, não. Um `README.md` por pasta (`controllers/`, `services/`, `docs/`, `dtos/`, `repositories/`, `mappers/`, `utils/`) lista os arquivos e a regra da pasta; a lista acompanha cada rota nova.

Um repository por agregado/entidade que o módulo persiste. Entidade filha manipulada só junto com a mãe (linhas de um pedido) fica no repository da mãe.

### Caso de uso: controller, service e docs

```ts
// docs/create-order.docs.ts
export function CreateOrderDocs() {
  return applyDecorators(
    ApiOperation({ summary: 'Cria um pedido' }),
    ApiCreatedResponse({ type: OrderResponseDto }),
    ApiBadRequestResponse({ description: 'Corpo inválido' }),
    ApiConflictResponse({ description: 'Número de pedido já usado' }),
  );
}

// controllers/create-order.controller.ts
@ApiTags('orders')
@Controller('orders')
export class CreateOrderController {
  constructor(private readonly service: CreateOrderService) {}

  @Post()
  @CreateOrderDocs()
  handle(@CurrentTenant() tenantId: string, @Body() dto: CreateOrderDto): Promise<OrderResponseDto> {
    return this.service.execute(tenantId, dto);
  }
}

// services/create-order.service.ts
@Injectable()
export class CreateOrderService {
  constructor(private readonly orders: OrderRepository) {}

  async execute(tenantId: string, dto: CreateOrderDto): Promise<OrderResponseDto> {
    const row = await this.orders.runInTransaction((tx) => this.orders.create(tenantId, toCreateOrderData(dto), tx));
    return toOrderResponse(row);
  }
}
```

- **Controller:** um método `handle()`, uma rota, um service injetado no campo `service` (ou com o nome do caso de uso, `createOrderService`, se o projeto já usa assim). Guards e `@ApiTags`/`@ApiBearerAuth` na classe; nenhum outro decorator de Swagger: a documentação da rota é o `@<Acao><Recurso>Docs()`. Sem lógica: transformação de dado vai para o service ou o mapper.
- **Service:** um método público `execute(input): Promise<output>`; métodos privados de apoio são permitidos. Pode injetar service de outro módulo (auditoria, resumo exportado). Lógica que vários casos de uso do módulo repetem vai para função pura em `utils/`, para o mapper ou para o repository. Service de apoio sem `execute()` (emissão de token, cliente de gateway) é aceito quando tem estado ou dependência injetada e nenhuma rota; um service "genérico" com um método por operação, não.
- **Responsabilidade única (limiares de alerta, não gate):** service com mais de cerca de 300 linhas ou 8 dependências injetadas está fazendo demais. Ao passar, extraia um service de apoio do módulo. O review cobra o motivo de quem fica acima. Por função, o limite é do lint: complexidade até 15 e até 60 linhas, quando o projeto as liga.
- **Regra de três:** na terceira repetição, extraia. O lugar segue o alcance: `utils/` do módulo → `src/common` → pacote compartilhado. Constante com significado é exceção e sobe no segundo uso ([constants.md](../../../references/constants.md) §2).
- **Docs:** um arquivo por rota, função que devolve `applyDecorators(...)` com a operação, a resposta de sucesso e **os erros que o service lança** (404, 409, 422…). `docs/index.ts` reexporta.
- **Módulo:** todos os controllers em `controllers` e todos os services em `providers`; `exports` só do que outro domínio usa.
- **Ordem das rotas:** com um controller por rota, a precedência entre rotas do mesmo prefixo vem da ordem do array `controllers`. Rota fixa (`GET /orders/export`) vem **antes** da rota com parâmetro (`GET /orders/:id`); senão, `export` cai no handler do `:id`. Trave com `<domínio>.module.spec.ts`: copie o helper [`templates/nest/route-order.ts`](../../../templates/nest/route-order.ts) (com a spec ao lado, sem o `.txt` que ela tem em modo sync) para `src/common/testing/` e afirme `expect(shadowedRoutes(moduleControllers(OrdersModule))).toEqual([])`. Ele lê o array `controllers` do `@Module` e acusa rota fixa registrada depois de uma `/:param` do mesmo método (ou `@All`), inclusive com path em array.
- Com contratos Zod (`monorepo:contracts`), o `@ZodResponse` fica no controller, porque também serializa a resposta; o docs leva a operação e os erros.

### `<entidade>.select.ts`

Constantes de `select` e `orderBy`, tipadas por `satisfies` (o tipo literal é preservado para o `GetPayload`):

```ts
export const ORDER_SELECT = {
  id: true, number: true, status: true, totalCents: true,
  customer: { select: { id: true, name: true } },
} as const satisfies Prisma.OrderSelect;

export const ORDER_LIST_ORDER = [{ number: 'desc' }] as const satisfies Prisma.OrderOrderByWithRelationInput[];
```

- `select` explícito sempre: nada de model inteiro com campo sensível ou interno.
- Um select por forma de leitura que se repete (`*_SELECT`, `*_SUMMARY_SELECT`); select de uso único pode ficar inline no repository.
- Não importa nada do módulo (só `@prisma/client`). É a base do grafo e evita ciclo.

### `<entidade>.repository.interface.ts`

```ts
export type OrderRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;
export interface CreateOrderData { customerId: string; lines: OrderLineData[] }   // forma de domínio
export interface ListOrdersParams { tenantId: string; skip: number; take: number; status?: OrderStatus; search?: string }
export interface ListOrdersResult { rows: OrderSummaryRow[]; total: number }

export interface IOrderRepository extends ITransactionalRepository {   // runInTransaction vem da base (§6)
  findById(tenantId: string, id: string, tx?: Prisma.TransactionClient): Promise<OrderRow | null>;
  findManyPaginated(params: ListOrdersParams): Promise<ListOrdersResult>;
  create(tenantId: string, data: CreateOrderData, tx: Prisma.TransactionClient): Promise<OrderRow>;
}
```

- Tipos `Row` derivados do select: o service enxerga exatamente os campos lidos.
- `data` e `params` com forma de domínio, não `Prisma.XCreateInput`/`XWhereInput`: a montagem do input é do repository/builder.
- JSDoc curto com o contrato: escopo de tenant, `null` em não encontrado, sem tradução de erro.

### `<entidade>.repository.ts`

```ts
@Injectable()
export class OrderRepository extends PrismaRepository implements IOrderRepository {
  // sem construtor: o PrismaService chega pela base. Com outra dependência: constructor(prisma: PrismaService, x: X) { super(prisma); }

  findById(tenantId: string, id: string, tx?: Prisma.TransactionClient) {
    return (tx ?? this.prisma).order.findFirst({ where: { id, tenantId }, select: ORDER_SELECT });
  }

  async findManyPaginated(params: ListOrdersParams) {
    const where = buildOrderListWhere(params);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.order.findMany({ where, orderBy: [...ORDER_LIST_ORDER], skip: params.skip, take: params.take, select: ORDER_SUMMARY_SELECT }),
      this.prisma.order.count({ where }),
    ]);
    return { rows, total };
  }
}
```

### `<entidade>-prisma.builder.ts`

Funções puras exportadas que devolvem `Prisma.XWhereInput` ou input de escrita, cada uma com spec sem mock. **Obrigatório** quando o `where` ou o `data` tem regra:

- filtro opcional ou busca (`if (filters.status !== undefined) where.status = …`);
- escopo de acesso (dono, grupo, tenant derivado de relação);
- soft delete;
- intervalo de datas;
- input de escrita com `connect`, valor derivado ou normalização (`''` → `null`).

Consulta sem condição (`where: { id }`, `where: { id, tenantId }`) e select fixo ficam inline no repository. Spread condicional no repository (`...(status ? { status } : {})`) é sinal de builder faltando; spread de constante do builder (`{ id, ...ACTIVE_ORDER_WHERE }`) é o uso esperado.

```ts
/** Pedido não removido: toda leitura e escrita parte daqui. */
export const ACTIVE_ORDER_WHERE = { deletedAt: null } as const satisfies Prisma.OrderWhereInput;

/**
 * Filtros + escopo do ator num ponto só (lista, export e contagem reusam).
 * `none` nunca casa nada (fail-closed); `own` restringe ao dono; `all` não restringe.
 */
export function buildOrderScopedWhere(filters: OrderListFilters): Prisma.OrderWhereInput {
  if (filters.scope.kind === 'none') return { id: { in: [] }, ...ACTIVE_ORDER_WHERE };
  const where: Prisma.OrderWhereInput = { ...ACTIVE_ORDER_WHERE };
  if (filters.status !== undefined) where.status = filters.status;
  if (filters.search) where.number = { contains: filters.search, mode: 'insensitive' };
  const createdAt = buildDateRange(filters.from, filters.to);
  if (createdAt) where.createdAt = createdAt;
  if (filters.scope.kind === 'own') where.customerId = filters.scope.customerId;
  return where;
}

/** `YYYY-MM-DD` (validado no DTO): `from` à 0h UTC, `to` ao fim do dia, inclusivos; `undefined` sem nenhum dos dois. */
function buildDateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (from === undefined && to === undefined) return undefined;
  return {
    ...(from !== undefined && { gte: new Date(`${from}T00:00:00.000Z`) }),
    ...(to !== undefined && { lte: new Date(`${to}T23:59:59.999Z`) }),
  };
}

export function buildOrderCreateInput(tenantId: string, data: CreateOrderData): Prisma.OrderCreateInput {
  return {
    tenant: { connect: { id: tenantId } },
    customer: { connect: { id: data.customerId } },
    note: data.note ? data.note : null, // undefined, null e '' viram um estado só
  };
}

export function buildOrderSoftDeleteInput(now: Date, deletedBy: string): Prisma.OrderUpdateInput {
  return { deletedAt: now, deletedBy };
}
```

```ts
// <entidade>-prisma.builder.spec.ts: sem mock, um caso por ramificação
it('escopo none nunca casa, mesmo com filtros', () => {
  expect(buildOrderScopedWhere({ status: 'PAID', scope: { kind: 'none' } })).toEqual({ id: { in: [] }, deletedAt: null });
});
it('sem filtros não escreve chave vazia', () => {
  expect(buildOrderScopedWhere({ scope: { kind: 'all' } })).toEqual({ deletedAt: null });
});
```

- **Soft delete:** `ACTIVE_X_WHERE` entra em toda leitura, inclusive `findById` (`where: { id, ...ACTIVE_ORDER_WHERE }`); método que inclui removidos diz no nome (`findByIdIncludingDeleted`). O update da remoção sai de `buildXSoftDeleteInput`.
- **Escopo:** o tipo do escopo (`{ kind: 'all' } | { kind: 'own'; … } | { kind: 'none' }`) vem do service, que o resolve a partir do ator; o builder só o traduz. Escopo desconhecido ou vazio nunca vira "sem filtro".
- **Nomes:** `buildXScopedWhere`/`buildXListWhere`, `buildXSearchWhere`, `buildXCreateInput`, `buildXUpdateInput`, `buildXSoftDeleteInput`. Constantes de `where` reusadas: `ACTIVE_X_WHERE`.
- Montar input do Prisma é do builder, nunca do mapper nem do service.

### `<entidade>.sql.ts` (opcional)

SQL cru que o ORM não expressa (lock `FOR UPDATE`, CTE, agregação com janela) fica num arquivo irmão do repository, como função que recebe os parâmetros e devolve `Prisma.sql` (tagged template, parametrizado). Nunca `$queryRawUnsafe` com interpolação de string. O repository chama `(tx ?? this.prisma).$queryRaw(lockOrderSql(id))`. A escrita e a busca vetorial (pgvector) também ficam aqui, com o vetor como parâmetro e cast `::vector` ([ai-embeddings.md](ai-embeddings.md) § 3).

## 3. Imports (sem ciclo)

| Arquivo                                  | Pode importar                                                                                | Não importa                                         |
| ---------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `*.select.ts`                            | `@prisma/client`, constantes de `<domínio>-rules.ts`                                         | o resto do módulo                                   |
| `*.interface.ts`                         | select (tipos), tipos de domínio do módulo, `transactional-repository.interface.ts`          | repository (inclusive a base), builder, `services/` |
| `transactional-repository.interface.ts`  | `@prisma/client` (tipo da transação)                                                         | repository, `PrismaService`, nada de módulo         |
| `*-prisma.builder.ts`                    | tipos da interface, `<domínio>-rules.ts`, utils de `src/common`                              | `services/`, `PrismaService`                        |
| `*.sql.ts`                               | `@prisma/client` (`Prisma.sql`)                                                              | nada do módulo                                      |
| `*.repository.ts`                        | select, interface, builder, `*.sql.ts`, `PrismaService`, base `PrismaRepository`             | `services/`, `dtos/`, `mappers/`                    |
| `services/`, `mappers/`                  | repository (classe), tipos `Row`/`data` da interface, `Prisma.TransactionClient`             | `PrismaService`, `*.select.ts`, builder, `*.sql.ts` |

Regra de domínio compartilhada por DTO e builder (lista de status, nome normalizado, limite) fica na raiz do módulo (`<domínio>-rules.ts`), não em `services/`. Esse arquivo não importa nada do módulo.

## 4. Registro e injeção

- A classe concreta entra em `providers` do módulo, e em `exports` quando outro domínio usa. Sem token `Symbol`: a interface documenta o contrato e o teste mocka a classe.
- Token (`{ provide: X_REPOSITORY, useClass: … }` + `@Inject`) só quando houver mais de uma implementação real.
- Campo com o nome do domínio: `private readonly orders: OrderRepository` (`this.orders.findById(…)`).
- Função que só precisa de parte do repository recebe `Pick<IXRepository, 'countActive'>`: fica testável sozinha.

## 5. Contrato do repository

- Devolve `Row`, `null`, `boolean` ou `{ rows, total }`. **Nunca** DTO de resposta nem exceção HTTP.
- Não encontrado → `null`; o service decide o 404 (um helper `findXOrThrow` no service evita repetição).
- **Não traduz erro do Prisma.** `P2002`/`P2025`/`P2003` sobem; a tradução fica num lugar só: no filtro de exceção global ou num util chamado pelo service. O projeto escolhe um e registra no `AGENTS.md` da API ou num ADR.
- **Tenant:** em projeto multi-tenant, todo método recebe o tenant como **primeiro parâmetro** e filtra por ele, inclusive no `where` de `update` e `delete` (`where: { id, tenantId }`). Exceção só para busca por segredo em rota anônima (token de convite, link público), nomeada na interface.
- **Soft delete e escopo:** filtrados aqui, pelo builder (`ACTIVE_X_WHERE`, `buildXScopedWhere`). O service não monta nem completa `where`.
- **Paginação:** `findManyPaginated({ skip, take, ...filtros }): Promise<{ rows, total }>` com `$transaction([findMany, count])` e o mesmo `where`. O service calcula `skip`/`take` e monta o meta da resposta.

## 6. Transações e locks

- **Um ponto só para abrir a transação:** a base abstrata `PrismaRepository`, ao lado do `PrismaService` (ex.: `src/common/database/prisma.repository.ts`), implementa `runInTransaction<T>(fn, options?)` uma vez; cada repository a estende. O contrato `ITransactionalRepository` fica num arquivo próprio, sem `.repository.ts` no nome, para a interface de cada repository estendê-lo sem importar um repository (§3). O service chama `this.<domínio>.runInTransaction(async (tx) => …)` e orquestra o caso de uso dentro dela, repassando `tx` aos repositories envolvidos. Decisão e alternativas descartadas no ADR 0009 do agent-harness (`docs/adr/0009-transacao-nest-em-base-de-repository.md`).

  ```ts
  // src/common/database/transactional-repository.interface.ts
  export interface TransactionOptions {
    isolationLevel?: Prisma.TransactionIsolationLevel;
    maxWait?: number;
    timeout?: number;
  }

  export interface ITransactionalRepository {
    runInTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, options?: TransactionOptions): Promise<T>;
  }

  // src/common/database/prisma.repository.ts
  @Injectable()
  export abstract class PrismaRepository implements ITransactionalRepository {
    constructor(protected readonly prisma: PrismaService) {}

    runInTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, options?: TransactionOptions): Promise<T> {
      return this.prisma.$transaction(fn, options);
    }
  }
  ```

- Repository **não** reimplementa `runInTransaction` nem outro wrapper de `$transaction(fn)`: opção de transação (isolamento, `timeout`) vai pelo `options` da base (`this.orders.runInTransaction(fn, { isolationLevel: 'Serializable' })`). O `$transaction([findMany, count])` da paginação (§5) é leitura em lote, não wrapper, e fica no método.
- O nome da base termina em `.repository.ts` para o gate `architecture` tratar a base como camada de dados (o client injetado ali não é achado). Sem `TransactionRunner` injetado no service: seria mais uma dependência por caso de uso e uma infra a liberar em `architecture.dataLayer.allow` em todo projeto.
- Método que participa de transação recebe `tx?: Prisma.TransactionClient` como **último** parâmetro e usa `(tx ?? this.prisma)`. Só os que de fato rodam em transação; não acrescente `tx` "por via das dúvidas".
- `tx` **obrigatório** quando a escrita nunca pode acontecer fora de transação (cabeçalho + linhas, conta + credencial).
- `Prisma.TransactionClient` direto, sem alias por domínio. O mesmo `tx` passa entre repositories de domínios diferentes; nunca se abre transação aninhada.
- Lock (`SELECT … FOR UPDATE` via `tx.$queryRaw`, SQL no `<entidade>.sql.ts`) só quando a regra depende de estado que muda em concorrência (contagem, limite, status). Update simples confia no `P2025`.
- Helper transversal que não pertence a um domínio (sequência numérica, lock de entidade raiz usado por vários módulos) fica como **função** em `src/common`, recebendo `tx`.

## 7. Mappers

- Funções puras em `mappers/<entidade>.mapper.ts` (`toOrderResponse(row: OrderRow): OrderResponseDto`), sem `@Injectable`, sem I/O.
- Recebem o `Row` da interface; devolvem o DTO de resposta. Campo calculado de apresentação (rótulo, status derivado para a tela) entra aqui.
- Spec própria sem mock.

## 8. Testes

- **Spec por controller e por service**, ao lado do arquivo (`<acao>-<recurso>.controller.spec.ts`, `<acao>-<recurso>.service.spec.ts`). A do controller instancia a classe direto, sem `TestingModule`, com o service como objeto (`new CreateOrderController({ execute } as unknown as CreateOrderService)`), e confere que `handle()` repassa a entrada ao `execute()` e devolve o resultado. A do service cobre a regra e os erros do caso de uso.
- **Service:** repository mockado como objeto, sem imitar o client do Prisma:
  ```ts
  const orders = { findById: vi.fn(), runInTransaction: runInTx() } as unknown as OrderRepository;
  // testing/<domínio>-fixtures.ts
  export const runInTx = () => vi.fn((fn: (t: Prisma.TransactionClient) => unknown) => fn({} as Prisma.TransactionClient));
  ```
  O `runInTransaction` herdado da base se mocka igual ao de antes: o service não sabe de onde ele vem. Ordem que importa (lock antes da leitura) se afirma com `mock.invocationCallOrder`.
- **Builder e mapper:** spec direta, sem mock.
- **Repository:** coberto pelo e2e contra o banco de teste; spec própria só para lógica que não passa pelo e2e.
- `testing/` fora do build (`tsconfig.build.json` → `exclude: ["**/testing/**"]`).

## 9. Nível estrito (opcional, por ADR)

O padrão acima (nível 1) deixa os tipos do Prisma chegarem ao service pelo `Row`. Quando o projeto quer o service sem nenhum tipo do Prisma (domínio rico, ORM trocável, vários consumidores do mesmo repository):

- a interface não importa `@prisma/client` e devolve tipos de domínio (`Order`, `OrderSummary`);
- `repositories/<entidade>.persistence.mapper.ts` converte `Row` → domínio, dentro da camada de dados;
- `mappers/` continua convertendo domínio → DTO de resposta;
- `tx` vira um tipo opaco do projeto (`TransactionContext`) em vez de `Prisma.TransactionClient`, inclusive no contrato: `ITransactionalRepository` declara `runInTransaction<T>(fn: (tx: TransactionContext) => Promise<T>, options?)` e não importa `@prisma/client`; só a base `PrismaRepository` converte o `TransactionContext` no client da transação.

Builder, select e mapper não ganham interface em nenhum dos níveis: são funções e constantes atrás da costura do repository. O que se fiscaliza é a direção dos imports (§3).

## 10. Conferência no review

A estrutura por caso de uso (§2) se confere pelos três primeiros greps abaixo ou, com `architecture.nest.mode` em `warn` ou `error` no `.harness/config.json`, pelo gate `architecture`: um handler por controller, `@<X>Docs()`, só `execute()` público (services de apoio em `architecture.nest.supportServices`), service e mapper sem select, builder ou sql, e where com regra montada no repository (falta o builder). Regras e chaves em `/flow:gates`. Para a camada de dados, o gate `architecture` do `gates` (plugin `flow`) faz a primeira checagem de forma determinística: client do banco fora da camada de dados (erro em `mode: "error"`) e imports de select/builder na direção errada (aviso). Ligue em `.harness/config.json` → `architecture.dataLayer`, com a infra autorizada em `allow`; `warn` durante a migração. Os greps abaixo cobrem o resto:

```bash
grep -HcE "@(Get|Post|Put|Patch|Delete)\(" src/modules/*/controllers/*.controller.ts | grep -v ":1$"          # vazio: uma rota por controller
grep -rLE "^\s+(async )?execute\(" src/modules/*/services/*.service.ts                                         # só services de apoio (token, gateway)
grep -rnE "@Api(Operation|\w+Response|Query|Param|Body)\(" src/modules/*/controllers                      # vazio: docs em docs/
grep -rln "PrismaService" src/modules | grep -v /repositories/      # deve listar só a infra nomeada no AGENTS.md
grep -rlnE "\.select'|-prisma\.builder'|\.sql'" src/modules/*/services src/modules/*/mappers   # vazio
grep -rn "HttpException\|NotFoundException\|Dto\b" src/modules/*/repositories            # vazio
grep -nE "\.\.\.\(|where\.\w+ = " src/modules/*/repositories/*.repository.ts       # vazio: where com regra vai para o builder
grep -rn "queryRawUnsafe\|executeRawUnsafe" src/modules                                  # vazio: SQL cru com Prisma.sql
grep -nE '^\s+(async\s+)?runInTransaction\s*[<(]' src/modules/*/repositories/*.repository.ts   # vazio: runInTransaction só na base (§6)
```

Com Drizzle, troque `PrismaService` por `@Inject(DB)` no primeiro grep.

Migração de projeto que ainda injeta o client do banco nos services, ou que tem um controller e um service por módulo: registre a decisão em ADR, migre um módulo de referência primeiro e depois um domínio por PR. Durante a migração, módulo ainda não migrado não é achado de review.

## 11. Outros ORMs (Drizzle)

As camadas, o contrato (§5), os imports (§3) e os testes (§8) não mudam. Muda a forma:

| Prisma                                                     | Drizzle |
| ---------------------------------------------------------- | --- |
| `PrismaService` injetado no repository                     | client por token do módulo de banco: `@Inject(DB) private readonly db: Database` |
| base `PrismaRepository` com `this.prisma.$transaction(fn)` | base `DrizzleRepository` (`drizzle.repository.ts`) com `@Inject(DB) protected readonly db` e `this.db.transaction(fn)` |
| `<entidade>.select.ts` com `satisfies Prisma.XSelect`      | objeto de colunas `as const` (`{ id: orders.id, total: orders.totalCents }`) passado a `db.select(…)` |
| `Row` via `Prisma.XGetPayload<{ select }>`                 | `Row` via `InferSelectModel<typeof tabela>` ou o tipo inferido do objeto de colunas |
| `<entidade>-prisma.builder.ts` → `Prisma.XWhereInput`      | `<entidade>-drizzle.builder.ts` → `SQL \| undefined` montado com `and(…)`, `eq(…)`, `ilike(…)` (o gate `architecture` reconhece os dois nomes; builder com outro nome não é tratado como da camada de dados) |
| `ACTIVE_X_WHERE = { deletedAt: null }`                     | `const activeOrder = isNull(orders.deletedAt)`, combinado com `and(activeOrder, …)` |
| escopo `none` → `{ id: { in: [] } }`                       | escopo `none` → `sql\`false\`` (nunca `undefined`, que no `where` significa "sem filtro") |
| `<entidade>.sql.ts` com `Prisma.sql`                       | `<entidade>.sql.ts` com o `sql` do Drizzle (parametrizado), executado por `db.execute(…)` |
| `$transaction([findMany, count])`                          | `Promise.all([select…limit/offset, db.$count(tabela, where)])` ou dentro de `db.transaction` |
| `Prisma.TransactionClient`                                 | um tipo do módulo de banco (ex.: `DbTransaction`), declarado uma vez, nunca por domínio |
| `P2002` / `P2025` / `P2003`                                | código do Postgres no erro: `23505` (único), `23503` (FK); não encontrado é `null` do select |

Conversão de tipo do banco (`numeric` como string → `number`) é responsabilidade do repository, na borda; o service já recebe o valor do domínio.

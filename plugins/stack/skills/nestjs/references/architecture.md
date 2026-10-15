# Arquitetura de módulo NestJS (camada de dados)

Padrão do harness para acesso a dados. As camadas e as regras valem para todo projeto Nest, com qualquer ORM; os exemplos usam Prisma e a §11 traz os equivalentes no Drizzle. Vale salvo ADR do projeto (`docs/adr/`, via `/sdd:adr`) que registre outra decisão. Onde o projeto já tem módulo de referência (`stack.reference` em `.harness/config.json`), ele mostra a forma concreta; esta página diz as regras.

## 1. Camadas e direção

```
controller → service → repository → ORM (Prisma, Drizzle…)
                ↓
             mappers/ (Row → DTO de resposta)
```

- **Controller:** recebe, valida pelo DTO, chama um service e devolve o DTO de resposta.
- **Service:** regra de negócio, autorização por dono/tenant, 404, paginação (janela e meta), transação de caso de uso e mapeamento para a resposta.
- **Repository:** único lugar que fala com o ORM. Sem regra de negócio, sem HTTP.
- **Quem injeta o client do banco** (`PrismaService`, o `db` do Drizzle): só `repositories/*.repository.ts`. Infraestrutura que precisa do client (health check, gravação de auditoria) é exceção **nomeada** no `AGENTS.md`. Guard, checker, listener e job também passam pelo repository.

## 2. Layout

```
src/modules/<domínio>/
  controllers/   services/   dtos/   mappers/   testing/
  repositories/
    <entidade>.repository.interface.ts   # IXRepository + tipos Row, params, data e result
    <entidade>.repository.ts             # @Injectable() XRepository implements IXRepository
    <entidade>.select.ts                 # select e orderBy fixos
    <entidade>-prisma.builder.ts         # opcional: where e data (funções puras, com spec)
```

Um repository por agregado/entidade que o módulo persiste. Entidade filha manipulada só junto com a mãe (linhas de um pedido) fica no repository da mãe.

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

export interface IOrderRepository {
  runInTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>;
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
export class OrderRepository implements IOrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  runInTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(fn);
  }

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

### `<entidade>-prisma.builder.ts` (opcional)

Funções puras exportadas, `buildXListWhere`, `buildXSearchWhere`, `buildXCreateInput(tenantId, data)`, `buildXUpdateInput(data)`, que devolvem `Prisma.XWhereInput` ou input de escrita. Use quando o `where`/`data` tem ramificação (filtros opcionais, busca, status derivado de data); consulta simples fica inline. Cada builder tem spec sem mock.

## 3. Imports (sem ciclo)

| Arquivo             | Pode importar                                                        | Não importa                                  |
| ------------------- | -------------------------------------------------------------------- | -------------------------------------------- |
| `*.select.ts`       | `@prisma/client`                                                     | nada do módulo                               |
| `*.interface.ts`    | select (tipos), tipos de domínio do módulo                           | repository, builder, `services/`             |
| `*-prisma.builder.ts` | tipos da interface, utils de `src/common`                          | `services/`, `PrismaService`                 |
| `*.repository.ts`   | select, interface, builder, `PrismaService`                          | `services/`, `dtos/`, `mappers/`             |
| `services/`, `mappers/` | repository (classe), tipos `Row`/`data` da interface, `Prisma.TransactionClient` | `PrismaService`, `*.select.ts`, builder |

Regra de domínio compartilhada por DTO e builder (lista de status, nome normalizado) fica na raiz do módulo (`<domínio>-rules.ts`), não em `services/`.

## 4. Registro e injeção

- A classe concreta entra em `providers` do módulo, e em `exports` quando outro domínio usa. Sem token `Symbol`: a interface documenta o contrato e o teste mocka a classe.
- Token (`{ provide: X_REPOSITORY, useClass: … }` + `@Inject`) só quando houver mais de uma implementação real.
- Campo com o nome do domínio: `private readonly orders: OrderRepository` (`this.orders.findById(…)`).
- Função que só precisa de parte do repository recebe `Pick<IXRepository, 'countActive'>`: fica testável sozinha.

## 5. Contrato do repository

- Devolve `Row`, `null`, `boolean` ou `{ rows, total }`. **Nunca** DTO de resposta nem exceção HTTP.
- Não encontrado → `null`; o service decide o 404 (um helper `findXOrThrow` no service evita repetição).
- **Não traduz erro do Prisma.** `P2002`/`P2025`/`P2003` sobem; a tradução fica num lugar só: no filtro de exceção global ou num util chamado pelo service. O projeto escolhe um e registra no `AGENTS.md`.
- **Tenant:** em projeto multi-tenant, todo método recebe o tenant como **primeiro parâmetro** e filtra por ele, inclusive no `where` de `update` e `delete` (`where: { id, tenantId }`). Exceção só para busca por segredo em rota anônima (token de convite, link público), nomeada na interface.
- **Paginação:** `findManyPaginated({ skip, take, ...filtros }): Promise<{ rows, total }>` com `$transaction([findMany, count])` e o mesmo `where`. O service calcula `skip`/`take` e monta o meta da resposta.

## 6. Transações e locks

- `runInTransaction<T>(fn)` no repository abre a transação; o service orquestra o caso de uso dentro dela.
- Método que participa de transação recebe `tx?: Prisma.TransactionClient` como **último** parâmetro e usa `(tx ?? this.prisma)`. Só os que de fato rodam em transação; não acrescente `tx` "por via das dúvidas".
- `tx` **obrigatório** quando a escrita nunca pode acontecer fora de transação (cabeçalho + linhas, conta + credencial).
- `Prisma.TransactionClient` direto, sem alias por domínio. O mesmo `tx` passa entre repositories de domínios diferentes; nunca se abre transação aninhada.
- Lock (`SELECT … FOR UPDATE` via `tx.$queryRaw`) só quando a regra depende de estado que muda em concorrência (contagem, limite, status). Update simples confia no `P2025`.
- Helper transversal que não pertence a um domínio (sequência numérica, lock de entidade raiz usado por vários módulos) fica como **função** em `src/common`, recebendo `tx`.

## 7. Mappers

- Funções puras em `mappers/<entidade>.mapper.ts` (`toOrderResponse(row: OrderRow): OrderResponseDto`), sem `@Injectable`, sem I/O.
- Recebem o `Row` da interface; devolvem o DTO de resposta. Campo calculado de apresentação (rótulo, status derivado para a tela) entra aqui.
- Spec própria sem mock.

## 8. Testes

- **Service:** repository mockado como objeto, sem imitar o client do Prisma:
  ```ts
  const orders = { findById: vi.fn(), runInTransaction: runInTx() } as unknown as OrderRepository;
  // testing/<domínio>-fixtures.ts
  export const runInTx = () => vi.fn((fn: (t: Prisma.TransactionClient) => unknown) => fn({} as Prisma.TransactionClient));
  ```
  Ordem que importa (lock antes da leitura) se afirma com `mock.invocationCallOrder`.
- **Builder e mapper:** spec direta, sem mock.
- **Repository:** coberto pelo e2e contra o banco de teste; spec própria só para lógica que não passa pelo e2e.
- `testing/` fora do build (`tsconfig.build.json` → `exclude: ["**/testing/**"]`).

## 9. Nível estrito (opcional, por ADR)

O padrão acima (nível 1) deixa os tipos do Prisma chegarem ao service pelo `Row`. Quando o projeto quer o service sem nenhum tipo do Prisma (domínio rico, ORM trocável, vários consumidores do mesmo repository):

- a interface não importa `@prisma/client` e devolve tipos de domínio (`Order`, `OrderSummary`);
- `repositories/<entidade>.persistence.mapper.ts` converte `Row` → domínio, dentro da camada de dados;
- `mappers/` continua convertendo domínio → DTO de resposta;
- `tx` vira um tipo opaco do projeto (`TransactionContext`) em vez de `Prisma.TransactionClient`.

Builder, select e mapper não ganham interface em nenhum dos níveis: são funções e constantes atrás da costura do repository. O que se fiscaliza é a direção dos imports (§3).

## 10. Conferência no review

O gate `architecture` do `gates` (plugin `flow`) faz a primeira checagem de forma determinística: client do banco fora da camada de dados (erro em `mode: "error"`) e imports de select/builder na direção errada (aviso). Ligue em `.harness/config.json` → `architecture.dataLayer`, com a infra autorizada em `allow`; `warn` durante a migração. Os greps abaixo cobrem o resto:

```bash
grep -rln "PrismaService" src/modules | grep -v /repositories/      # deve listar só a infra nomeada no AGENTS.md
grep -rlnE "\.select'|-prisma\.builder'" src/modules/*/services src/modules/*/mappers   # vazio
grep -rn "HttpException\|NotFoundException\|Dto\b" src/modules/*/repositories            # vazio
```

Com Drizzle, troque `PrismaService` por `@Inject(DB)` no primeiro grep.

Migração de projeto que ainda injeta o client do banco nos services: registre a decisão em ADR, migre um módulo de referência primeiro e depois um domínio por PR. Durante a migração, módulo ainda não migrado não é achado de review.

## 11. Outros ORMs (Drizzle)

As camadas, o contrato (§5), os imports (§3) e os testes (§8) não mudam. Muda a forma:

| Prisma                                   | Drizzle                                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `PrismaService` injetado no repository   | client por token do módulo de banco: `@Inject(DB) private readonly db: Database`                |
| `<entidade>.select.ts` com `satisfies Prisma.XSelect` | objeto de colunas `as const` (`{ id: orders.id, total: orders.totalCents }`) passado a `db.select(…)` |
| `Row` via `Prisma.XGetPayload<{ select }>` | `Row` via `InferSelectModel<typeof tabela>` ou o tipo inferido do objeto de colunas            |
| builder → `Prisma.XWhereInput`           | builder → `SQL \| undefined` montado com `and(…)`, `eq(…)`, `ilike(…)`                          |
| `$transaction([findMany, count])`        | `Promise.all([select…limit/offset, db.$count(tabela, where)])` ou dentro de `db.transaction`    |
| `Prisma.TransactionClient`               | um tipo do módulo de banco (ex.: `DbTransaction`), declarado uma vez, nunca por domínio          |
| `P2002` / `P2025` / `P2003`              | código do Postgres no erro: `23505` (único), `23503` (FK); não encontrado é `null` do select     |

Conversão de tipo do banco (`numeric` como string → `number`) é responsabilidade do repository, na borda; o service já recebe o valor do domínio.

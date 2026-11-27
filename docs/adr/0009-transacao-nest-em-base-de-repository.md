# 0009. Transação do NestJS aberta por uma base única de repository

- **Status:** aceita
- **Data:** 2026-11-27
- **Relacionada a:** #291 (épico #290); `stack:nestjs` → [references/architecture.md](../../plugins/stack/skills/nestjs/references/architecture.md) §6; checklist do [`/flow:review`](../../plugins/flow/commands/review.md)

## Contexto

O `stack:nestjs` mandava cada repository implementar `runInTransaction<T>(fn)`, um repasse de uma linha para `this.prisma.$transaction(fn)`. Num projeto consumidor, o `code-reviewer`, com a regra "framework primeiro" no prompt do projeto, acusou o padrão como duplicação (o mesmo wrapper em 4 repositories) e sugeriu `@nestjs-cls/transactional`. O harness prescrevia o que o review do próprio harness acusava.

Pesaram quatro critérios:

- **Dependência nova:** cada pacote a mais entra em todo projeto Nest que segue o padrão, com atualização e alerta de segurança para acompanhar.
- **Teste do service com o repository mockado** (§8 da referência): o service se testa sem banco e sem imitar o client do ORM.
- **Fronteira de camadas:** só a camada de dados injeta o client do banco (§1). O gate `architecture` (`architecture.dataLayer`) confere isso e trata como camada de dados a pasta `repositories/` e qualquer `*.repository.ts`.
- **Custo de migração** dos projetos que já têm o wrapper em cada repository.

## Opções consideradas

1. **(a) Manter `runInTransaction` em cada repository.** Zero migração, mas o wrapper se repete a cada repository novo e o review continua acusando com razão: é a duplicação que a regra de três manda extrair.
2. **(b) Extrair para um ponto só, sem dependência nova.** Duas formas:
   - **(b1) Base abstrata `PrismaRepository`** com `runInTransaction` implementado uma vez; cada repository a estende. O service e o teste não mudam.
   - **(b2) Provider `TransactionRunner`** (ou um método no `PrismaService`) injetado no service. Tira o método dos repositories, mas acrescenta uma dependência a cada caso de uso com transação, faz o service depender de uma peça de infraestrutura que embrulha o client do banco e obriga cada projeto a liberá-la em `architecture.dataLayer.allow` (o gate acusa client injetado fora da camada de dados).
3. **(c) `@nestjs-cls/transactional` com o adapter do Prisma.** Propaga a transação por contexto (CLS), sem passar `tx`. Descartada por três motivos, cada um suficiente:
   - **Dependências novas** (`@nestjs-cls/transactional` e `@nestjs-cls/transactional-adapter-prisma`, sobre o `nestjs-cls`) em todo projeto Nest que segue o padrão, para resolver um repasse de uma linha.
   - **Contexto implícito:** qual método participa da transação deixa de aparecer na assinatura. Hoje o `tx` explícito documenta isso, e o review acusa o método chamado dentro da transação sem `tx`; com CLS, o mesmo erro passa calado.
   - **Teste do service mais pesado:** o service passa a depender do módulo CLS (ou de um mock do `TransactionHost`) em vez de só do repository mockado (§8 da referência).

   Como complemento, a régua de maturidade em definição (#298) pede que uma dependência que vira padrão do harness esteja em "Adotar".

## Decisão

Opção **(b1)**: a base abstrata `PrismaRepository`, decidida pelo dono em 27/11/2026 entre (a), (b) e (c), com a forma (b1) escolhida na implementação.

- Fica ao lado do `PrismaService` (ex.: `src/common/database/prisma.repository.ts`), injeta o `PrismaService` como `protected readonly prisma` e implementa `runInTransaction<T>(fn, options?)` com `this.prisma.$transaction(fn, options)` (isolamento, `maxWait`, `timeout`).
- O contrato `ITransactionalRepository` (e o tipo das opções) fica num arquivo próprio, sem `.repository.ts` no nome (`src/common/database/transactional-repository.interface.ts`). A interface de cada repository o estende sem importar um repository, como manda a tabela de imports (§3 da referência). No nível estrito (§9), o contrato usa o `TransactionContext` do projeto, não `Prisma.TransactionClient`.
- O nome da base termina em `.repository.ts`, então o gate `architecture` já a trata como camada de dados: nenhuma exceção nova em `allow`.
- O service segue chamando `this.<domínio>.runInTransaction(async (tx) => …)` e repassando `tx` aos repositories envolvidos. O teste do service segue mockando o repository com `runInTransaction: runInTx()`.
- Repository não reimplementa o wrapper. Opção de transação vai pelo `options` da base. O `$transaction([findMany, count])` da paginação é leitura em lote e continua no método.
- No Drizzle, a mesma forma: base `DrizzleRepository` com `@Inject(DB) protected readonly db` e `this.db.transaction(fn)`.
- O `/flow:review` acusa o wrapper **reimplementado** num repository e não acusa o uso do método herdado da base. Não são achado: o wrapper por repository num projeto com ADR próprio que o mantenha, e a falta de biblioteca de transação por CLS sem ADR do projeto que a adote.
- O `harness doctor` avisa (convenção `nest-base-transaction`) o repository de app Nest que declara o próprio `runInTransaction`; o projeto com ADR que mantém o wrapper a cala em `conventions.ignore`.

A forma (b1) venceu a (b2) porque mantém o Prisma dentro da camada de dados sem exceção no gate, não acrescenta dependência ao service e migra só os repositories.

## Consequências

- **Melhora:** um ponto só para abrir a transação e para mudar opção dela; o review do harness e a referência deixam de se contradizer; nenhuma dependência nova.
- **Piora:** herança. Todo repository passa a expor `runInTransaction`, inclusive o que nunca abre transação, e qual repository abre a transação de um caso de uso com vários domínios continua sendo escolha do service (o do agregado principal).
- **Passa a exigir:** um repository que precisa de outra dependência declara o construtor e chama `super(prisma)`.
- **Migração:** opcional e incremental. Projeto com o wrapper em cada repository cria a base e troca um repository por vez; service e teste não mudam. Enquanto a migração não termina, o review acusa o wrapper só nos repositories que o diff toca.
- Projeto que preferir (a) ou (c) registra um ADR próprio, que vale sobre a referência do harness; com ele, o review não acusa o padrão do projeto.

## Evidência

Na referência do harness:

```bash
grep -n "abstract class PrismaRepository\|extends PrismaRepository" plugins/stack/skills/nestjs/references/architecture.md
grep -n "reimplementado num repository" plugins/flow/commands/review.md
node --test --test-name-pattern "#291" tests/harness.test.mjs
```

Resultado em 2026-11-27: a base aparece em §6 e o `OrderRepository` do exemplo a estende; o checklist do review traz o item do wrapper reimplementado; o teste da convenção `nest-base-transaction` passa (acusa a declaração no repository, não a interface, a spec, a chamada no service nem a base em `src/common`).

Num projeto consumidor (o grep de §10 da referência):

```bash
grep -nE '^\s+(async\s+)?runInTransaction\s*[<(]' src/modules/*/repositories/*.repository.ts   # vazio: runInTransaction só na base
harness doctor                                    # sem o aviso nest-base-transaction
gates --only architecture                         # a base em *.repository.ts não é acusada
```

---
name: contracts
description: Contratos compartilhados entre a API NestJS e o front Next.js num monorepo, com schema Zod como fonte única — onde ficam no pacote compartilhado, regras de escrita do schema, como viram DTO de entrada e de resposta no Nest (nestjs-zod: createZodDto, ZodValidationPipe, ZodResponse com ZodSerializerInterceptor, Swagger), como o Next usa no formulário (zodResolver), na Server Action e na validação da resposta da API, formato de erro comum e como evoluir o contrato sem quebrar o outro lado. Use quando pedirem "cria o schema de <x>", "compartilha o DTO com o front", "valida o body com o mesmo schema do formulário", "a API mudou o campo e o front quebrou", "tipa o fetch com o tipo da API", "o swagger não mostra o DTO zod", ou ao criar ou alterar arquivo do pacote de contratos. NÃO use em projeto sem pacote de contratos compartilhado (use stack:nestjs, com class-validator), para as camadas do módulo ou da feature (use stack:nestjs e stack:nextjs) nem para criar a feature inteira (use monorepo:scaffold).
argument-hint: "[domínio ou tópico: schema | nest | next | errors | evolve]"
---

# Contratos compartilhados (Zod)

## Quando vale

Em monorepo com API e front no mesmo repo, **o schema Zod do pacote compartilhado é a fonte única** do formato de entrada e de saída. Isso substitui, no projeto, a seção de DTO com `class-validator` do `stack:nestjs` (§3). As outras regras do `stack:nestjs` e do `stack:nextjs` (camadas, mapper, repository, view-model) continuam valendo.

A decisão precisa estar registrada no projeto (ADR em `docs/adr/` e uma linha no `AGENTS.md` da raiz, porque vale para a API e o front, dizendo que esta skill prevalece sobre o §3 do `stack:nestjs`, porque as duas podem disparar ao editar um DTO). Sem ela, e com o projeto usando `class-validator`, siga o `stack:nestjs` e proponha o ADR em vez de misturar os dois.

Confira as versões instaladas (`zod`, `nestjs-zod`, `@hookform/resolvers`) antes de usar uma API: o Zod 4 mudou nomes em relação ao 3 (`z.email()`, `z.iso.datetime()`, `z.flattenError()`).

## 1. Onde fica

```
packages/shared/src/
  <domínio>/<domínio>.schema.ts     # schemas e tipos do domínio
  <domínio>/<domínio>-rules.ts      # opcional: limites e constantes (monorepo:workspace §1)
  common/pagination.schema.ts       # query e resposta paginada
  common/api-error.schema.ts        # formato de erro da API
  index.ts                          # reexporta o público
```

- O pacote não tem dependência de runtime além de `zod`. Recurso da plataforma comum aos dois lados, como `Intl`, é permitido. Nada de Nest, React, Prisma ou API do Node: ele roda na API, no servidor do Next e no navegador. Outra dependência de runtime pede decisão registrada.
- O schema não tem regra de negócio além da validação de formato; sem segredo; sem texto que dependa de ambiente. Validação pura, como a de documento, é uma função do pacote que o schema chama em `.refine`. O que mais cabe no pacote está em `monorepo:workspace` §1.
- Nomes: `createUserSchema` / `CreateUserInput`, `updateUserSchema`, `listUsersQuerySchema` / `ListUsersQuery`, `userResponseSchema` / `UserResponse`. O tipo vem sempre de `z.infer` (ou `z.input` quando o schema transforma; veja §2).

## 2. Regras do schema

- **Entrada (body):** `z.strictObject` rejeita campo desconhecido (o equivalente ao `forbidNonWhitelisted`). **Resposta:** `z.object`, que descarta campo extra.
- **Limites explícitos:** `.max()` em todo texto livre, `.int().min().max()` em número, `.max()` em lista. Paginação com teto (`take` máximo). Limite com significado é constante nomeada, e a mensagem que o cita interpola a constante (`monorepo:workspace` §1).
- **Query string** chega como texto: `z.coerce.number()`, `z.coerce.boolean()` só para `"true"`/`"false"` validados.
- **Datas** trafegam como string: `z.iso.datetime()`. A conversão para `Date` é da borda (repository), não do contrato.
- **Enum** como `z.enum(STATUS)` com `export const STATUS = [...] as const`: o front usa a mesma lista nas opções.
- **Mensagens** no idioma da interface: elas aparecem no formulário e no 400 da API.
- **Transform e default** mudam o tipo de entrada × saída. O formulário trabalha com `z.input<typeof s>` e a API recebe `z.output`. Evite transform em schema de body compartilhado com formulário, a não ser normalização simples (`trim`, `toLowerCase`).
- **Atualização parcial:** `createUserSchema.partial()` ou `.pick()`/`.omit()`; derive, não duplique.

## 3. Na API (NestJS)

Resumo; código completo em [references/nest.md](references/nest.md).

- DTO = `class CreateUserDto extends createZodDto(createUserSchema) {}`, importado **como valor** (nunca `import type`: o Nest lê o tipo em tempo de execução).
- `ZodValidationPipe` global (`APP_PIPE`): body, query e params com DTO são validados; erro vira 400 com a lista de problemas.
- **Resposta:** `@ZodResponse({ status, type: UserResponseDto })` **e** `ZodSerializerInterceptor` global (`APP_INTERCEPTOR`). Sem o interceptor, a resposta **não** é filtrada e campo interno (hash de senha, `deletedAt`) vaza; o TypeScript não acusa campo a mais. O `@ZodResponse` exige `@nestjs/swagger` instalado.
- O mapper (`Row → resposta`) continua existindo; o schema de resposta é a garantia final, não o substituto do mapper.
- Swagger: `cleanupOpenApiDoc(SwaggerModule.createDocument(app, config))`.

## 4. No front (Next.js)

Resumo; código completo em [references/next.md](references/next.md).

- Formulário: `useForm({ resolver: zodResolver(createUserSchema) })`. O `validations.ts` da feature **reexporta ou estende** o schema do contrato; não redeclara campos.
- Server Action: `createUserSchema.safeParse(dados)` antes de chamar a API; erros como dados (`z.flattenError`).
- Repository: valida a resposta com o schema de resposta (`userResponseSchema.parse(json)`) e o erro com o `apiErrorSchema`. Dado de fora sempre passa pela borda.
- Erro de campo vindo da API (400, 409) volta para o formulário com `setError` no campo certo.

## 5. Formato de erro

Um schema de erro no pacote, igual ao que a API devolve, para o front ler sem adivinhar. Os erros de validação seguem o formato do `ZodValidationPipe`; os de domínio (404, 409) saem do filtro de exceção no mesmo formato. Modelo em [references/nest.md](references/nest.md#erros). Com catálogo de códigos de erro no pacote, acrescente `code: z.enum(ERROR_CODES)` a esse schema.

## 6. Evoluir sem quebrar

API e front são publicados por workflows separados: por um tempo, versões diferentes convivem. Mudança que quebra (renomear, tornar obrigatório, restringir) vai em etapas: **expandir → publicar a API → migrar o front → remover o antigo**. Tabela de mudanças seguras e o passo a passo: [references/evolution.md](references/evolution.md).

## 7. Testes

- No pacote: spec do schema com tabela de casos válidos e inválidos (os limites e as mensagens).
- API: e2e do 400 (formato do erro) e de que a resposta não traz campo interno.
- Front: teste do formulário com o schema **real**, sem mock do schema.

## 8. Pronto

- Contrato alterado → os dois apps compilam (`gates` na raiz cobre os dois) e o `workspace-check` passa (o app declara a dependência do pacote).
- Mudança que quebra: plano de etapas no PR, ou as duas pontas no mesmo deploy, com o motivo.

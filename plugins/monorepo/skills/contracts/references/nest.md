# Contratos no NestJS (nestjs-zod)

Confira a versão (`node -p "require('nestjs-zod/package.json').version"`) e o README do pacote antes de usar um decorator novo; os exemplos são da linha 5.

## Registro global

```ts
// app.module.ts
import { APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { ZodSerializerInterceptor, ZodValidationPipe } from "nestjs-zod";

@Module({
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },               // valida entrada
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor }, // filtra a resposta
  ],
})
export class AppModule {}
```

Os dois juntos. Verificado: com `@ZodResponse` e **sem** o interceptor, um campo a mais no retorno (`password`) sai na resposta, e o `tsc` não reclama (o spread de objeto não passa pela checagem de propriedade extra).

## DTOs

```ts
// modules/users/dtos/create-user.dto.ts
import { createUserSchema, listUsersQuerySchema, userResponseSchema } from "@escopo/shared";
import { createZodDto } from "nestjs-zod";

export class CreateUserDto extends createZodDto(createUserSchema) {}
export class ListUsersQueryDto extends createZodDto(listUsersQuerySchema) {}
export class UserResponseDto extends createZodDto(userResponseSchema) {}
```

- Um arquivo por DTO, ou por operação, seguindo o módulo de referência do projeto.
- Params: `export class UserIdParamDto extends createZodDto(z.object({ id: z.uuid() })) {}` e `@Param() { id }: UserIdParamDto`.
- **Import de DTO como valor.** Com `import type`, o TypeScript apaga a classe, o `emitDecoratorMetadata` emite `Object` e a validação some sem erro. Se o lint tiver regra de `import type` automática, desligue-a na API (veja `monorepo:biome`).

## Controller

Um controller, um service e um docs por caso de uso, como no `stack:nestjs` (`references/architecture.md` §2). O contrato Zod muda só o DTO e a resposta:

```ts
// docs/create-user.docs.ts
export function CreateUserDocs() {
  return applyDecorators(
    ApiOperation({ summary: "Cria um usuário" }),
    ApiConflictResponse({ description: "E-mail já usado" }),
  );
}

// controllers/create-user.controller.ts
@ApiTags("users")
@Controller("users")
export class CreateUserController {
  constructor(private readonly service: CreateUserService) {}

  @Post()
  @CreateUserDocs()
  @ZodResponse({ status: 201, type: UserResponseDto })
  handle(@Body() dto: CreateUserDto) {
    return this.service.execute(dto);
  }
}
```

`list-users.controller.ts` segue igual, com `@Query() query: ListUsersQueryDto` e `@ZodResponse({ status: 200, type: [UserResponseDto] })`.

O `@ZodResponse` aplica de uma vez a serialização (`@ZodSerializerDto`), a documentação da resposta de sucesso (`@ApiResponse`) e o status (`@HttpCode`). Por serializar, ele fica no controller; o `docs/` (o mesmo do `stack:nestjs`) leva a operação e os erros, inclusive sem Swagger de resposta. Ele exige `@nestjs/swagger` instalado; sem Swagger no projeto, use `@ZodSerializerDto(UserResponseDto)`.

## Swagger

```ts
import { cleanupOpenApiDoc } from "nestjs-zod";

const config = new DocumentBuilder().setTitle("API").build();
SwaggerModule.setup("docs", app, cleanupOpenApiDoc(SwaggerModule.createDocument(app, config)));
```

Sem o `cleanupOpenApiDoc`, os schemas Zod aparecem incompletos no documento. Em produção, Swagger desligado ou protegido, conforme o projeto.

## Erros

Formato no pacote compartilhado:

```ts
// packages/shared/src/common/api-error.schema.ts
export const apiErrorSchema = z.object({
  statusCode: z.number().int(),
  message: z.string(),
  errors: z.array(z.object({ path: z.array(z.union([z.string(), z.number()])), message: z.string() })).optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
```

- Validação: o `ZodValidationPipe` responde `400 { statusCode, message: "Validation failed", errors: [issues do Zod] }`. As issues trazem `path` e `message`, compatíveis com o schema acima.
- Domínio: o filtro de exceção global (o mesmo que traduz erros do ORM, conforme `stack:nestjs`) devolve `{ statusCode, message }`. Conflito de campo (e-mail já usado) pode incluir `errors: [{ path: ["email"], message }]` para o front marcar o campo.
- Nunca stack trace nem mensagem interna no corpo; detalhe vai para o log.

## Config

O mesmo Zod valida o ambiente na inicialização (`@nestjs/config` com `validate: (env) => envSchema.parse(env)`). Esse schema é **da API**, não do pacote compartilhado: o front não deve conhecer as variáveis do servidor.

## Testes

- Controller e service: uma spec de cada, como no `stack:nestjs` (repository mockado no service). O DTO não precisa de teste próprio: o schema é testado no pacote.
- e2e (`supertest`): body inválido → 400 no formato do `apiErrorSchema`; resposta validada com `userResponseSchema.strict().parse(body)` para provar que nenhum campo interno escapou.

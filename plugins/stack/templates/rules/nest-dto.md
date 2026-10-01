---
paths:
  - "src/**/*.dto.ts"
  - "src/**/dto/**/*.ts"
  - "src/**/dtos/**/*.ts"
---

# DTOs NestJS

- Toda propriedade com decorator de validação (`@IsString()`, `@IsInt()`, `@IsEmail()`, `@IsUUID()`, `@IsEnum()`, `@ValidateNested()` + `@Type()`), e `@IsOptional()` explícito no que é opcional.
- Limites explícitos: `@MaxLength` em texto livre, `@Min`/`@Max` em número, `@ArrayMaxSize` em lista. Paginação com teto.
- Query string chega como texto: use `@Type(() => Number)` ou `@Transform` para converter.
- `@ApiProperty`/`@ApiPropertyOptional` em toda propriedade, com `example` quando ajudar.
- Derivados com `PartialType`, `PickType`, `OmitType` importados de `@nestjs/swagger` (mantém a documentação).
- DTO de entrada e DTO de resposta separados. Resposta nunca expõe senha, hash, token, `deletedAt` ou campo interno.
- Sem lógica no DTO além de validação e transformação.
- Nome do arquivo e da classe no padrão do módulo de referência (ex.: `create-user.dto.ts` → `CreateUserDto`).

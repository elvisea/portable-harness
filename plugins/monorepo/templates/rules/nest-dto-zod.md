---
paths:
  - "apps/api/src/**/*.dto.ts"
  - "apps/api/src/**/dtos/**/*.ts"
---

# DTOs NestJS a partir do contrato (nestjs-zod)

Neste projeto, DTO não usa `class-validator` (ADR de contratos compartilhados). Substitui a regra `nest-dto` do plugin `stack`.

- `export class XDto extends createZodDto(xSchema) {}`, com o schema importado do pacote de contratos. Nada de redeclarar campo aqui.
- DTO de parâmetro ou query específico da API (sem uso no front) pode ter schema local, no mesmo arquivo.
- Quem usa o DTO importa **como valor** (`import { XDto }`), nunca `import type`: o Nest precisa da classe em tempo de execução.
- Resposta com `@ZodResponse({ type: XResponseDto })`; o `ZodSerializerInterceptor` global é o que filtra campo interno.
- Nome do arquivo e da classe no padrão do módulo de referência.

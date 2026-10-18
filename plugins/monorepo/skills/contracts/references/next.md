# Contratos no Next.js

As camadas (repository → view-model → view, rota fina) são as do `stack:nextjs`. Aqui, só onde o contrato entra.

## Formulário (client component)

```tsx
"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { createUserSchema, type CreateUserInput } from "@escopo/shared";
import { useForm } from "react-hook-form";

const form = useForm<CreateUserInput>({ resolver: zodResolver(createUserSchema) });
```

- Schema com transform ou default: `useForm<z.input<typeof s>, unknown, z.output<typeof s>>`, para os campos trabalharem com o tipo de entrada e o `onSubmit` receber o de saída.
- Regra só de tela (confirmar senha, aceite de termos) **estende** o contrato no `validations.ts` da feature: `createUserSchema.extend({ confirm: z.string() }).refine(…)`. O que vai para a API continua sendo o contrato.
- Erros de campo da API (400/409 com `errors[].path`): `form.setError(path.join("."), { message })`.

## Server Action

```ts
"use server";
import { createUserSchema } from "@escopo/shared";
import { z } from "zod";

export async function createUserAction(_: State, formData: FormData): Promise<State> {
  const parsed = createUserSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { status: "invalid", errors: z.flattenError(parsed.error).fieldErrors };
  // autorização aqui dentro; depois chama o repository
}
```

- A ação é um endpoint público: valida e autoriza dentro dela, mesmo que o formulário já tenha validado.
- Erros como dados (`fieldErrors`), nunca exceção com texto interno.

## Repository (borda com a API)

```ts
import "server-only";
import { apiErrorSchema, userResponseSchema, type CreateUserInput } from "@escopo/shared";

export async function createUser(client: ApiClient, input: CreateUserInput) {
  const res = await client.post("/users", input);
  if (!res.ok) throw new ApiRequestError(apiErrorSchema.parse(await res.json()));
  return userResponseSchema.parse(await res.json());
}
```

- **Toda** resposta passa pelo schema de resposta: se a API mudar o formato, o erro aparece aqui, com o caminho do campo, e não como `undefined` numa tela.
- O schema de resposta é `z.object` (não estrito): campo novo que a API acrescenta é descartado, não quebra o front antigo (veja [evolution.md](evolution.md)).
- O tipo exposto ao view-model é o `UserResponse` do contrato; o view-model transforma para o que a tela mostra.

## O que o front não importa

- Schema de ambiente da API, tipos do ORM, nada de `apps/api`. O `workspace-check` acusa import de app (`app-as-dependency`) e import relativo para fora do workspace.
- Pacote de contratos é importável no cliente: mantenha-o sem dependência pesada para não inflar o bundle.

## Testes

- Teste do formulário usa o schema real e confere as mensagens do contrato (sem mock do schema).
- Repository: `fetch` ou client injetado; um caso com resposta fora do contrato prova que a borda rejeita.

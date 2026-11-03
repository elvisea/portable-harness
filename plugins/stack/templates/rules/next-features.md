---
paths:
  - "features/**/*.ts"
  - "features/**/*.tsx"
  - "src/features/**/*.ts"
  - "src/features/**/*.tsx"
---

# Features Next.js (MVVM)

Padrão completo: `stack:nextjs` → `references/architecture.md`. Em conflito, vale o ADR do projeto.

- Layout: `features/<feature>/{repository/, domain/, components/, routes.ts}` e, por fluxo, `<fluxo>/{validations.ts, view-model/, view/}`.
- **Repository:** único lugar que fala com a fonte de dados (API via `lib/api`, conteúdo, storage). Dependência injetável (client, `fetch`, env), resposta validada com zod, cache e revalidação decididos aqui, `import "server-only"` quando usa segredo, cookie ou rede. Server Action de mutação mora aqui, fina, e delega a função pura.
- **View-model:** `get-<fluxo>-view-model.ts` (servidor; devolve o model completo, erro esperado vira `status`, não exceção) ou `use-<fluxo>-view-model.ts` (hook `"use client"`; mutação por `useActionState`, salvo a variante de mutação pelo cliente via proxy da §11, registrada em ADR: o hook chama o client do browser e faz `router.refresh()`). Único chamador do repository.
- **View:** `view/` tem só a `<fluxo>-view.tsx`; peça de uma tela só vai para `components/<nível>/` da feature. Só renderiza o `model` recebido por prop. Sem `fetch`, sem client HTTP, sem import de valor de `repository/` (tipo pode).
- **Componentes:** recebem tudo por props. Só organismo pode chamar view-model, e só o hook `use-*` da interação que é dele, nunca `get-*`. `"use client"` na folha.
- Entre features: só `repository/`, `domain/`, `routes.ts` e `components/`; nunca `view/` nem `view-model/` de outra.
- Testes ao lado: view-model e repository com dependências injetadas (sem `vi.mock` de módulo do projeto), view e componentes com Testing Library a partir do `model`.

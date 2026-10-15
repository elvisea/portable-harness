---
paths:
  - "app/**/*.tsx"
  - "app/**/*.ts"
  - "src/app/**/*.tsx"
  - "src/app/**/*.ts"
---

# Next.js App Router

- Antes de usar uma API do Next, confira a doc da versão instalada em `node_modules/next/dist/docs/` (ou Context7). As APIs mudam entre majors.
- Server component por padrão. `"use client"` só onde há estado, efeito, handler de evento ou API do navegador, e o mais perto possível da folha.
- `params` e `searchParams` são `Promise` (Next ≥ 15): `await params` no servidor, `use(params)` no cliente.
- Página e layout finos: `page.tsx` declara a metadata, faz `await` do view-model da feature e renderiza `<XView model={model} />`. Sem busca de dados nem regra no `page.tsx` (`stack:nextjs` → `references/architecture.md`).
- Item inexistente: `notFound()`. Rota com conjunto fechado: `generateStaticParams` + `dynamicParams = false`.
- Toda página com `metadata` ou `generateMetadata` (título, descrição, canonical). Rota nova indexável entra no `app/sitemap.ts`.
- `next/image` com `sizes` quando usar `fill`; `next/font` para fontes; `next/link` para navegação interna.
- Server Action: valide a entrada com schema e confira a autorização **dentro** da ação; depois de mutar, revalide o que mudou.
- Segredo e acesso a banco só em código de servidor (`import "server-only"`); nada de env sem prefixo público em arquivo `"use client"`.
- `useSearchParams` em página estática dentro de `<Suspense>`.

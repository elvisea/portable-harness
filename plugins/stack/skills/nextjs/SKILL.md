---
name: nextjs
description: Regras e pegadinhas do Next.js App Router para escrever ou revisar código — arquitetura de feature em MVVM (repository, view-model, view, rota fina, fronteiras por ESLint), conferir a doc da versão instalada antes de usar uma API, UI 100% shadcn/ui (componente pelo CLI, sem elemento nativo cru, formulário com Field, cor só por token do tema), server vs client components, params/searchParams como Promise, cache e revalidação, next/image, metadata e SEO, Turbopack e symlinks, output standalone em Docker e healthcheck. Use ao ligar Sentry ou GlitchTip, e ao criar ou alterar páginas, layouts, formulários, features (repository, view-model, view, componentes), rotas de API, Server Actions, middleware/proxy ou next.config, ao adicionar ou compor componente do shadcn ("adiciona um Dialog", "monta o formulário", "troca a cor do status"), ao definir ou corrigir o design system, os tokens ou o tema ("o tamanho dos botões está pequeno", "acessibilidade da tela", "o contraste não passa", "deixa mobile first", "monta o globals.css do tema"), ao rodar o `shadcn init` ou ligar o modo escuro ("adiciona o dark mode"), ao migrar de versão do Next, ou quando um erro vier do Next/React. NÃO use para NestJS (use stack:nestjs), para o schema Zod compartilhado do formulário (use monorepo:contracts), para gerar estrutura de feature (use stack:scaffold) nem para diagnosticar erro no navegador (use qa:errors), percorrer as telas e tirar screenshots (use qa:smoke), auditar acessibilidade ou SEO da página no navegador (use qa:seo), classificar um pacote candidato na régua de maturidade (use qa:deps-update) ou revisar o diff de uma branch (use /flow:review).
argument-hint: "[tópico, ex.: architecture | cache | image | metadata | docker]"
---

# Next.js (App Router)

**Arquitetura de feature:** o padrão do harness está em [references/architecture.md](references/architecture.md): MVVM por feature (`repository/` → `view-model/` → `view/`), rota fina, dados no servidor, fronteiras cobradas por ESLint ([template](../../templates/eslint/next-layers.mjs)). Leia antes de criar ou alterar feature, página ou Server Action. Divergência só com ADR do projeto.

**Constantes:** limite, prazo, TTL ou tamanho vira constante nomeada com a unidade, no menor alcance que cobre os usos, nunca num `constants.ts` global: [references/constants.md](../../references/constants.md), comum à API e ao front.

**Rastreio de erros** (SDK do Sentry, servidor compatível, sem PII e no-op sem DSN): [references/error-tracking.md](references/error-tracking.md).

**UI:** em projeto com `components.json`, a interface é **100% shadcn/ui**. Componente que falta entra pelo CLI do shadcn; elemento nativo (`<select>`, `<input type="date">`, `<button>`) ou componente próprio só quando o shadcn não tem equivalente. Código gerado que viola o lint ganha override **só** em `components/ui/**`, nunca edição à mão nem regra desligada no projeto todo. Composição (`FieldGroup` + `Field`, item no grupo, `Dialog` com título), cor só por token do tema (nunca `bg-blue-500`), variante por wrapper em `components/atoms` e o fluxo do CLI (`shadcn info`, `docs`, `add --diff` antes de `--overwrite`) também. Regras e tabela de equivalências em [references/architecture.md](references/architecture.md) §5; com a skill oficial do shadcn instalada no projeto, este documento prevalece onde divergir. Divergência só com ADR do projeto.

**Design system:** o padrão visual é mensurável e está em [references/design-system.md](references/design-system.md): alvo de 44 px no toque (36–40 px com mouse, piso de 24 px), campo com ≥ 16 px em qualquer largura, texto ≥ 4,5:1, `--input` e foco ≥ 3:1 com a opacidade aplicada, foco não encoberto, movimento reduzido global, safe areas e reflow a 320 px. A ordem é `components/ui` → item do design system (`ui.designSystem.registry`) → wrapper ou molécula → componente novo. Tamanho, fonte, raio e cor só por token. O tema parte do modelo [`templates/next/globals.css`](../../templates/next/globals.css), e o projeto troca só o bloco de marca. Leia antes de mexer em tema, tokens, tamanho de controle ou formulário.

**Dependências da UI:** o anel de cada pacote que o shadcn instala ou documenta (Tailwind, Base UI, `cva`, `cn`, `tw-animate-css`, `next-themes`, ícones, fonte) está em [references/packages.md](references/packages.md), com a data da avaliação. Os que ficam fora de Adotar entram pelo ADR modelo [references/adr-shadcn-deps.md](references/adr-shadcn-deps.md), que o projeto copia com o `sdd:adr` antes do `shadcn init` ou ao adotar. O `next-themes` está em Evitar: o modo escuro segue o guia do Next, sem pacote (design-system.md § 11).

## 1. Doc da versão instalada primeiro

As APIs do Next mudam bastante entre majors. **Antes de usar ou recomendar uma API**, confira a versão e a doc dela:

```bash
node -p "require('next/package.json').version"
ls node_modules/next/dist/docs/ 2>/dev/null     # doc empacotada, quando a versão traz
```

1. Doc em `node_modules/next/dist/docs/`: busque nela (Grep) e siga o que ela diz.
2. Sem doc empacotada: Context7 (`resolve-library-id` "next.js" e `query-docs` com a versão).
3. Regras do projeto (`AGENTS.md`, `.harness/review.md`) vencem as gerais abaixo.

Não confie na memória para assinatura de API, nome de arquivo convencional ou default de cache.

## 2. Server e client components

- Tudo é **server component** por padrão. `"use client"` só onde há estado, efeito, handler de evento ou API do navegador.
- Empurre o limite do cliente para as **folhas**: página e layout no servidor, o botão interativo no cliente.
- Server component pode passar server component como `children` para um client component; client component não importa server component.
- Props de server para client precisam ser serializáveis (sem função, classe, `Date` vira string).
- Segredo e acesso a banco só no servidor; marque o módulo com `import "server-only"`.
- Nada de `process.env.X` sem prefixo público dentro de arquivo `"use client"`: vira `undefined`.

## 3. Rotas dinâmicas

- **Next ≥ 15:** `params` e `searchParams` são `Promise`. No servidor, `const { slug } = await params`; no cliente, `use(params)`. Tipos: `PageProps<'/rota/[slug]'>` quando a versão oferece.
- `generateStaticParams` + `dynamicParams = false` para conjunto fechado de páginas; slug fora da lista vira 404.
- Item inexistente: `notFound()`, não página vazia.
- `useSearchParams` em página estática exige `<Suspense>` em volta do componente.

## 4. Dados, cache e revalidação

Os defaults de cache mudaram entre 14, 15 e 16. Confira na doc instalada antes de assumir:

- se `fetch` é cacheado por padrão e como optar (`cache: "force-cache"`, `next: { revalidate }`);
- o modelo de cache da versão (`"use cache"`, `cacheLife`, `cacheTag` com `cacheComponents`, ou `unstable_cache` nas anteriores);
- `revalidatePath`/`revalidateTag` após mutação em Server Action;
- `export const dynamic`/`revalidate` por segmento.

Regras gerais: busque dados no servidor, perto de quem usa; deduplique com `cache()` do React; mutação por Server Action com validação de entrada (zod) e autorização **dentro** da ação.

## 5. Imagens, fontes e performance

- `next/image` com `width`/`height` ou `fill` + `sizes`; `priority` (ou `preload`, conforme a versão) só no elemento LCP.
- Domínios externos em `images.remotePatterns`.
- Fontes por `next/font`, com `display` adequado; nada de `<link>` para Google Fonts no layout.
- `dynamic()` para o que não aparece acima da dobra; cuidado com bibliotecas pesadas em client components.

## 6. Metadata e SEO

- `export const metadata` ou `generateMetadata` (assíncrona, recebe `params` como Promise) em cada página.
- `metadataBase` no layout raiz para URLs absolutas de canonical e Open Graph.
- `app/sitemap.ts`, `app/robots.ts` e `opengraph-image` como rotas especiais.
- JSON-LD num `<script type="application/ld+json">` renderizado no servidor.
- Detalhes em [references/gotchas.md](references/gotchas.md).

## 7. Middleware / proxy

Nas versões recentes o arquivo `middleware.ts` foi renomeado (`proxy.ts` no Next 16) e o runtime mudou: confira na doc instalada. Middleware/proxy serve para redirect, reescrita e checagem leve; **não** é a única barreira de autorização: a rota e a Server Action também validam a sessão.

## 8. Build, Turbopack e Docker

- Turbopack **não segue symlink** de `node_modules`: em worktree, instale as dependências de verdade (`wt new` já faz isso). Erro de módulo não encontrado só em worktree costuma ser isso.
- Dois `next dev` na mesma pasta não convivem (Next ≥ 16): use outro worktree.
- Next ≥ 16.3: o `next dev` cria e atualiza um bloco de instruções no `AGENTS.md` quando detecta um agente (`agentRules`, ligado por padrão). Duas saídas: commitar o bloco, que só muda quando sobe a versão do Next, ou desligar com `agentRules: false` no `next.config`, se o `AGENTS.md` do projeto é mantido à mão. Sem isso, cada worktree reescreve o arquivo e o diff aparece em todo commit.
- `output: "standalone"` para Docker. A imagem de produção parte do modelo `templates/docker/next/` do plugin: [references/docker.md](references/docker.md) (estágios, usuário não-root, healthcheck com `127.0.0.1`, imagem independente do ambiente, variante Bun). Pegadinhas em [references/gotchas.md](references/gotchas.md) § Docker.
- Variável `NEXT_PUBLIC_*` é embutida no **build**: mudar no runtime do container não tem efeito.

## 9. Gates

`gates` (plugin `flow`). O lint do Next mudou de comando entre versões (`next lint` foi removido no 16; use o ESLint direto). Script que altera arquivo não serve como gate.

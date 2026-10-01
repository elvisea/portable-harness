# Next.js: pegadinhas com detalhe

Confira cada item contra a doc da versão instalada (`node_modules/next/dist/docs/` ou Context7). Os exemplos usam a sintaxe do Next 15/16.

## params como Promise

```tsx
// app/blog/[slug]/page.tsx
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) notFound();
  return <Article post={post} />;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // ...
}
```

Client component: `const { slug } = use(params)`.

## Página estática com conjunto fechado

```tsx
export const dynamicParams = false;
export async function generateStaticParams() {
  return (await listSlugs()).map((slug) => ({ slug }));
}
```

No standalone, uma rota fora da lista loga `NoFallbackError` e responde 404: é comportamento esperado.

## Metadata

- `metadataBase: new URL(<origem do site, vinda da config/env>)` no layout raiz; sem isso canonical e `og:image` relativos ficam errados.
- `alternates: { canonical: "/rota" }` por página.
- Títulos com `title.template` no layout e `title` curto na página.
- `robots: { index: false }` só onde a regra do projeto manda.

## Hidratação

Valores que diferem entre servidor e navegador (data atual, `Math.random()`, `window`, `localStorage`, `Intl` com locale do navegador) no render causam erro de hidratação. Calcule no servidor e passe por prop, ou leia num efeito. `suppressHydrationWarning` só no `<html>` para o tema (ex.: `next-themes`).

## Scroll suave

Com `scroll-behavior: smooth` no CSS, adicione `data-scroll-behavior="smooth"` ao `<html>` para o Next desligar o scroll suave durante a navegação.

## Server Actions

- Validação de entrada com schema e autorização **dentro** da ação: ela é um endpoint público.
- Retorne erros de validação como dados; não lance exceção com mensagem interna.
- Após mutar, `revalidatePath`/`revalidateTag` (ou a API da versão).
- Limite de corpo (`serverActions.bodySizeLimit`) para upload.

## Docker (standalone)

`next.config`: `output: "standalone"`.

```dockerfile
# estágio final
FROM node:<versão pinada>-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=<porta interna do app>
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE ${PORT}
HEALTHCHECK CMD wget -qO- "http://127.0.0.1:${PORT}/" >/dev/null || exit 1
CMD ["node", "server.js"]
```

- O standalone **não** inclui `.next/static` nem `public/`: sem as duas cópias, CSS, JS e imagens dão 404.
- Dentro do container, `HOSTNAME=0.0.0.0` (para o proxy alcançar); **fora**, publique a porta só em `127.0.0.1:` atrás do proxy.
- Healthcheck com `127.0.0.1`, nunca `localhost`: em imagens Alpine/busybox, `localhost` pode resolver `::1` e o servidor só escuta IPv4.
- `NEXT_PUBLIC_*` entra no build: passe como `ARG` no estágio de build, não como `ENV` do runtime.
- Para rodar o standalone localmente fora do Docker, faça as mesmas cópias (`cp -r .next/static .next/standalone/.next/static; cp -r public .next/standalone/public`) e `PORT=<porta> HOSTNAME=127.0.0.1 node .next/standalone/server.js`.
- `sharp` para otimização de imagem: confira se a versão precisa dele instalado explicitamente.

## Worktrees e Turbopack

- `node_modules` por symlink quebra o Turbopack (resolve o caminho real fora da raiz). Instale as dependências no worktree.
- Porta do dev server por worktree: `wt env` (`ports.PORT`).

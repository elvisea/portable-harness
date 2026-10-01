---
name: seo
description: Verifica SEO e acessibilidade no build de produção — Lighthouse (SEO, acessibilidade, boas práticas) em mobile e desktop, título e descrição, h1, canonical, robots, Open Graph, JSON-LD, sitemap, robots.txt, redirects e regras de conteúdo do projeto. Use antes de PR que cria ou muda rota, metadata ou conteúdo público, ou quando pedirem para "auditar SEO", "conferir acessibilidade", "ver se a página indexa". NÃO use para performance (use qa:perf) nem para smoke visual (use qa:smoke).
argument-hint: "[rotas; padrão: as tocadas pelo diff + /] [--base <url>]"
---

# Auditoria de SEO e acessibilidade

**Não altera código.** Ferramentas: MCP `chrome-devtools` (`mcp__chrome-devtools__*`), `curl` e `jq`.

## Regras do projeto

As regras de SEO e de conteúdo são **do projeto**, não desta skill. Leia antes de auditar:

1. `AGENTS.md` (seção de SEO, conteúdo, termos proibidos);
2. `.harness/review.md` e `.harness/qa.md`, se existirem;
3. `docs/SEO.md` ou equivalente, se existir.

Delas saem: nós de JSON-LD esperados por tipo de rota, redirects obrigatórios, rotas com `noindex`, termos que não podem aparecer no HTML publicado, limites de título e descrição. Sem regra do projeto, use os padrões de [references/checks.md](references/checks.md) e diga que são padrões.

## Alvo

Build de produção numa porta livre ([../smoke/references/target.md](../smoke/references/target.md) § 2), ou `--base` apontando para staging. O dev server gera HTML diferente (sem prerender completo). Encerre o servidor no fim.

**Rotas:** argumentos; senão, as tocadas por `git diff --name-only origin/<integration>...HEAD` (páginas, layouts, `metadata`, conteúdo) mais `/`.

## Passos

1. **HTML de cada rota** com `curl -s`. Confira, com os comandos de [references/checks.md](references/checks.md):
   - `<title>` e `meta description` dentro dos limites;
   - exatamente um `<h1>`;
   - `link rel="canonical"` absoluto e apontando para a própria rota;
   - `meta name="robots"` coerente com a regra (`noindex` só onde o projeto manda);
   - `og:title`, `og:description`, `og:image` (a imagem responde 200) e `twitter:card`;
   - `<html lang>` correto.
2. **JSON-LD:** extraia os `<script type="application/ld+json">`, valide que é JSON e compare os `@type` com o esperado pelas regras do projeto. Referências por `@id` devem resolver dentro do grafo.
3. **Sitemap e robots:** `/sitemap.xml` com todas as rotas indexáveis e sem as `noindex`; `/robots.txt` apontando para o sitemap e sem `Disallow: /` em produção.
4. **Redirects:** para cada redirect documentado, `curl -s -o /dev/null -w '%{http_code} %{redirect_url}'`. Permanente deve ser 308 (ou 301).
5. **Termos proibidos:** se o projeto tiver lista, procure no HTML gerado (`.next/server/app/**/*.html` ou o HTML servido). Leia o contexto antes de reportar: substrings dão falso positivo.
6. **Lighthouse:** `lighthouse_audit` em mobile e desktop por rota. Meta padrão: 100 em SEO e acessibilidade, salvo regra do projeto. Para cada auditoria com score < 1, leia o detalhe no `report.json` e localize o elemento.
7. **Acessibilidade além do Lighthouse**, por amostragem com `take_snapshot`: ordem de headings, botões e links com nome acessível, imagens com `alt`, foco visível navegando com `press_key` Tab, contraste no tema escuro quando houver.

## Relatório

Tabela por rota: título (tamanho) | descrição (tamanho) | h1 | canonical | robots | OG | JSON-LD | Lighthouse SEO/A11y (mobile, desktop).

Depois: sitemap, robots.txt, redirects e termos proibidos. Cada falha com a evidência, o arquivo provável (`app/**/page.tsx`, `generateMetadata`, `app/sitemap.ts`, componente de JSON-LD) e a correção sugerida. Diga quais regras vieram do projeto e quais são padrão.

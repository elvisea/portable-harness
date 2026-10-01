---
name: smoke
description: Smoke test visual de app web com chrome-devtools-mcp — percorre as rotas principais em mobile (400 px) e desktop (1280 px), nos temas claro e escuro quando houver, tira screenshots e aponta erro de console, falha de rede, rolagem horizontal, h1 ausente ou duplicado e tela quebrada. Use quando pedirem para "rodar um smoke test", "ver se o app está de pé", "conferir as telas", "tirar screenshots das rotas" ou antes de um PR com mudança visual. NÃO use para medir performance (use qa:perf), investigar um erro específico (use qa:errors) nem auditar SEO (use qa:seo).
argument-hint: "[rotas separadas por espaço; padrão: descobertas] [--base <url>] [--prod]"
---

# Smoke test visual

Percorre as rotas e sinaliza o que quebrou. **Não altera código.**

As ferramentas são as do MCP `chrome-devtools` (`mcp__chrome-devtools__*`). Se o MCP não estiver disponível, diga isso ao usuário e pare: não substitua por outra ferramenta sem combinar.

## Alvo e rotas

Siga [references/target.md](references/target.md):

- **URL:** `--base`, depois `app.url` do `.harness/config.json`, depois a porta do worktree (`wt env`), senão pergunte.
- **`--prod`:** sobe o build de produção numa porta livre e encerra no fim. Use antes de PR com mudança visual relevante ou de release.
- **Rotas:** argumentos, depois `.harness/qa.md` ou `AGENTS.md`, depois descoberta em `app/**/page.*`. Sempre uma rota inexistente para conferir a 404.
- **Autenticadas:** só com sessão confirmada pelo usuário no Chrome do MCP.

## Passos

1. **Aba nova:** `new_page`. Não reaproveite abas do usuário.
2. **Tema:** descubra se o app tem modo escuro (procure `dark:` no CSS/Tailwind, `next-themes`, `prefers-color-scheme`). Defina a matriz `viewport × tema`.
3. Para cada combinação:
   - `emulate` com `viewport` (`400x860x2,mobile,touch` ou `1280x900x1`) e `colorScheme` (`light` ou `dark`);
   - para cada rota:
     1. `navigate_page`; com conteúdo dinâmico, `wait_for` o texto principal;
     2. confira se não houve redirecionamento inesperado (rota pública caindo no login, por exemplo);
     3. `list_console_messages` com `error` e `warn`;
     4. `list_network_requests` e anote respostas 4xx/5xx e requisições com falha;
     5. `evaluate_script`:

        ```js
        () => ({
          scroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          h1: document.querySelectorAll("h1").length,
          brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src),
        })
        ```

     6. `take_screenshot` (página inteira) no diretório de rascunho da sessão, nunca no repositório.
4. **Olhe os screenshots** das rotas tocadas pelo diff da branch (`git diff --name-only origin/<integration>...HEAD`). As demais, por amostragem. Procure texto cortado, sobreposição, contraste ruim no tema escuro, elemento fora da tela no mobile.
5. Feche a aba (`close_page`) e, com `--prod`, encerre o servidor que você subiu.

## Relatório

Tabela: rota | mobile claro | mobile escuro | desktop claro | desktop escuro | observação. Colunas de tema escuro somem quando o app não tem modo escuro (diga isso).

- **OK:** sem erro de console nem falha de rede, sem rolagem horizontal, exatamente um `h1`.
- **AVISO:** aviso de console, detalhe visual, imagem lenta.
- **FALHA:** erro de console, 4xx/5xx de recurso do app, rolagem horizontal, `h1` ausente ou duplicado, imagem quebrada, tela quebrada ou redirecionamento inesperado.

Depois da tabela:

- caminho dos screenshots;
- cada FALHA com a evidência (mensagem do console, URL e status, screenshot), causa provável e o arquivo onde olhar;
- o que não foi testado e por quê (rotas autenticadas sem sessão, tema inexistente).

## Notas

- Ignore ruído de extensão do Chrome e de HMR do dev server.
- `NoFallbackError` no log do standalone em 404 de rota com `dynamicParams = false` é comportamento do Next, não falha.
- Regras de UI do projeto (mobile-first, componentes obrigatórios, textos) estão em `AGENTS.md` e `.harness/review.md`. Leia antes de julgar o visual.
- Para investigar a fundo um erro achado aqui, passe para `qa:errors`.

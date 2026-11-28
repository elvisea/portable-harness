---
name: smoke
description: Smoke test visual de app web com chrome-devtools-mcp — percorre as rotas principais em mobile (400 px), estreito (320 px) e desktop (1280 px), nos temas claro e escuro quando houver, tira screenshots e aponta erro de console, falha de rede, rolagem horizontal, alvo de toque abaixo de 24 px, campo com fonte abaixo de 16 px, h1 ausente ou duplicado e tela quebrada. Use quando pedirem para "rodar um smoke test", "ver se o app está de pé", "conferir as telas", "tirar screenshots das rotas" ou antes de um PR com mudança visual. NÃO use para medir performance (use qa:perf), investigar um erro específico (use qa:errors), auditar SEO (use qa:seo) nem dar o veredito do contrato de uma feature (use sdd:evaluate).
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
2. **Tema:** descubra se o app tem modo escuro (procure `dark:` no CSS/Tailwind, o script de tema no layout raiz (`themeScript`, `classList.toggle("dark"`), `next-themes`, `prefers-color-scheme`). Defina a matriz `viewport × tema`.
3. Para cada combinação:
   - `emulate` com `viewport` (`400x860x2,mobile,touch`, `320x640x2,mobile,touch` ou `1280x900x1`) e `colorScheme` (`light` ou `dark`). O estreito (320 px) roda só no tema claro: ele mede reflow, alvo e fonte, que não mudam com o tema;
   - para cada rota:
     1. `navigate_page`; com conteúdo dinâmico, `wait_for` o texto principal;
     2. confira se não houve redirecionamento inesperado (rota pública caindo no login, por exemplo);
     3. `list_console_messages` com `error` e `warn`;
     4. `list_network_requests` e anote respostas 4xx/5xx e requisições com falha;
     5. `evaluate_script`:

        ```js
        () => {
          const shown = (el) => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden";
          const id = (el) => el.id ? `#${el.id}` : el.tagName.toLowerCase() + [...el.classList].slice(0, 2).map((c) => `.${c}`).join("");
          const text = (n) => n?.nodeType === Node.TEXT_NODE && n.textContent.trim() !== "";
          return {
            scroll: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            h1: document.querySelectorAll("h1").length,
            brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.src),
            smallTargets: [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [tabindex]:not([tabindex="-1"])')]
              .filter((el) => { if (!shown(el)) return false; const r = el.getBoundingClientRect(); const inline = getComputedStyle(el).display === "inline" && (text(el.previousSibling) || text(el.nextSibling)); return r.width >= 2 && !inline && (r.width < 24 || r.height < 24); })
              .slice(0, 10).map((el) => { const r = el.getBoundingClientRect(); return `${id(el)} ${Math.round(r.width)}x${Math.round(r.height)}`; }),
            smallInputs: [...document.querySelectorAll('input:not([type=hidden], [type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=submit], [type=button]), select, textarea')]
              .filter((el) => shown(el) && parseFloat(getComputedStyle(el).fontSize) < 16).map((el) => `${id(el)} ${getComputedStyle(el).fontSize}`),
          };
        }
        ```

        `smallTargets` e `smallInputs` só contam no mobile e no estreito: no desktop, ignore os dois. A medida é a caixa do elemento: um `::after` pode aumentar a área de toque sem aparecer nela.

     6. `take_screenshot` (página inteira) no diretório de rascunho da sessão, nunca no repositório.
4. **Olhe os screenshots** das rotas tocadas pelo diff da branch (`git diff --name-only origin/<integration>...HEAD`). As demais, por amostragem. Procure texto cortado, sobreposição, contraste ruim no tema escuro, elemento fora da tela no mobile.
5. Feche a aba (`close_page`) e, com `--prod`, encerre o servidor que você subiu.

## Relatório

Tabela: rota | mobile claro | mobile escuro | estreito | desktop claro | desktop escuro | observação. Colunas de tema escuro somem quando o app não tem modo escuro (diga isso).

- **OK:** sem erro de console nem falha de rede, sem rolagem horizontal, exatamente um `h1`.
- **AVISO:** aviso de console, detalhe visual, imagem lenta, alvo de toque abaixo de 24 px (`smallTargets`; pode ter área maior por pseudo-elemento).
- **FALHA:** erro de console, 4xx/5xx de recurso do app, rolagem horizontal (inclusive a 320 px), campo com fonte abaixo de 16 px (`smallInputs`), `h1` ausente ou duplicado, imagem quebrada, tela quebrada ou redirecionamento inesperado.

Isto é uma triagem. A medida completa (área de toque real, ação primária com 44 px, foco no Tab, axe, Lighthouse) é do agente `evaluator` do plugin sdd, nos itens `UI-A11Y-` do contrato da feature (`/sdd:evaluate`). Não a repita aqui: se o projeto usa o sdd e a feature tem contrato, indique o `/sdd:evaluate`.

Depois da tabela:

- caminho dos screenshots;
- cada FALHA com a evidência (mensagem do console, URL e status, screenshot), causa provável e o arquivo onde olhar;
- o que não foi testado e por quê (rotas autenticadas sem sessão, tema inexistente).

## Notas

- Ignore ruído de extensão do Chrome e de HMR do dev server.
- `NoFallbackError` no log do standalone em 404 de rota com `dynamicParams = false` é comportamento do Next, não falha.
- Regras de UI do projeto (mobile-first, componentes obrigatórios, textos) estão em `AGENTS.md` e `.harness/review.md`. Leia antes de julgar o visual.
- Para investigar a fundo um erro achado aqui, passe para `qa:errors`.

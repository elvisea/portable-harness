# qa

Verificação de aplicação web e higiene de release. As skills de browser usam o MCP `chrome-devtools` (`mcp__chrome-devtools__*`), testam mobile (400 px) e desktop (1280 px), e o `smoke` também a largura de 320 px, temas claro e escuro quando o app tiver, e reportam com evidência (screenshot, mensagem, requisição, número medido).

| Skill               | Quando usar                                                                 |
| ------------------- | --------------------------------------------------------------------------- |
| `qa:smoke`          | percorrer as rotas e achar tela quebrada, erro de console, rolagem horizontal |
| `qa:perf`           | medir Core Web Vitals e achar gargalos (build de produção)                  |
| `qa:errors`         | diagnosticar erro de console ou de rede de uma página                       |
| `qa:seo`            | SEO e acessibilidade antes de PR que mexe em rota, metadata ou conteúdo     |
| `qa:release-check`  | conferir a integração num worktree limpo antes da release                   |
| `qa:security`       | segurança da aplicação: deps, segredos, headers, auth, entrada              |
| `qa:deps-update`    | triagem de PRs do Dependabot/Renovate ou atualização manual                 |

## Configuração do projeto

Nada é fixo de um projeto. As skills leem:

- `.harness/config.json` → `app.url` (URL local do app) e `branches.*`. Sem `app.url`, usam a porta do worktree (`wt env`) ou perguntam.
- `.harness/qa.md` (opcional) → rotas principais, rotas autenticadas, variáveis para subir o build de produção, casos de erro conhecidos.
- `AGENTS.md` e `.harness/review.md` → regras de UI, SEO e conteúdo (termos proibidos, JSON-LD esperado, redirects).
- `.harness/deps-policy.md` (opcional) → sobrescreve a política genérica de dependências.

Dependem do plugin `flow` (`forge`, `pm`, `gates`, `wt`).

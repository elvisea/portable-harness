# Checklist: novo app ou pacote

Copie a forma de um workspace existente do mesmo tipo (um app Nest para outro serviço Node; o pacote de contratos para outro pacote compilado). Se não houver, use os modelos de [layout.md](layout.md).

## Pacote (`packages/<nome>`)

1. `package.json`: `name` no escopo do projeto, `private: true`, `exports` com `types` primeiro, scripts `build`, `dev` e `typecheck` (e `test` se tiver).
2. `tsconfig.json` estendendo `../../tsconfig.base.json`.
3. Dependências externas: as que já estão no catálogo entram como `catalog:`.
4. Nos consumidores: `"@escopo/<nome>": "workspace:*"` e `pm install` na raiz.
5. `turbo.json` não muda se o pacote usa os nomes de tarefa padrão.
6. `biome.json`: override só se o pacote tiver regra própria (ex.: proibir import de Node num pacote que roda no navegador).
7. CI: o pacote entra nos `paths` de cada workflow de app que o consome.
8. `.harness/scopes.md`: escopo de commit novo, se o pacote for uma área de trabalho própria.
9. `AGENTS.md` da raiz: uma linha na seção de estrutura dizendo para que serve e quem pode depender dele. Regra que só vale dentro do pacote vai num `AGENTS.md` dele, com o `CLAUDE.md` irmão (`@AGENTS.md`) e a linha em "Instruções por pasta" na raiz.

## App (`apps/<nome>`)

1. Itens 1 a 4 acima, com `private: true` obrigatório e scripts `dev`, `build`, `start`, `typecheck`, `test`.
2. Porta: lida de `PORT` (com padrão), nunca fixa no script. O `wt` (plugin `flow`) dá uma porta por worktree.
3. `turbo.json`: variáveis de ambiente do build e dos testes declaradas (`env`).
4. `Dockerfile` em `apps/<nome>/`, com build a partir da raiz; serviço no compose de deploy; healthcheck. Veja `monorepo:deploy`.
5. Workflow `.github/workflows/<nome>.yml` com `paths` do app, dos pacotes que ele usa, do lockfile e do próprio workflow.
6. `.harness/config.json`: se o app virar referência de scaffold, `stack.reference` com o caminho completo (`apps/<nome>/src/modules/<exemplar>`).
7. `.harness/scopes.md`, `.env.example` do app e `apps/<nome>/AGENTS.md` (stack, comandos, porta, variáveis), com o `apps/<nome>/CLAUDE.md` contendo `@AGENTS.md` e a linha do app em "Instruções por pasta" no `AGENTS.md` da raiz.
8. Regras por caminho em `.claude/rules/` com `paths:` apontando para `apps/<nome>/…`.

## Conferir

```bash
pm install
node "${CLAUDE_PLUGIN_ROOT}/scripts/workspace-check.mjs" --graph
gates
```

O grafo mostra o workspace novo no lugar certo (app como folha, pacote sem depender de app) e o `gates` cobre o novo workspace pelos scripts da raiz.

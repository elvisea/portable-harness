---
paths:
  - "package.json"
  - "apps/*/package.json"
  - "packages/*/package.json"
  - "pnpm-workspace.yaml"
  - "turbo.json"
---

# Manifestos do monorepo

- Pacote interno: `"@escopo/pkg": "workspace:*"`. Nunca versão do registry.
- Dependência externa usada por mais de um workspace: no catálogo do `pnpm-workspace.yaml` e `"catalog:"` em cada um.
- App não é dependência de ninguém; pacote não depende de app.
- Ferramentas do repo (turbo, biome, hooks) só na raiz.
- Script que altera arquivo (`--write`, `--fix`) não serve de gate: `format:check` e `lint:check` só verificam.
- Variável de ambiente que muda o build ou o teste: declarada no `env` da tarefa no `turbo.json`.
- Depois de mudar qualquer um destes arquivos: `pm install` na raiz e o `workspace-check` do plugin `monorepo`.
- Não afrouxe a política de instalação do pnpm (`allowBuilds`, idade mínima de versão) sem o OK do usuário.

# Checklist de review do projeto

Usado por `/flow:review` e pelo agente `code-reviewer`, junto com o `AGENTS.md` e o checklist genérico do harness. Este repo é o próprio harness: o marketplace aponta para `main`, então **todo merge chega a todos os projetos consumidores** na próxima atualização de plugin.

## Áreas por risco (da maior para a menor)

1. `plugins/flow/scripts/lib/guard.mjs`, `plugins/flow/scripts/hooks.mjs` e `plugins/*/hooks/hooks.json`: rodam em toda chamada de ferramenta dos projetos. Um bug aqui bloqueia ou libera ações em todos eles.
2. `cli/harness.mjs` (`init`, `sync`) e `templates/`: escrevem nos repos consumidores (AGENTS.md, settings, workflows). Teste com AGENTS.md já existente, CLAUDE.md symlink e re-execução idempotente.
3. Formato do `.harness/config.json` (`templates/harness/config.schema.json`, `plugins/flow/scripts/lib/config.mjs`) e nomes de commands: mudança é **major**.
4. CLIs `forge`, `pm`, `gates`, `wt` (`plugins/flow/scripts/`).
5. Skills, commands e agents (texto que dirige o modelo).
6. `docs/`.

## Regras do projeto

- **Crítico:** dependência npm ou `import` que não seja `node:*` ou caminho relativo.
- **Crítico:** nome de projeto ou org (aerobi, converso, elvisea.dev), porta, domínio ou IP em `plugins/` ou `templates/`. O específico vai no `.harness/config.json` do projeto ou num overlay.
- **Crítico:** command ou skill chamando `gh`, `npm`, `pnpm`, `yarn` ou `bun` direto em vez de `forge`, `pm`, `gates` ou `wt`, exceto para documentar uma equivalência.
- **Crítico:** command renomeado ou formato de config alterado sem bump major e sem nota de migração no `CHANGELOG.md`.
- **Aviso:** script em `plugins/flow/scripts/` ou `cli/` alterado sem teste novo ou ajustado em `tests/`.
- **Aviso:** mudança visível num plugin sem bump da `version` no `plugin.json` e no `marketplace.json` e sem entrada no `CHANGELOG.md`.
- **Aviso:** skill sem gatilhos concretos e anti-gatilho apontando a skill vizinha (`docs/writing-skills.md`); `SKILL.md` acima de ~200 linhas sem mover detalhe para `references/`.
- **Aviso:** texto em pt-BR sem acentuação, ou identificador e nome de arquivo fora do inglês (`docs/naming.md`).
- **Sugestão:** arquivo `.mjs` chegando ao orçamento de 500 linhas do `tests/repo.test.mjs`: separe em `lib/` antes de estourar.

## Gotchas

| Tema | Observação |
| ---- | ---------- |
| CLAUDE.md symlink | Neste repo `CLAUDE.md → AGENTS.md`. Escrever no CLAUDE.md sobrescreve o AGENTS.md. |
| Marketplace local | Não declare o marketplace `agent-harness` como `directory` aqui: o nome é global por usuário e trocaria a fonte de todos os projetos. Teste plugin local com `claude --plugin-dir`. |
| Espelho | `atzaero/agent-harness` recebe push duplo e não roda CI; o CI só roda em `elvisea/agent-harness`. |
| Hooks | `guard` roda em `PreToolUse` com timeout de 10 s: nada de rede nem trabalho pesado ali. |

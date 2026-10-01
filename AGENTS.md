# agent-harness: instruções para agentes

Este repo é o **harness** que outros projetos consomem: o marketplace de plugins do Claude Code e os CLIs `forge`, `pm`, `gates`, `wt` e `harness`. Mudança aqui afeta todos os projetos. Seja conservador e teste.

## Estrutura

- `.claude-plugin/marketplace.json`: lista de plugins e versões.
- `plugins/<p>/`: `.claude-plugin/plugin.json`, `commands/`, `skills/<s>/SKILL.md`, `agents/`, `hooks/hooks.json`.
- `plugins/flow/scripts/`: CLIs em Node ≥ 22, ESM, **sem dependências**. As bibliotecas ficam em `lib/`.
- `cli/harness.mjs`: init, sync, doctor, ci e install-bin. Os templates ficam em `templates/`.
- `docs/`: documentação para humanos e agentes. `tests/`: `node:test`.

## Regras

- **Sem dependências npm.** Os scripts rodam em qualquer projeto, com qualquer gerenciador. Use só a biblioteca padrão do Node 22.
- **Nada específico de projeto ou org** nos plugins do núcleo: nada de nomes (aerobi, converso, elvisea.dev), portas, domínios ou IPs. O específico vai em `.harness/config.json` do projeto ou num overlay.
- **Agnóstico:** commands e skills chamam `forge`, `pm`, `gates` e `wt`, nunca `gh`, `tea`, `npm` ou `bun` direto. A única exceção é documentar uma equivalência.
- **Conteúdo em pt-BR** com acentuação correta. Nomes de arquivos, commands e identificadores em inglês ([docs/naming.md](docs/naming.md)).
- **Descrição de skill** com gatilhos e anti-gatilhos ([docs/writing-skills.md](docs/writing-skills.md)).
- **Mudou script:** acrescente ou ajuste o teste em `tests/`. Mudou plugin: `npm run validate`.
- **Versão:** mudança visível suba a `version` do plugin e a entrada no `marketplace.json`, e registre no `CHANGELOG.md`. Renomear command ou mudar o formato da config = major.

## Antes de declarar pronto

```bash
npm test && npm run validate
```

Para testar um plugin local num projeto sem publicar: `claude --plugin-dir ~/projects/agent-harness/plugins/flow` (repita a flag para cada plugin).

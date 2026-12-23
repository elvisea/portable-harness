# agent-harness: instruções para agentes

Este repo é o **harness** que outros projetos consomem: o marketplace de plugins do Claude Code e os CLIs `forge`, `pm`, `gates`, `wt` e `harness`. Mudança aqui afeta todos os projetos. Seja conservador e teste.

## Estrutura

- `.claude-plugin/marketplace.json`: lista de plugins e versões.
- `plugins/<p>/`: `.claude-plugin/plugin.json`, `commands/`, `skills/<s>/SKILL.md`, `agents/`, `hooks/hooks.json`.
- `plugins/flow/scripts/`: CLIs em Node ≥ 22, ESM, **sem dependências**. As bibliotecas ficam em `lib/`.
- `cli/harness.mjs`: init, sync, doctor, ci e install-bin. Os templates ficam em `templates/`. O que é de cada agente no modo sync fica em `cli/lib/adapters/` ([docs/adapters.md](docs/adapters.md)).
- `docs/`: documentação para humanos e agentes; decisões em `docs/adr/`. `tests/`: `node:test`; `tests/repo.test.mjs` verifica as regras abaixo.
- `.harness/`: este repo usa o próprio harness. O checklist de review está em `.harness/review.md`. Prompts alterados (skills, commands, agents) passam pelo agente `skill-reviewer` (`.claude/agents/`).

## Regras

- **Sem dependências npm.** Os scripts rodam em qualquer projeto, com qualquer gerenciador. Use só a biblioteca padrão do Node 22.
- **Nada específico de projeto ou org** nos plugins do núcleo: nada de nomes (aerobi, converso, elvisea.dev), portas, domínios ou IPs. O específico vai em `.harness/config.json` do projeto ou num overlay.
- **Agnóstico:** commands e skills chamam `forge`, `pm`, `gates` e `wt`, nunca `gh`, `npm` ou `bun` direto. A única exceção é documentar uma equivalência.
- **Conteúdo em pt-BR** com acentuação correta. Nomes de arquivos, commands e identificadores em inglês ([docs/naming.md](docs/naming.md)).
- **Descrição de skill** com gatilhos e anti-gatilhos ([docs/writing-skills.md](docs/writing-skills.md)).
- **Mudou script:** acrescente ou ajuste o teste em `tests/`. Mudou plugin: `npm run validate`.
- **Versão:** mudança visível suba a `version` do plugin e a entrada no `marketplace.json`, e registre no `CHANGELOG.md`. Regra canônica nova ganha a linha "**Adoção em projeto existente:**" com os passos e, se a checagem for barata, uma entrada em `cli/lib/conventions.mjs`. Renomear command ou mudar o formato da config = major.

## Antes de declarar pronto

```bash
gates   # = npm test && npm run validate
```

Antes do PR, rode `/flow:review` e, se o diff tocar prompts, o agente `skill-reviewer`. Mudança major ou de arquitetura ganha um ADR (`sdd:adr`).

Para testar um plugin local num projeto sem publicar: `claude --plugin-dir ~/projects/agent-harness/plugins/flow` (repita a flag para cada plugin).

<!-- BEGIN:agent-harness — gerado por `harness sync`; edite em github.com/elvisea/agent-harness (templates/AGENTS.block.md), não aqui -->

## Harness de agentes (agent-harness)

Este repositório usa o [agent-harness](https://github.com/elvisea/agent-harness). Os plugins do Claude Code (`flow, sdd`) vêm do marketplace `agent-harness (github.com/elvisea/agent-harness)`, declarado em `.claude/settings.json`. Do marketplace `claude-plugins-official`: `security-guidance`. A configuração do projeto fica em `.harness/config.json`.

### Fluxo

`/flow:start` (issue + branch ou worktree) → implementação → `/flow:commit` → `/flow:gates` → `/flow:review` → `/flow:pr` → `pr-watch` (CI) → `/flow:merge`. O fluxo inteiro: `/flow:ship`. Features com critérios de aceite passam antes por `/sdd:spec`. Lote de sub-issues de um épico: `/flow:epic`.

### Regras que valem para qualquer agente (Claude, Cursor, Codex)

- **Pronto = `gates` verde** (security, format, lint, typecheck, test, build — os que o projeto tiver). Rode antes de declarar uma tarefa concluída. Não crie gate substituto, não desligue regra de lint e não pule teste para ficar verde.
- **Toda mudança parte de uma issue** e de uma branch `{type}/{issue}` a partir de `origin/main`. Nada de commit ou push direto em `main`.
- **Commits** em Conventional Commits (`tipo(escopo): descrição`), com escopos em `.harness/scopes.md`.
- **Forge:** GitHub (gh). Use `forge` (issue, pr, ci), nunca `gh`/curl direto: ele aplica o assignee, o board e a normalização de status.
- **Pacotes:** **npm** (detectado por padrão (sem lockfile)). Use `pm install`, `pm run <script>`, `pm exec <bin>`. Nunca gere lockfile de outro gerenciador.
- **Paralelo:** um agente por pasta. Trabalho simultâneo vai num worktree irmão (`wt new <issue>` → `../portable-harness-<issue>`), com porta própria. Porta nova na config: `wt sync` (não edite o env). Para parar o dev: `wt stop` ou o PID que você subiu, nunca `pkill`/`killall` por nome.
- **Segredos:** não leia nem imprima `.env*`. Use `.env.example`. Nada de segredo em código, log, commit ou PR.
- **Retomada e diário:** na branch da issue, rode `forge resume` ao começar. A cada passo relevante, acrescente 2–3 linhas em `.harness/journal/<nº da issue>.md` (fora do git): decisão, próximo passo, o que não deu certo.
- **Review:** checklist do projeto em `.harness/review.md`, além deste arquivo.
- **Problema do harness:** contorne, registre e siga; não edite o plugin instalado. Sem contorno que respeite os gates, pare e pergunte (skill `flow:harness-feedback`; ciclo em `docs/feedback.md` do harness).
- **Onde registrar conhecimento:** o `AGENTS.md` da raiz entra inteiro em toda sessão e guarda só o que vale para o projeto todo. Regra ou gotcha de uma pasta vai no `AGENTS.md` dela, com um `CLAUDE.md` ao lado contendo `@AGENTS.md` e uma linha em "Instruções por pasta" na raiz. Decisão que muda um padrão vira ADR. Regra de um tipo de arquivo espalhado por várias pastas vai em `.claude/rules/` com `paths:`. Pendência vira issue.

> Sem os plugins (outros agentes ou terminal): os comandos `forge`, `pm`, `gates`, `wt` e `harness` são instalados com `harness install-bin`. A documentação completa está no repositório do harness (`docs/`).

<!-- END:agent-harness -->

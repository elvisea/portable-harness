<!-- BEGIN:agent-harness — gerado por `harness sync`; edite em github.com/{{harnessRepo}} (templates/AGENTS.block.md), não aqui -->

## Harness de agentes (agent-harness)

Este repositório usa o [agent-harness](https://github.com/{{harnessRepo}}). Os plugins do Claude Code (`{{plugins}}`) vêm do marketplace `{{marketplace}}`, declarado em `.claude/settings.json`.{{otherPlugins}} A configuração do projeto fica em `.harness/config.json`.

### Fluxo

`/flow:start` (issue + branch ou worktree) → implementação → `/flow:commit` → `/flow:gates` → `/flow:review` → `/flow:pr` → `pr-watch` (CI) → `/flow:merge`. O fluxo inteiro: `/flow:ship`. Features com critérios de aceite passam antes por `/sdd:spec`. Lote de sub-issues de um épico: `/flow:epic`.

### Regras que valem para qualquer agente (Claude, Cursor, Codex)

- **Pronto = `gates` verde** ({{gatesList}}). Rode antes de declarar uma tarefa concluída. Não crie gate substituto, não desligue regra de lint e não pule teste para ficar verde.
- **Toda mudança parte de uma issue** e de uma branch {{branchPattern}} a partir de `origin/{{integration}}`. Nada de commit ou push direto em {{protected}}.{{releaseLine}}
- **Commits** em Conventional Commits (`tipo(escopo): descrição`), com escopos em `.harness/scopes.md`.
- **Forge:** {{forge}}. Use `forge` (issue, pr, ci), nunca `gh`/curl direto: ele aplica o assignee, o board e a normalização de status.
- **Pacotes:** {{pmRule}}
- **Paralelo:** um agente por pasta. Trabalho simultâneo vai num worktree irmão (`wt new <issue>` → `../{{repoDir}}-<issue>`), com porta própria{{dbNote}}. Porta nova na config: `wt sync` (não edite o env). Para parar o dev: `wt stop` ou o PID que você subiu, nunca `pkill`/`killall` por nome.
- **Segredos:** não leia nem imprima `.env*`. Use `.env.example`. Nada de segredo em código, log, commit ou PR.
- **Retomada e diário:** na branch da issue, rode `forge resume` ao começar. A cada passo relevante, acrescente 2–3 linhas em `.harness/journal/<nº da issue>.md` (fora do git): decisão, próximo passo, o que não deu certo.
- **Review:** checklist do projeto em `.harness/review.md`, além deste arquivo.
- **Problema do harness:** contorne, registre e siga; não edite o plugin instalado. Sem contorno que respeite os gates, pare e pergunte (skill `flow:harness-feedback`; ciclo em `docs/feedback.md` do harness).
- **Onde registrar conhecimento:** o `AGENTS.md` da raiz entra inteiro em toda sessão e guarda só o que vale para o projeto todo. Regra ou gotcha de uma pasta vai no `AGENTS.md` dela, com um `CLAUDE.md` ao lado contendo `@AGENTS.md` e uma linha em "Instruções por pasta" na raiz. Decisão que muda um padrão vira ADR. Regra de um tipo de arquivo espalhado por várias pastas vai em `.claude/rules/` com `paths:`. Pendência vira issue.

> Sem os plugins (outros agentes ou terminal): os comandos `forge`, `pm`, `gates`, `wt` e `harness` são instalados com `harness install-bin`. A documentação completa está no repositório do harness (`docs/`).

<!-- END:agent-harness -->

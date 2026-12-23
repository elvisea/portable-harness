# 0005. O guard aprova sozinho o que fica dentro do workspace

- **Status:** aceita (alterada em parte pelo [ADR 0008](0008-ok-de-merge-duravel-e-raizes-validadas.md): `autonomy.roots` só aceita repo com harness, e o conteúdo de `.claude/skills/` e `.claude/rules/` deixa de ser arquivo de controle)
- **Data:** 2026-10-28
- **Relacionada a:** issue #96, [docs/hooks.md](../hooks.md#autonomia-no-workspace)

## Contexto

Em épicos e worktrees paralelos, os agentes paravam o tempo todo para pedir confirmação. O hook `guard` só sabia negar ou perguntar. Tudo o que ele não decidia caía no prompt nativo do Claude Code:
- `rm`, `cd`, `cat` e `mkdir` fora da allowlist do projeto;
- Read e Edit no worktree irmão, que fica fora do cwd;
- `rm -r` no worktree irmão, porque o guard media "fora do projeto" só pelo repo da sessão.

A allowlist em `.claude/settings.json` não resolve: ela casa prefixo de comando, não caminho, e cresceria sem fim por projeto.

## Opções consideradas

1. **O guard devolve `allow` quando tudo fica dentro do workspace** (checkout principal + `git worktree list` + temporários, incluindo o scratchpad do Claude Code, + `autonomy.roots`). Scripts do próprio harness rodam por `node` mesmo fora dele (#105). É preciso por caminho, funciona com rede e Docker e mantém os denies de antes. O custo é um parser de shell mais exigente: o que ele não acompanha volta ao prompt.
2. **`defaultMode: bypassPermissions` nos worktrees**, com o guard só negando. Zero prompts, mas a única barreira passa a ser a lista de denies, e qualquer coisa fora dela (rede, outras pastas) roda sem pergunta.
3. **Sandbox do Claude Code**, com escrita restrita à raiz e `autoAllowBashIfSandboxed`. É o isolamento mais forte, mas restringe a rede e o socket do Docker (`pm install`, `docker compose`, `forge`) e troca um prompt por outro.

## Decisão

Opção 1, ligada por padrão (`autonomy.enabled: true`).

O workspace **não** é a pasta-mãe do repo. Para o próprio harness, ela seria `~/projects` inteira. Num projeto com backups ao lado, incluiria os backups.

Ficam de fora da aprovação automática, e seguem o prompt normal:
- `sudo`, `ssh`/`scp`, `rsync` remoto, `publish`, `docker push`, `kubectl`, `terraform`, `claude`, `eval`;
- crase e caminho com variável desconhecida.

A aprovação usa uma **allowlist de comandos** (`plugins/flow/scripts/lib/autonomy.mjs`): utilitários de arquivo, `git`, gerenciadores de pacote, `docker compose`, ferramentas de dev, `curl` para `localhost` e os CLIs do harness, cada um com subcomandos e opções conferidos. A primeira versão era uma denylist sobre o shell. Duas revisões independentes acharam dezenas de formas de escapar dela (wrappers, chaves, interpretadores, `cd` para `.git/hooks`, URL sem esquema). Com allowlist, o comando desconhecido cai no prompt por padrão.

Fica de fora também o que o parser não consegue conferir, e isso volta ao prompt:
- texto executado (`bash` sem `-c`, `node -e`, `xargs`, `find -exec`, `git -c`);
- rede para fora de `localhost`;
- segredos;
- arquivos de controle (`.harness/config.json`, `.claude/settings*.json`, `.git/`), para que o agente não amplie a própria permissão.

Na dúvida, o guard devolve `null`, e não `allow`.

Perda que fica dentro do workspace (`rm -r`, `branch -D`, e `reset --hard`/`clean -f` com a árvore limpa) passa sem perguntar. Continua perguntando o que sai da pasta ou atinge outras sessões: push, merge, `pkill`, banco, volumes, `.env`.

## Consequências

- **Melhora:** agentes trabalham num épico ou em worktrees sem interromper o usuário. O mesmo vale para a sessão da pasta principal coordenando os worktrees.
- **Piora:** um `rm -r` dentro do workspace não pede mais confirmação. Descartar trabalho não commitado (`reset --hard`/`clean -f` com a árvore suja) e `stash drop` continuam perguntando. O `allow` é uma análise de tokens de shell, não um sandbox: o código que o próprio projeto executa (`pm test`, scripts) roda como antes, sem isolamento.
- **Passa a exigir:** toda regra nova do guard decide também se é "perda local" (pode ser aprovada no workspace) ou "efeito externo" (continua `ask`/`deny`; no código, `ask` com `remote: true`).
- **Modo sandbox (#107):** em máquina isolada, `HARNESS_AUTONOMY=sandbox` no ambiente (nunca a config versionada) aprova toda perda local, e não só a de dentro do workspace. Ficam os `deny`, os `ask` com `remote: true`, a edição da config do harness e das permissões, e o que pode alcançar o GitHub sem o guard reconhecer, que fecha por padrão. A proteção que saiu do hook passa para o isolamento da máquina, o escopo do token e, com GitHub Pro, os rulesets ([github-rulesets.md](../github-rulesets.md)).

## Evidência

```bash
node --test --test-name-pattern "autonomia|workspaceRoots" tests/flow.test.mjs
```

`# pass 3`, `# fail 0` (2026-10-28). Também foi feito um teste manual do hook num projeto com worktree irmão. O `rm -rf` e o Edit no irmão foram aprovados. O `rm -rf ../reports` fora do workspace pediu confirmação, e o Read de `.env` foi negado.

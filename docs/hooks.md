# Hooks

O plugin `flow` registra três hooks (`plugins/flow/hooks/hooks.json`). As regras do `AGENTS.md` dependem de o modelo obedecer. Os hooks garantem o mínimo mesmo quando ele não obedece.

## PreToolUse: `guard`

Avalia `Bash`, `Read`, `Edit`, `Write` e `MultiEdit` antes de executar. A resposta é **deny** (bloqueia, com o motivo para o agente) ou **ask** (pede confirmação ao usuário). As regras estão em `plugins/flow/scripts/lib/guard.mjs`, com testes em `tests/flow.test.mjs`.

| Bloqueia (deny) | Pede confirmação (ask) |
| --- | --- |
| `git push` (force ou não) para `main`, `develop` ou a branch protegida configurada | `git push --force`/`--force-with-lease` em branch de trabalho |
| Apagar branch protegida no remoto | `git reset --hard`, `git clean -f`, `git checkout -- .`, `git restore` |
| `git commit` estando em branch protegida | `git branch -D`, `git stash drop/clear`; `git worktree remove --force` **só** com mudanças não commitadas, lock de outra sessão ou caminho não resolvível (temporário ou limpo passa direto) |
| `--no-verify` em commit, push, merge ou rebase | `rm -r` fora do projeto e de `/tmp`, ou com alvo dinâmico (`$VAR`) |
| `rm -r` em `/`, `~`, `$HOME`, `..`, `*` | `prisma migrate reset`, `db push --accept-data-loss`, `DROP/TRUNCATE`, `dropdb` |
| `cat`/`head`/`tail`/`less` (e afins) de `.env*` real; `Read` de `.env*` | `grep`/`sed`/`awk` em `.env*`; `Edit`/`Write` em `.env*` |
| `--dangerously-skip-permissions`, `gh pr merge --admin`, `repo delete` | `docker volume rm/prune`, `docker system prune`, `compose down -v` |
| | **Merge de PR** (`forge pr merge`, `gh pr merge`, `tea pulls merge`, `POST …/pulls/N/merge`) com `merge.approval: "all"` (padrão), **exceto** quando a sua última mensagem no chat autoriza aquele PR ("pode mesclar o #12", ou "sim" logo depois de o agente perguntar sobre o #12) |
| | Extrair token para a linha de comando (`gh auth token`, config do `tea`) |

### Repo alvo: regras de fluxo × regras de segurança

O guard avalia cada comando no **repo que ele mexe**, não na pasta da sessão. A pasta efetiva segue os `cd` da linha, na ordem, e o `git -C <dir>` vale só para o próprio comando. Assim, uma sessão aberta na `develop` do app pode fazer commit num worktree de outro repo.

- **Regras de fluxo** valem só se o repo alvo tem `.harness/config.json`, com as branches e o `merge.approval` **dele**:
  - commit em branch protegida;
  - push direto (não forçado) para a integração ou a produção;
  - OK do usuário para mesclar PR.

  Num repo que não adotou o harness (ex.: um repo de infra com fluxo próprio de commit direto na `main`), elas não se aplicam.
- **Regras de segurança** valem em qualquer repo:
  - `--no-verify`;
  - `rm -r` amplo;
  - `.env`;
  - token na linha de comando;
  - `--dangerously-skip-permissions`;
  - `merge --admin`;
  - `reset --hard`;
  - **push forçado ou apagar `main`/`master`**, que destroem histórico.
- **Pasta que não dá para resolver** (`cd $VAR` não atribuído na linha): o guard fica conservador e usa o repo da sessão.
- **Corpo de heredoc** (`<<'EOF' … EOF`) é texto, não comando: ele é ignorado.

`.env.example`, `.sample`, `.template` e `.dist` são livres. Para liberar a leitura de `.env` num projeto (não recomendado), use `hooks.allowEnvRead: true`. Para desligar o guard, use `hooks.guard: false`.

## SessionStart: `session`

- Coloca `plugins/flow/bin` no `PATH` da sessão (via `CLAUDE_ENV_FILE`). É assim que `forge`, `pm`, `gates` e `wt` ficam disponíveis no Bash do agente.
- Injeta uma linha de contexto com forge, repo, gerenciador e branch. Dentro de um worktree, inclui também portas, banco e compose.
- Mostra os avisos do `pm`, como dois lockfiles.

## Stop: `stop`

Quando o agente vai encerrar o turno com mudanças em código (`.ts`, `.tsx`, `.js`, `.json`…) no working tree, roda `gates --fast` (padrão: `typecheck`). Se falhar, devolve `decision: block` com as últimas 40 linhas de erro, e o agente continua para corrigir.

- Não entra em laço: com `stop_hook_active`, deixa parar.
- Timeout de 300 s. Ajuste `gates.fast` para algo que rode em segundos.
- Desligue por projeto com `hooks.stopGates: false`, por exemplo em repos de infra sem TypeScript (o perfil `infra` já faz isso).

## Por que hooks, e não só regras em texto

O inventário dos projetos mostrou proteção feita só por texto ("Nunca mesclar com check falhando…") e husky em apenas 3 repos. A Full Cycle resolve com gates determinísticos e a regra "não crie gate substituto". O harness junta as duas coisas: o gate é executável, o hook o roda e o guard impede os atalhos (`--no-verify`, push direto).

# Hooks

O plugin `flow` registra três hooks (`plugins/flow/hooks/hooks.json`). As regras do `AGENTS.md` dependem de o modelo obedecer. Os hooks garantem o mínimo mesmo quando ele não obedece.

## PreToolUse: `guard`

Avalia `Bash`, `Read`, `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `Glob` e `Grep` antes de executar. A resposta é **deny** (bloqueia, com o motivo para o agente), **ask** (pede confirmação ao usuário) ou **allow** (aprova sem prompt, ver [Autonomia no workspace](#autonomia-no-workspace)). As regras estão em `plugins/flow/scripts/lib/guard.mjs`, com testes em `tests/flow.test.mjs`.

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

### Autonomia no workspace

Para o agente trabalhar sem interromper (épicos, worktrees em paralelo), o guard **aprova** (`allow`) o que fica inteiro dentro do **workspace**. O workspace é formado pelo checkout principal, por todos os worktrees do repo (`git worktree list`), pelos temporários (`/tmp`, tmpdir) e pelas pastas de `autonomy.roots`. Não é a pasta-mãe: projetos vizinhos, backups e o resto do disco ficam de fora.

- **Bash** é aprovado quando a pasta efetiva (seguindo os `cd`) e todo caminho citado (absoluto, `~`, `..`, `--flag=/x`, `>/x`) estão dentro do workspace. `sh -c "…"` é avaliado pelo conteúdo.
- **Read/Edit/Write/Glob/Grep** são aprovados quando o arquivo ou a pasta está dentro do workspace. Isso vale também para o worktree irmão.
- **Perda só local** dentro do workspace deixa de perguntar: `rm -r` e `git branch -D` (o commit fica no reflog). `git reset --hard`, `clean -f`, `checkout -- .` e `restore` passam só com a árvore limpa; com mudanças não commitadas, continuam perguntando. `stash drop/clear` sempre pergunta.
- **Nunca aprovados sozinhos** (seguem o prompt normal do Claude Code; a allowlist do `settings.json` continua valendo):
  - elevação e acesso remoto: `sudo`/`su`/`doas`/`pkexec`, `ssh`/`scp`/`sftp`, `nc`/`socat`, `rsync` remoto;
  - publicação e infraestrutura: `publish`, `docker push`, `kubectl`, `terraform`, `claude`;
  - estes nomes contam **em qualquer posição** (`timeout 5 ssh …`);
  - **texto executado que o guard não vê**:
    - shell sem `-c` (pipe para `bash`, heredoc, `<(…)`);
    - `node -e`, `python -c` e afins, `awk` com `system()`;
    - `xargs`, `find -exec`, `eval`, `source`;
    - `git -c` e `git config`;
  - **rede para fora**: URL que não é `localhost`/`127.0.0.1`, e upload (`curl -d/-F/-T`);
  - **ambiente** que muda o que é carregado: `LD_PRELOAD`, `PATH=`, `NODE_OPTIONS`, `GIT_*`;
  - **caminho não verificável**: crase, `$VAR` sem valor na linha, `$(…)` como caminho, `~usuario`;
  - **segredos** (`.env` em qualquer comando) e **arquivos de controle** (`.harness/config.json`, `.claude/settings*.json`, `.git/`, `.husky/`, `.mcp.json`), seja por Bash, seja por Edit/Write;
  - **temporários inteiros**: só subpastas de `/tmp` são workspace (`rm -rf /tmp` e `/tmp/*` pedem confirmação);
  - qualquer coisa fora do workspace. Os symlinks são resolvidos antes. Raiz `/`, o home ou um ancestral dele, vindos de `autonomy.roots` ou de um worktree, são descartados.
- **Continuam como estão** as regras das tabelas acima que saem da pasta ou atingem outras sessões:
  - push protegido ou forçado;
  - `--no-verify`;
  - merge sem OK;
  - `pkill`;
  - `worktree remove --force` com worktree sujo;
  - banco e volumes do Docker;
  - token;
  - `.env`.

Para voltar ao comportamento anterior, use `"autonomy": { "enabled": false }` no `.harness/config.json`. Para incluir uma pasta, use `"autonomy": { "roots": ["../dados-de-teste"] }`. O `hooks.guard: false` desliga também a autonomia. Decisão em [ADR 0005](adr/0005-guarda-aprova-dentro-do-workspace.md).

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

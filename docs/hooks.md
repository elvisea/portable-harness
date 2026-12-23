# Hooks

O plugin `flow` registra três hooks do Claude Code (`plugins/flow/hooks/hooks.json`), o plugin `infra`, um guard de infraestrutura ([abaixo](#pretooluse-guard-de-infra-plugin-infra)), e o `harness sync` instala dois git hooks ([abaixo](#git-hooks-pre-push-e-commit-msg)). As regras do `AGENTS.md` dependem de o modelo obedecer. Os hooks garantem o mínimo mesmo quando ele não obedece.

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
| `--dangerously-skip-permissions`, `gh pr merge --admin`, `repo delete` | `docker volume rm/prune`, `docker system prune`, `compose down -v`, `wt clean --yes --volumes` |
| `npm audit fix --force` e `bun audit fix --latest` (instalam fora dos ranges, major ou downgrade, sem revisão; `--dry-run` passa) | |
| | **Merge de PR** (`forge pr merge`, `gh pr merge`, `tea pulls merge`, `POST …/pulls/N/merge`) com `merge.approval: "all"` (padrão), **exceto** quando você autorizou aquele PR no chat ("pode mesclar o #12", ou "sim" logo depois de o agente perguntar sobre o #12; o OK vale até o merge, veja "OK de merge no chat" abaixo), e sub-PR de épico mesclada com `forge pr merge N --base epic/<nº>` (o `forge` confere a base e falha se não for ela; o prefixo vem de `branches.epicPrefix`) |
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
  - `npm audit fix --force`;
  - **push forçado ou apagar `main`/`master`**, que destroem histórico.
- **Pasta que não dá para resolver** (`cd $VAR` não atribuído na linha): o guard fica conservador e usa o repo da sessão.
- **Corpo de heredoc** (`<<'EOF' … EOF`) é texto, não comando: ele é ignorado.

### Autonomia no workspace

Para o agente trabalhar sem interromper (épicos, worktrees em paralelo), o guard **aprova** (`allow`) o que fica inteiro dentro do **workspace**. O workspace é formado pelo checkout principal, por todos os worktrees do repo (`git worktree list`), pelos temporários (`/tmp`, tmpdir) e pelos repos de `autonomy.roots` (veja "Repos de `autonomy.roots`" abaixo). Não é a pasta-mãe: projetos vizinhos, backups e o resto do disco ficam de fora.

- **Bash** é aprovado quando **todo** segmento da linha (`&&`, `|`, `;`) cumpre três condições:
  - usa um comando da **allowlist** (`lib/autonomy.mjs`), com os subcomandos e as opções seguros dele;
  - a pasta efetiva (seguindo os `cd`) fica dentro do workspace;
  - todo caminho citado também fica dentro dele, contando absoluto, `~`, `..`, `--flag=/x`, `>/x` e symlink resolvido.

  `sh -c "…"` é avaliado pelo conteúdo.
- **Read/Edit/Write/Glob/Grep** são aprovados quando o arquivo ou a pasta está dentro do workspace. Isso vale também para o worktree irmão.
- **Perda só local** dentro do workspace deixa de perguntar: `rm -r` e `git branch -D` (o commit fica no reflog). `git reset --hard`, `clean -f`, `checkout -- .` e `restore` passam só com a árvore limpa; com mudanças não commitadas, continuam perguntando. `stash drop/clear` sempre pergunta.
- **Allowlist:**
  - utilitários de arquivo e texto: `ls`, `cat`, `cp`, `mv`, `rm`, `mkdir`, `sed`, `awk`, `jq`, `grep`/`rg` (não recursivo), `find` (sem `-exec`)…
  - `forge`/`pm`/`gates`/`wt`/`harness`;
  - `npm`/`pnpm`/`yarn`/`bun` (exceto `publish`, `dlx`, `login`, `config`…);
  - `git` (subcomandos de trabalho, sem `-c`, `--exec-path`, `--ext-diff`, `config` de escrita, `push` para URL);
  - `docker ps/logs/exec/build` e `docker compose up/down/logs/exec/run/…`;
  - `curl`/`wget` só para `localhost`/`127.0.0.1` (sem proxy nem `--config`);
  - `node`/`python`/`bash` com arquivo de script (sem `-e`/`-c`/stdin); `node` com um script do próprio harness (`<plugin>/scripts/*.mjs` da instalação, como o `contract-check`) também, mesmo fora do workspace: só execução, a pasta não vira raiz de escrita;
  - ferramentas de dev (`tsc`, `vitest`, `jest`, `eslint`, `biome`, `prisma`, `turbo`, `next`, `make`…);
  - `kill <PID>`.

  **Qualquer outro comando** segue o prompt normal do Claude Code. A allowlist do `settings.json` continua valendo para ele. Ficam fora, por exemplo: `sudo`, `ssh`, `xargs`, laços `for`, `timeout …`, `gh`, `npx`, `systemctl`.
- **Recusados mesmo na allowlist** (viram prompt):
  - texto que o guard não vê: crase, here-string, `$VAR` sem valor na linha, `$(…)` como caminho, chaves (`{a,b}`), glob de dotfile (`.e*`, `.*`);
  - ambiente que muda o que é carregado: `LD_PRELOAD`, `PATH=`, `NODE_OPTIONS`, `GIT_*`;
  - `sed` com `e`/`w`, `awk` com `system()`;
  - **segredos**: `.env` em qualquer posição;
  - **arquivos de controle**, por Bash, Edit ou Write, inclusive via `cd`: `.harness/config.json`, `.claude/`, `.git/`, `.husky/`, `.envrc`, `.npmrc`, `.mcp.json`. O **conteúdo** de `.claude/skills/` e de `.claude/rules/` não é controle: skill e regra são instrução, não permissão, e passam como qualquer arquivo do workspace. Continuam controle os `.claude/settings*.json`, os hooks, os agents, o resto de `.claude/` e as pastas `skills/` e `rules/` em si (apagar ou mover a pasta inteira pede confirmação). O caminho é conferido também pelo real: um symlink dentro de `skills/` que aponta para `.claude/` não leva aos settings. O **`SKILL.md`** tem uma ressalva, porque pode conceder ferramentas e executar comandos ao carregar: Edit ou Write cujo texto novo traz `allowed-tools:`, `hooks:` ou a injeção ``!`cmd` `` segue o prompt normal, e pelo Bash (onde o guard não vê o conteúdo) o `SKILL.md` e a entrada de arquivos de fora em `skills/` (`mv`, `cp`, `ln`, `tar`, `git mv`) também.
- **Temporários:** só subpastas de `/tmp`. Ficam de fora as de sistema e de outras sessões (`claude-*`, `ssh-*`, `tmux-*`, `.X11-unix`…), com uma exceção: o scratchpad do Claude Code (`/tmp/claude-<uid>/<projeto>/<sessão>/scratchpad` e o que tem dentro), que é descartável. O resto de `claude-*` (`tasks/`, com transcripts de subagentes) continua fora. `rm -rf /tmp`, `/tmp/*`, `./*` na raiz e `src/..` pedem confirmação ou são negados.
- **Raízes amplas:** `/`, o home ou um ancestral dele, vindos de `autonomy.roots` ou de um worktree, são descartados.
- **Continuam como estão** as regras das tabelas acima que saem da pasta ou atingem outras sessões:
  - push protegido ou forçado;
  - `--no-verify`;
  - merge sem OK;
  - `pkill`;
  - `worktree remove --force` com worktree sujo;
  - banco e volumes do Docker;
  - token;
  - `.env`.

Para voltar ao comportamento anterior, use `"autonomy": { "enabled": false }` no `.harness/config.json`. O `hooks.guard: false` desliga também a autonomia. Decisão em [ADR 0005](adr/0005-guarda-aprova-dentro-do-workspace.md) e [ADR 0008](adr/0008-ok-de-merge-duravel-e-raizes-validadas.md).

#### Repos de `autonomy.roots`

`"autonomy": { "roots": ["../outro-repo"] }` põe outro repo no workspace da sessão. Os caminhos são relativos ao checkout principal (ou absolutos, ou com `~`).

- **Só vale a raiz de um repo com harness:** um checkout git com `.harness/config.json`. Pasta comum, repo sem a config, caminho que não existe e raiz ampla (o home ou um ancestral dele) são ignorados, sem erro; o `harness doctor` avisa (`autonomy-roots`). É a config de lá que dá as branches protegidas e o OK de merge daquele repo.
- **Os worktrees da raiz entram junto** (`git worktree list` dela): o `../outro-repo-12` criado pelo `wt new` de lá também é workspace.
- **Raiz com guard de infra fica fora do workspace.** O hook do plugin `infra` lê a config do projeto da sessão, não a da raiz; aprovar sozinho `docker compose`, `rm` e edições lá pularia o guard de infra daquele repo. Conta como "com guard de infra" a raiz com a seção `infra.guard` (sem `enabled: false`) com a cópia do plugin `infra` em `.harness/plugins/` (modo sync) ou com o plugin habilitado no `.claude/settings.json` ou no `settings.local.json` dela; config ilegível conta como ligado. O plugin habilitado só no escopo do usuário (`~/.claude/settings.json`) não é visto: nesse caso, declare a seção `infra.guard` no repo de infra. Nela, tudo segue o prompt normal do Claude Code.
- **`forge issue create|comment|edit|link --repo <owner/nome>`** não pede confirmação quando o repo é o remoto `origin` de uma raiz válida (com ou sem guard de infra). Repo fora das raízes e `--repo` dinâmico continuam pedindo.

#### OK de merge no chat

Com `merge.approval: "all"`, o hook lê o transcript da sessão e percorre as suas mensagens **da mais nova para a mais antiga**. A primeira que trata do merge daquele PR decide:

- **autoriza** ("pode mesclar o #12", ou "sim" logo depois de o agente perguntar sobre o #12): o merge passa, mesmo com outras mensagens suas depois;
- **manda parar**: o merge volta a pedir confirmação. Vale um pedido de parar mesmo sem citar o PR ("espera, achei um bug", "pare tudo", "cancela", "mudei de ideia", "hold on") e uma negativa que cita o PR ou fala de merge ("não mescla ainda", "don't merge"). Na dúvida, o hook desfaz o OK: o custo é uma confirmação a mais. Não desfazem: um "não" sobre outro assunto ("não precisa rodar o lint") e um pedido que cita só outro PR ("cancela o #13").

Não contam como autorização: pergunta (mensagem com `?`, como "será que posso mesclar o #12?"), número colado em nome de branch ou link (`feat/12`, `pull/12`) e mensagem sobre outro PR. O OK condicional ("pode mesclar o #12 quando a CI ficar verde") vale como OK: a CI verde é conferida pelo `/flow:merge` e pelo `forge`, não pelo hook.

Resultado de ferramenta, resumo de compactação e mensagem de subagente não contam como mensagem sua. O OK é **por número de PR**: na mesma sessão, o OK para o `#12` de um repo vale para o `#12` de outro repo em `autonomy.roots`. PR já mesclado não é mesclado de novo: o `forge pr merge` falha quando o PR não está aberto.

### Modo sandbox (máquina isolada)

Numa máquina isolada e descartável (VM com firewall no hospedeiro, notebook ou servidor dedicado numa rede separada), o que o guard protege na máquina local deixa de importar. O modo liga **só pelo ambiente da máquina**, com `HARNESS_AUTONOMY=sandbox` (no `~/.profile` dela, ou no `env` do `~/.claude/settings.json` de lá). A config versionada não liga o modo, para um PR não tirar a proteção de quem não optou.

O guard então **aprova** o que só afeta a máquina: `rm -r` fora do projeto, `pkill`, volumes do Docker, `prisma migrate reset`, SQL destrutivo, `sudo`, escrita fora do workspace e rede que não é o GitHub. O pior caso é restaurar o snapshot.

Continua igual ao modo normal:
- **deny:** push direto em branch protegida, `--no-verify`, merge com `--admin`, `rm -rf /`, leitura de `.env`;
- **ask do que age fora da máquina ou expõe segredo:**
  - push forçado;
  - merge sem OK no chat (com `merge.approval: "all"`);
  - merge ou escrita de ref pela API do GitHub por fora do `forge` (`gh api …/pulls/N/merge`, GraphQL `mergePullRequest`, `/git/refs`);
  - extração de token;
  - busca dentro de `.env`.

  O OK no chat e o `forge pr merge --base epic/<nº>` continuam liberando o merge.
- **fecha por padrão para o GitHub:** uma linha que o guard não reconhece como segura e que pode alcançar o GitHub (`gh`, `git`, `forge`, URL do GitHub, `eval`, `xargs`, interpretador com `-c`/`-e`, `$(…)`, variável no lugar do comando) pede OK em vez de passar. Sem rulesets no servidor (conta Free com repo privado), o guard é a única barreira do merge.

**Limites:**
- **Scripts:** para `node x.mjs`, `python3 x.py` ou `npm run x`, o guard vê o comando, não o que o programa faz. Com a autonomia ligada, ele ainda aprova o script sozinho, e o script pode alterar o próprio guard.
- **Config e permissões:** a edição pelo Edit/Write pede OK. Um comando Bash que cita `.harness/config.json`, `.claude/settings*.json` ou `.claude/hooks` também pede, mas isso é um lembrete, não uma barreira: um script, um `cd` ou um glob escapam.
- **Scripts que chamam a API:** um script próprio que chame a API do GitHub (`python3 tool.py`) também escapa.
- **A barreira real:** o escopo do token na máquina e, com GitHub Pro, os rulesets no servidor ([github-rulesets.md](github-rulesets.md)).

Rode o Claude Code no modo normal de permissões ou no auto mode, nos quais os `ask` do hook continuam aparecendo. Evite `--dangerously-skip-permissions`: a [documentação oficial](https://code.claude.com/docs/en/sandbox-environments) só o recomenda dentro de container, VM ou sandbox runtime, e não garante que um `ask` de hook pergunte nesse modo. O modo sandbox já tira os prompts do trabalho local, e o que sobra para confirmar é justamente o que sai da máquina. O `harness doctor` avisa quando a variável está ligada. Decisão em [ADR 0005](adr/0005-guarda-aprova-dentro-do-workspace.md).

`.env.example`, `.sample`, `.template` e `.dist` são livres. Para liberar a leitura de `.env` num projeto (não recomendado), use `hooks.allowEnvRead: true`. Para desligar o guard, use `hooks.guard: false`.

### Sessões sem interação (`claude -p`)

O `/sdd:loop` em paralelo (§ Em paralelo) dispara uma sessão `claude -p` por worktree. Três coisas mudam em relação à sessão interativa:

- **O disparo pede OK.** O guard pede confirmação para rodar `claude` ([ADR 0005](adr/0005-guarda-aprova-dentro-do-workspace.md)), então cada worktree custa um OK na sessão principal. É o ponto de controle: a pessoa vê a lista antes de soltar as sessões.
- **Ninguém responde a um `ask`.** Dentro do `-p`, trate qualquer `ask` (do guard ou do Claude Code) como negado: a ferramenta não roda e o agente recebe a recusa. O que fica inteiro no workspace o guard aprova (`allow`) antes do modo de permissão entrar em jogo, então o trabalho local anda em qualquer modo. O modo decide o resto:

  | `--permission-mode` | Comando que o guard não aprova nem nega | `ask` do guard | Quando usar |
  | ------------------- | --------------------------------------- | -------------- | ----------- |
  | `default` | negado (o prompt não tem quem responda) | negado | loop que só mexe no workspace |
  | `acceptEdits` | edições de arquivo aceitas; o resto, negado | negado | idem |
  | `auto` | o classificador do auto mode decide; o que ele bloqueia não roda e a sessão continua | negado | padrão recomendado para o loop |
  | `dontAsk` | só o que está em `permissions.allow` (ou que o guard aprovou); o resto, negado | negado | o mais restrito |
  | `bypassPermissions` | passa sem perguntar, salvo o que nenhum modo aprova sozinho | negado | só dentro de sandbox (§ Modo sandbox) |

  Fontes: [permission-modes](https://code.claude.com/docs/en/permission-modes), [headless](https://code.claude.com/docs/en/headless) e [hooks](https://code.claude.com/docs/en/hooks#pretooluse-decision-control). A coluna do `ask` é inferência: a documentação diz que `ask` mostra o prompt normal e que, no `-p`, o que pediria prompt é negado, mas não descreve o `ask` de hook modo a modo (nem se o classificador do `auto` o reavalia). Regra `deny` do `settings.json` vale mesmo com `allow` do guard.

- **MCP fica fora do guard.** O matcher do guard cobre `Bash`, `Read`, `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `Glob` e `Grep`; ferramentas `mcp__*` seguem só as permissões do Claude Code. O `sdd:evaluator` usa `mcp__chrome-devtools__*` nos itens `UI-` e `E2E-` (inclusive os de Lighthouse e desempenho), e sem aprovação esses itens viram `BLOCKED`. **Caminho escolhido:** a linha do `claude -p` passa `--allowedTools "mcp__chrome-devtools"`, que vale só para aquela sessão. O `harness sync` **não** acrescenta o servidor ao `permissions.allow` do projeto: isso liberaria o navegador em toda sessão, inclusive as interativas, para resolver um problema que só existe no `-p`.

Limite por memória e encadeamento de levas: `/sdd:loop` § Em paralelo, passos 7 e 9.

## PreToolUse: guard de infra (plugin `infra`)

Com o plugin `infra` ativo, um segundo hook PreToolUse (`plugins/infra/hooks/hooks.json`) avalia `Bash`, `Read`, `Edit`, `Write`, `MultiEdit` e `NotebookEdit`. Ele **nunca aprova** (`allow`): só devolve **deny** ou **ask**. O Claude Code roda os dois hooks e fica com o veredito mais restritivo, então a autonomia do `flow` continua valendo para o resto. Regras em `plugins/infra/scripts/lib/guard.mjs`, testes em `tests/infra.test.mjs`. Veio do guard do homelab, sem nada específico de ambiente.

Analisa a linha como o guard do `flow` (`&&`, `;`, `|`, `sudo`, `env`) e também o que roda dentro: `ssh host '<cmd>'` e `ssh host bash <<EOF` (avaliados como "no host"), `bash -c`, `su -c`, `eval`, `xargs`, `find -exec` e crase.

| Bloqueia (deny) | Pede confirmação (ask) |
| --- | --- |
| Ler chave e credencial (`id_*`, `*.pem`, `*.key`, `.secrets`, `.netrc`, `.pgpass`, senha do vault, `~/.docker/config.json`), por `Read` ou `cat` e afins | Gravar, copiar, mover ou mandar (`scp`, `rsync`, `curl -d @`) arquivo de segredo |
| Ler `.env` **no host** (`ssh h 'cat …/.env'`); o `.env` local é do guard do `flow` | `grep`/`sed`/`awk` em arquivo de segredo (`grep -c/-q/-l` só confere e passa) |
| `rm -r` em `/`, `~`, `*` | Docker: `run`/`create` `--privileged`, `--pid/--net/--ipc host`, `--cap-add`; montar `/`, `/etc`, `/home`, o socket do Docker ou um `dataPaths`; `-p` fora de `127.0.0.1` (o Docker fura o UFW) |
| | `docker compose config` sem `--quiet` (imprime o `.env` interpolado), `docker inspect` sem `--format`, `docker exec … env/printenv` |
| | `docker network rm`, `image/container/builder prune`, `compose rm -v`, `docker rm $(…)`; `DELETE` sem `WHERE`, `DROP ROLE`, `TRUNCATE`, `pg_restore --clean` |
| | Ansible: `ansible-playbook` sem `--check`/`--syntax-check`/`--list-*`; `ansible-vault view/decrypt/edit/rekey`; `debug` de variável do vault |
| | Host: `reboot`/`shutdown`; `systemctl stop/restart` de ssh, docker, ufw, fail2ban, cloudflared, tailscale; `cryptsetup` que altera; `mkfs`, `fdisk`, `wipefs`, `dd of=/dev/…`; `mount`/`umount`; `ufw`, `iptables`, `nft`; `apt upgrade/remove`; contas (`useradd`, `passwd`, `visudo`); `chmod/chown -R` em pasta de sistema |
| | Gravar em `/etc/fstab`, `crypttab`, `sshd_config`, `sudoers`, `ufw`, `fail2ban`, `netplan`, `grub` (por `Edit`, `tee`, `>>`, `sed -i`, `cp`) |
| | `rsync --delete`, `ssh -R`, `find -delete` fora do projeto e do `/tmp`, `gh secret delete` |

### Config: `.harness/config.json` → `infra.guard`

Nada de caminho do ambiente fica no plugin. O projeto declara:

```json
{
  "infra": {
    "guard": {
      "dataPaths": ["/opt/stack", "/srv/data"],
      "irreplaceable": ["luks-header*", ".hdd-keyfile"],
      "criticalEtc": ["/etc/cloudflared/*"],
      "confirmScripts": ["deploy.sh all", "migrate-layout.sh"]
    }
  }
}
```

- `dataPaths`: apagar, mover, gravar, `find -exec` ou montar num container pede confirmação.
- `irreplaceable`: arquivos que não se recuperam. Glob sem barra casa o nome em qualquer pasta. Ler um com `key`, `secret` ou `pass` no nome é negado.
- `confirmScripts`: o script (nome do arquivo) com os argumentos listados pede confirmação; `--dry-run` libera.
- `host: true` (ou `--host` no comando do hook): modo **host**, para o Claude que roda na própria máquina gerenciada. Apagar fora do `/tmp` e do repo e listar o ambiente (`env`, `printenv`) pedem confirmação.
- `enabled: false` desliga o guard de infra no projeto.

Falha fechada: entrada ilegível ou erro interno viram `ask`. Pontos cegos: código dentro de interpretador (`python3 -c`, `node -e`, script novo) e comandos montados em variável passam. A regra do `AGENTS.md` continua valendo quando o guard não pega.

## SessionStart: `session`

- Coloca `plugins/flow/bin` no `PATH` da sessão (via `CLAUDE_ENV_FILE`). É assim que `forge`, `pm`, `gates` e `wt` ficam disponíveis no Bash do agente.
- Injeta uma linha de contexto com forge, repo, gerenciador e branch. Dentro de um worktree, inclui também portas, banco e compose.
- Mostra os avisos do `pm`, como dois lockfiles.
- Numa branch de issue (`branches.pattern`, padrão `{type}/{issue}`), injeta o `harness resume`: commits da branch, mudanças sem commit, último `gates`, a feature do `progress.json` do sdd e o fim do diário `.harness/journal/<issue>.md`. Se a sessão anterior caiu no meio (limite, troca de agente), a nova começa de onde ela parou. Outros agentes rodam `forge resume` por instrução do bloco do `AGENTS.md`.
- Avisa quando um plugin mudou de versão desde a última sessão e quando um contorno marcado com `harness-workaround: <repo>#<nº>` (busca com `git grep`, sem os ignorados) aponta uma issue já fechada no harness, com `arquivo:linha`. É só aviso: a remoção vira tarefa normal do projeto. O estado (versões vistas e issues consultadas) fica fora do projeto, em `${XDG_CACHE_HOME:-~/.cache}/agent-harness/`. O `forge issue view --repo` só roda com plugin atualizado ou contorno sem checagem no último dia (até 5 issues, 3 s cada, 8 s no total, com o `git grep` dentro do prazo); issue fechada não é consultada de novo. Sem rede ou sem `gh`, segue calado: a primeira consulta que falha encerra as da sessão e conta como checagem do dia. O aviso de issue fechada sai uma vez e volta a cada atualização de plugin, enquanto o marcador existir. Ciclo completo em [feedback.md](feedback.md).

## Stop: `stop`

Quando o agente vai encerrar o turno com mudanças em código (`.ts`, `.tsx`, `.js`, `.json`…) no working tree, roda `gates --fast` (padrão: `typecheck`). Se falhar, devolve `decision: block` com as últimas 40 linhas de erro, e o agente continua para corrigir.

- Não entra em laço: com `stop_hook_active`, deixa parar.
- Timeout de 300 s. Ajuste `gates.fast` para algo que rode em segundos.
- Desligue por projeto com `hooks.stopGates: false`, por exemplo em repos de infra sem TypeScript (o perfil `infra` já faz isso).

## Git hooks: `pre-push` e `commit-msg`

Os hooks acima só existem no Claude Code. Os git hooks valem para qualquer agente e para o terminal, porque quem recusa é o git ([ADR 0013](adr/0013-sync-no-projeto-e-regras-criticas-em-cli.md)). O `harness init` e o `harness sync --yes` instalam os dois em `.git/hooks`, que vale para todos os worktrees. Ambos chamam `plugins/flow/scripts/githook.mjs` pelo caminho absoluto do harness.

- **`pre-push`:** recusa criar, atualizar (com ou sem `--force`) e apagar a branch de produção e a de integração (`branches.production` e `branches.integration`) no remote da config (`remote`, padrão `origin`). Push num fork ou espelho passa. Mudança entra por PR. O `harness init --create-develop` cria a develop antes de instalar o hook.
- **`commit-msg`:** exige Conventional Commits, `tipo(escopo): descrição`, com os tipos de `/flow:commit`. O escopo é opcional, mas, se vier, precisa estar na tabela do `.harness/scopes.md`. Tabela com a linha `…` (lista aberta) ou sem o arquivo: o escopo não é conferido. As mensagens que o próprio git gera (`Merge branch …`, `Merge pull request …`, `Revert "…"`, `fixup!`/`squash!`/`amend!`) passam. Os comentários seguem o `core.commentChar`.
- **Hook do projeto:** um hook que já existia vira `<hook>.pre-harness` e roda depois do do harness, com os mesmos argumentos e o mesmo stdin. Se o do harness recusar, o do projeto nem roda. Se outra ferramenta regenerar o hook depois disso, o sync avisa e não sobrescreve nenhum dos dois.
- **`core.hooksPath` (husky, pre-commit, lefthook, pasta global):** o harness não instala nada, porque a pasta é de outra ferramenta ou de outros repos. O `harness doctor` avisa; chame `githook.mjs pre-push "$@"` (com o stdin) e `githook.mjs commit-msg "$1"` a partir do hook dessa ferramenta.
- **Conferência:** `harness doctor` aponta hook ausente, alheio ou desatualizado. Se o harness mudar de pasta, o hook falha avisando para rodar `harness sync --yes`.
- **Atalho:** `git push --no-verify` e `git commit --no-verify` pulam os hooks. O `guard` nega o `--no-verify` no Claude Code; nos outros agentes, quem fecha esse atalho é a proteção da branch no GitHub ([github-rulesets.md](github-rulesets.md)).

### Estado do `gates` por SHA

Cada execução do `gates` grava `.harness/state/last-gates.json` no worktree: SHA do HEAD, se a árvore estava suja, os passos com o resultado e a data. O `.harness/state/` fica no `.gitignore` (o `harness init`/`sync` acrescenta). O verde só vale para aquele SHA e só se a árvore estava limpa e a seleção era a padrão, sem `--fast`, `--only` ou `--skip`. Uma seleção parcial (como o `gates --fast` do Stop hook) não apaga o resultado completo do mesmo SHA. O `harness doctor` mostra a situação no HEAD: `green`, `red`, `stale` (outro SHA), `dirty`, `partial` ou `missing`.

## Por que hooks, e não só regras em texto

O inventário dos projetos mostrou proteção feita só por texto ("Nunca mesclar com check falhando…") e husky em apenas 3 repos. A Full Cycle resolve com gates determinísticos e a regra "não crie gate substituto". O harness junta as duas coisas: o gate é executável, o hook o roda e o guard impede os atalhos (`--no-verify`, push direto).

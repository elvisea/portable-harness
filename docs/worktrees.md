# Worktrees: quando, como e onde

Uma git worktree é uma segunda pasta de trabalho do mesmo repositório. Compartilha o histórico e o remoto, mas tem branch, arquivos, `node_modules`, porta e (opcionalmente) banco próprios.

## Quando usar

| Situação | Worktree? |
| --- | --- |
| Uma tarefa por vez | **Não**: branch na pasta principal (`/flow:start`) |
| Duas issues em andamento, ou dois agentes ao mesmo tempo | **Sim**, um worktree por issue |
| Revisar ou testar um PR sem largar o trabalho atual | **Sim**: `wt new <nº-do-pr-ou-issue>` ou `git worktree add --detach` |
| Segundo dev server (o Next ≥ 16 recusa dois na mesma pasta) | **Sim** |
| Conferir a integração "limpa" antes de release | **Sim**, destacado e temporário (`mktemp -d`) |
| Subagente que precisa mexer em arquivos sem afetar a sessão principal | Worktree **efêmero** do Claude Code (`isolation: worktree`) |
| Dependabot ou conserto de lockfile de outra branch | **Sim**, temporário, removido no fim |

## Onde

| Tipo | Local | Quem cria | Quem remove |
| --- | --- | --- | --- |
| Trabalho que vira PR | **irmão** do repo: `../<repo>-<issue>` | `wt new <issue>` | `wt rm <issue>` (ou `/flow:merge`) |
| Efêmero de agente | `.claude/worktrees/<nome>/` (no `.gitignore`) | `claude --worktree`, `EnterWorktree`, subagente `isolation: worktree` | o Claude Code (sem mudanças: na hora; antigos: após `cleanupPeriodDays`) |
| Verificação descartável | `$(mktemp -d)/<nome>` | `git worktree add --detach` | `git worktree remove --force` no fim do mesmo comando |

O worktree de trabalho fica **fora** da árvore do repo. Assim, ESLint, Next, Jest e as buscas da pasta principal não o varrem, e apagar `../<repo>-42` nunca afeta o checkout principal. Não use uma pasta central como `~/projetos/worktrees`, porque ela perde a relação visual com o repo.

## Como (`wt`)

```bash
wt new 42 --type feat          # ../<repo>-42, branch feat/42 a partir de origin/develop
wt new 42                      # sem --type: tipo do título da issue (chore(x): … → chore/42); sem título reconhecível, feat
wt new fix/108 --hotfix        # parte de origin/main
cd ../<repo>-42 && claude      # um agente por worktree
wt ls                          # todos, com mudanças, portas e banco
wt rm 42                       # depois do merge
wt clean --yes                 # prune e branches worktree-agent-* já mescladas
wt clean                       # dry-run: lista também o compose de pé e os volumes de worktrees já removidos
wt clean --yes --volumes       # apaga esses volumes (o guard pede confirmação); --yes sozinho derruba o compose, sem os volumes
```

### O que o `wt new` resolve

| Problema | Solução |
| --- | --- |
| Branch local atrasada | `git fetch` e criação a partir de `origin/<base>` |
| `.env` não versionado | copia o que está listado no `.worktreeinclude`, a mesma lista que o Claude Code usa |
| Spec do `sdd:spec` sem commit | copia a pasta `docs/features/<id>-*/` da feature ligada à issue no `progress.json` (só o que mudou) e a entrada dela; não sobrescreve nem apaga a origem |
| `node_modules` | `pm install` (frozen) no worktree. O symlink só com `worktree.deps: "symlink"`, porque o Turbopack quebra com `node_modules` fora da raiz (`Symlink [project]/node_modules is invalid, it points out of the filesystem root`) |
| Porta ocupada | para cada chave de `worktree.ports`, porta = base + offset estável pela branch, procurando a próxima livre. Fica gravada no env file |
| Env file do wt indo para o commit | o env file que o `wt` cria, quando o projeto não o ignora, vai para o `info/exclude` do git (local, comum a todos os checkouts): não aparece no `git status` nem entra num `git add -A`. A linha fica no `info/exclude` depois do `wt rm`, e um env não versionado na raiz do checkout principal também passa a ser ignorado; para desfazer, apague a linha marcada com `# agent-harness`. O `wt rm` continua bloqueando se ele tiver uma linha além das chaves do `wt` |
| Containers colidindo | `COMPOSE_PROJECT_NAME=<repo>_<issue>`, só quando o projeto tem `compose.yaml`/`docker-compose.yml` |
| Banco compartilhado (migrations de uma branch quebram a outra) | `db.perWorktree: true` cria `<db>_<issue>`, troca a `DATABASE_URL` e roda `prisma generate` e `migrate deploy` |
| Volumes órfãos | o `wt rm` derruba o compose do worktree com `down --volumes --remove-orphans`. O compose só apaga volume com o label do projeto do worktree, então volume `external` ou com `name:` fixo do checkout principal fica intacto. `--keep-db` preserva o banco e os volumes. O que escapar (Docker fora do ar no `wt rm`, worktree removido por `git worktree remove` ou por um `wt` anterior à 0.35.2) aparece no `wt clean`: volume sem contêiner, com projeto compose `<repo>_<nº>` e sem worktree com esse projeto. `wt clean --yes --volumes` apaga; a lista inclui os preservados com `--keep-db`, então confira antes. Ficam fora da lista o worktree criado com identificador que não é número (`wt new fix/login`), o worktree `prunable` (a pasta pode voltar) e o projeto que bate com o nome de uma pasta irmã do repo, que pode ser de outro repositório |
| Compose de worktree criado sem o `wt new` | com `git worktree add`, o compose sobe com o nome da pasta (`<repo>-<nº>`), fora do estado do `wt`. O `wt sync` grava o `COMPOSE_PROJECT_NAME` (`<repo>_<nº>`) quando falta; o `wt rm` derruba todo projeto cujo contêiner subiu de dentro da pasta (rótulo `com.docker.compose.project.working_dir`), qualquer que seja o nome; o `wt clean` lista o compose de pé de pastas `../<repo>-*` que não existem mais e não são worktree registrado, derruba com `--yes` e apaga os volumes com `--yes --volumes`. Os volumes desses projetos (`<repo>-<nº>_*`) também entram na lista de órfãos (#345) |
| Saber o que limpar | estado em `<git-dir do worktree>/harness-wt.json`. O `wt rm` remove só o que o `wt` criou, inclusive o `.env` que ele gerou num projeto sem `.env`, enquanto o arquivo tiver só as chaves dele (uma linha a mais, como um segredo colado, bloqueia o `rm`) |

### Configuração (`.harness/config.json`)

```json
{
  "worktree": { "deps": "install", "envFile": ".env", "ports": { "PORT": 3333 }, "composeProject": true },
  "db": { "perWorktree": true, "urlKey": "DATABASE_URL",
          "create": "docker exec app-postgres createdb -U app {db}",
          "drop": "docker exec app-postgres dropdb -U app --if-exists {db}" }
}
```

Sem `db.create`, o `wt` usa `psql <adminUrl> -c 'CREATE DATABASE ...'`, o que exige o cliente `psql` instalado. Com o Postgres em container, prefira `docker exec`.

## A confirmação "permission-root relocation"

Quando o agente entra num worktree irmão com `EnterWorktree`, o Claude Code pergunta se pode mover a raiz de permissões da sessão para `../<repo>-<issue>`, porque a pasta fica fora de `.claude/worktrees/`. A pergunta vem do Claude Code, não do harness. É esperada e segura para os worktrees criados pelo `wt new`. Responda "Yes"; ela aparece uma vez por worktree.

Para não vê-la, abra a sessão já dentro do worktree (`cd ../<repo>-<issue> && claude`). Dentro do workspace (principal + worktrees), o hook `guard` aprova comandos e edições sem prompt ([hooks.md](hooks.md#autonomia-no-workspace)).

Ela não é evitada de propósito: colocar o trabalho que vira PR dentro de `.claude/worktrees/` faria o ESLint, o Next e as buscas da pasta principal varrerem os worktrees, e a limpeza automática do Claude Code poderia apagar trabalho.

## Regras

1. **Um agente por pasta.** Nunca dois agentes editando o mesmo worktree.
2. Antes de pedir `isolation: worktree` a um subagente, confirme que está num repo (`git rev-parse --show-toplevel`). Fora dele a chamada falha.
3. Em worktree, use `cd` absoluto em todo comando, ou abra a sessão do agente já dentro dele.
4. **Remova o worktree antes** de apagar a branch (`gh pr merge --delete-branch` não apaga a branch local que está num worktree).
5. Nunca `--force` no `wt rm`/`git worktree remove` sem OK do usuário de que o trabalho pode ser descartado. Worktree `locked` está em uso por uma sessão do Claude Code: espere.
6. Arquivos compartilhados por várias features em paralelo (rotas, módulo raiz, `page.tsx` de índice) geram conflito. Planeje a onda para tocar arquivos disjuntos, ou serialize esses pontos.

## Pegadinhas conhecidas

- **gitleaks** e outras ferramentas que leem `.git` direto não funcionam no worktree, porque lá o `.git` é um arquivo que aponta para fora. Rode na pasta principal.
- **`container_name` fixo** no compose impede dois stacks ao mesmo tempo, mesmo com `COMPOSE_PROJECT_NAME`. Remova o `container_name` ou suba só o app no worktree.
- **Volume com `name:` fixo ou `external: true`** é o mesmo em todos os worktrees: dois stacks gravando nele corrompem os dados, e o `wt rm` não o apaga. Deixe o compose nomear os volumes pelo projeto (`<repo>_<issue>_<volume>`).
- **Prettier/ESLint** da pasta principal não devem varrer `.claude/worktrees/`. O `harness init` adiciona a pasta ao `.gitignore`. Inclua-a também nos ignores do ESLint, se ele não respeitar o `.gitignore`.
- **`.env.example` não vai no `.worktreeinclude`**: ele é versionado e já está no worktree. Um symlink dele vira type-change no git.
- **Branch em dois lugares:** `fatal: '<branch>' is already used by worktree`. Para só inspecionar, use `--detach`.

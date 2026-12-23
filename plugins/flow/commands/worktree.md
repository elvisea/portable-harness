---
description: Cria, lista ou remove git worktrees para trabalhar em paralelo (outra issue, outro agente, segundo dev server) com deps, porta, compose e banco próprios.
argument-hint: "[new <issue> | ls | rm <issue> | clean]"
---

# Worktree

Uma **git worktree** é uma segunda pasta de trabalho do mesmo repositório, com o mesmo histórico e o mesmo remoto. Tem branch, arquivos e `node_modules` próprios, e não precisa de `stash`. Política completa: `docs/worktrees.md` do agent-harness.

## Quando usar

- Duas issues em andamento ao mesmo tempo, ou dois agentes.
- Revisar ou testar um PR sem largar o trabalho atual.
- Um segundo dev server. O Next ≥ 16 recusa dois na mesma pasta.
- Conferir a integração "limpa" antes de uma release.

**Não use** para uma tarefa por vez. Nesse caso basta a branch na pasta principal (`/flow:start`).

## Dois tipos, dois lugares

| Tipo                                 | Onde                                   | Quem cria                                                                 |
| ------------------------------------ | -------------------------------------- | ------------------------------------------------------------------------- |
| Trabalho que vira PR                 | **irmão** do repo: `../<repo>-<issue>` | `forge start <issue> --type <tipo> --worktree` (usa o `wt new`)           |
| Isolamento efêmero de agente         | `.claude/worktrees/<nome>/` (ignorado) | `claude --worktree`, `EnterWorktree`, subagente com `isolation: worktree` |

- Worktrees de trabalho ficam **fora** do repo, para não serem varridos por ESLint, Next ou buscas da pasta principal.
- Os worktrees do Claude Code copiam o que está em `.worktreeinclude`. Com `worktree.baseRef: "head"` no `.claude/settings.json`, eles partem do HEAD atual e não da branch padrão.
- Antes de pedir `isolation: worktree` a um subagente, confirme `git rev-parse --show-toplevel`. Fora de um repo git, a chamada falha.

## Comandos

```bash
forge start 42 --type fix --worktree   # o caminho normal: confere a issue, wt new, liga à issue e publica
wt new 42 --type fix          # ../<repo>-42 a partir de origin/<integration>; --hotfix parte da production
                              # sem --type, o tipo vem do título da issue (fix(x): … → fix/42); título sem tipo: feat, com aviso
wt ls                         # worktrees, branch, mudanças, portas e banco
wt env                        # recursos do worktree atual; avisa porta da config que falta
wt sync                       # aloca as portas de worktree.ports que faltam e grava no env do worktree
                              # worktree criado sem o wt new: grava também o COMPOSE_PROJECT_NAME
wt stop                       # encerra o dev do worktree atual (nas portas dele ou com comando de dev, e os filhos); --dry-run lista;
wt stop 42                    # do checkout principal: encerra o dev do worktree 42 (SIGTERM e, depois de 5 s, SIGKILL)
                              # no checkout principal, usa as portas base da config
wt rm 42                      # recusa se houver mudança ou processo rodando (--kill encerra processos)
                              # se tiver compose, derruba o do worktree com os volumes (o do estado e todo projeto
                              # que subiu de dentro da pasta); --keep-db preserva banco e volumes
wt clean                      # dry-run: prune e branches worktree-agent-* já mescladas; --yes aplica
                              # também lista o compose de pé de pastas ../<repo>-* já apagadas (--yes derruba,
                              # sem volumes) e os volumes de worktrees removidos (<repo>_<nº>_*, <repo>-<nº>_*);
                              # --yes sozinho não toca em volume; wt clean --yes --volumes apaga
                              # (o guard pede confirmação; mostre a lista ao usuário antes)
```

O que o `wt new` faz:

- `git fetch` e cria o worktree a partir do **remoto**, nunca da branch local atrasada.
- Copia os arquivos listados no `.worktreeinclude` (`.env`, `.env.local`).
- Copia a spec que o `sdd:spec` deixou sem commit no checkout principal: os arquivos alterados ou novos de `docs/features/<id>-*/` (na raiz do repositório) da feature cuja `issue` é a do `wt new`, e só a entrada dela no `progress.json` do worktree. A entrada só é trocada quando o worktree ainda tem a versão commitada; numa branch mais adiantada, ela vira conflito. A sub-issue de fase não leva a spec: ela parte da epic branch. O campo `spec` do JSON lista o que foi copiado (`files`, `progress`) e o que ficou de fora por já existir diferente no destino (`conflicts`, também num `aviso:` no stderr); vem `null` quando não havia nada a levar. Não mexe na origem.
- Instala as dependências com o gerenciador do projeto (`pm install`). **Não** usa symlink de `node_modules`, a menos que `worktree.deps: "symlink"` esteja configurado. O Turbopack quebra com symlink: `Symlink [project]/node_modules is invalid, it points out of the filesystem root`.
- Aloca porta própria para cada chave de `worktree.ports`, de forma determinística pela branch e procurando a próxima livre. Grava no env file. Se o env file foi criado pelo `wt` e o projeto não o ignora, ele vai para o `info/exclude` do git (local, comum a todos os checkouts), para não entrar num `git add -A`. Fora do status, ele ainda bloqueia o `wt rm` se tiver uma linha além das chaves do `wt`.
- Define `COMPOSE_PROJECT_NAME=<repo>_<issue>`, para os containers não colidirem.
- Com `db.perWorktree`, cria o banco `<db>_<issue>`, troca o `DATABASE_URL` e roda `prisma generate`/`migrate deploy`.
- Guarda o que criou no git-dir do worktree. O `wt rm` remove **só** o que o próprio `wt` criou.

## Trabalhar no worktree

- Abra o agente **dentro** do worktree (`cd ../<repo>-42 && claude`), ou use `cd` absoluto em todo comando. A sessão nascida no worktree não passa pela confirmação nativa. Se precisar mudar a sessão atual, use `EnterWorktree` com o caminho do `wt new`. Como o worktree irmão fica fora de `.claude/worktrees/`, o Claude Code pede uma confirmação ("permission-root relocation"), **uma vez por worktree**. É esperado: avise o usuário que pode responder "Yes".
- Com a autonomia ligada (padrão), o `guard` aprova sem prompt o que fica dentro do repo principal e dos worktrees. Push protegido, `--no-verify`, merge sem OK, `pkill`, `sudo`, `ssh` e `publish` seguem como antes (seção "Autonomia no workspace" do `docs/hooks.md` do harness).
- Commit, push e PR saem do próprio worktree. O histórico é compartilhado.
- Antes do PR: `git fetch origin && git merge origin/<base>`, depois `gates`.

## Pegadinhas

- **Arquivo sem commit não vai para o worktree** (só o `.worktreeinclude` e a spec da feature, acima). Para levar outro, copie e confira o destino (`diff -r`) antes de apagar a origem, num comando separado: nunca copie e apague no mesmo script.
- Uma branch só pode estar em um worktree por vez. Para inspecionar a integração: `git worktree add --detach ../<repo>-check origin/develop`, sem subir compose nem rodar `gates` nele: sem o `wt`, o compose sobe com o nome da pasta e fica de pé depois do `git worktree remove`.
- Worktree de trabalho (inclusive o da epic branch, `wt new epic/<nº>`) sempre pelo `wt new`. Se um já nasceu com `git worktree add`, rode `wt sync` nele (grava o `COMPOSE_PROJECT_NAME`) e remova com `wt rm`, que derruba todo compose que subiu de dentro da pasta. O que um `git worktree remove` deixou de pé aparece no `wt clean`.
- `container_name` fixo no compose impede dois stacks ao mesmo tempo. Prefira não fixar o nome, ou suba só o app no worktree.
- O `wt rm` avisa na última linha (`AVISO: compose … não derrubado`) quando não conseguiu derrubar o compose ou o banco: não descarte a saída.
- Volume que ficou para trás aparece no `wt clean`. Confira a lista antes do `--yes --volumes`: ela inclui os volumes preservados com `--keep-db`. Worktree criado com identificador que não é número (`wt new fix/login`) fica fora dela.
- Volume com `name:` fixo ou `external: true` é compartilhado entre os worktrees: um corrompe os dados do outro, e o `wt rm` não o apaga. Deixe o compose nomear os volumes pelo projeto.
- O gitleaks (e outras ferramentas que leem `.git`) não funciona dentro do worktree, porque lá o `.git` é um arquivo. Rode na pasta principal.
- Worktree `locked` está em uso por uma sessão do Claude Code. Espere ela terminar. `git worktree unlock` só se a sessão já morreu.
- Porta nova em `worktree.ports` depois do `wt new` (um serviço que a feature acrescentou): `wt sync`. Nunca edite o env do worktree à mão.
- Para parar o dev: `wt stop` (ou `wt stop <nº>` do checkout principal, para o dev que um subagente esqueceu) ou o PID que você subiu. O `wt stop` e o `wt ls` avisam quando um dev do worktree ouve uma porta do checkout principal: ele subiu sem o env do worktree. Nunca `pkill`/`killall` por nome: o padrão (`turbo run dev`, `next dev`) casa o dev de todos os worktrees, e o guard pede confirmação.
- Nunca use `--force` no `wt rm` ou no `git worktree remove` sem o OK do usuário de que o trabalho pode ser descartado.

## Regras

- Um agente ou uma tarefa por worktree. Nunca dois agentes editando a mesma pasta.
- Worktree de trabalho é sempre irmão do repo, nunca dentro dele.

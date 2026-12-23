# Forge: GitHub

O harness só suporta **GitHub** (`github.com` e GitHub Enterprise em `*.ghe.com`). Commands e skills chamam **só** o `forge`, que usa o `gh api` (REST) por baixo. Remote em outro host faz o `forge`, o `harness ci` e o `harness deps` falharem com `forge não suportado: <host>; o harness só suporta GitHub`.

| Operação | `forge` | Por baixo |
| --- | --- | --- |
| Contexto | `forge info` | `gh api repos/{r}` (nome canônico: resolve owner renomeado) |
| Começar a issue | `forge start N --type T [--worktree\|--hotfix\|--epic E]` | confere a issue, `git fetch` da base, `switch -c` (ou `wt new`), `gh issue develop`, `push -u` |
| Criar issue | `forge issue create --title … --body-file -` | `gh api POST repos/{r}/issues` (assignee = usuário do `gh`) + board (Projects) se configurado |
| Ver issue | `forge issue view N` | `gh api` da issue e dos comentários (paginados) |
| Listar issues | `forge issue list [--state] [--label] [--assignee] [--search T]` | `gh api repos/{r}/issues` (paginado, sem os PRs; `--search` filtra título e corpo no cliente) |
| Criar sub-issue (épico) | `forge issue create --title … --body-file - --parent N` | criação acima + `gh api POST repos/{r}/issues/N/sub_issues`. Vínculo recusado: a issue sai no stdout, o stderr traz o motivo e o comando para ligar, e o exit é 3 (não recrie a issue; não confundir com o 3 do `ci wait`) |
| Ligar sub-issue existente | `forge issue link N --parent P` | `gh api repos/{r}/issues/N` (id e pai atual) + `POST repos/{r}/issues/P/sub_issues -F sub_issue_id=<id>`. Já é sub-issue de P: exit 0 sem POST. Com outro pai, a API recusa e o exit é 1 com o motivo (o pai não é trocado) |
| Issue em outro repo | `forge issue create\|view\|list\|comment\|edit\|link … --repo owner/repo [--label L1,L2]` | as rotas acima em `repos/{owner/repo}`; sem o board nem o assignee do projeto (só `--assignee` explícito). O guard pede confirmação para `create`, `comment`, `edit` e `link` em repo diferente do atual |
| Repo do harness | `forge harness-repo [--plugin flow]` | sem `gh`: lê `enabledPlugins` (`flow@<marketplace>`) e `extraKnownMarketplaces` do `.claude/settings.json` (o `settings.local.json` sobrepõe). Overlay ou fork que publica o plugin muda o destino; sem marketplace declarado, erro |
| Comentar issue | `forge issue comment N (--body … \| --body-file -)` | `gh api POST repos/{r}/issues/N/comments` |
| Editar issue (título e/ou corpo) | `forge issue edit N [--title …] [--body … \| --body-file -]` | `gh api PATCH repos/{r}/issues/N` |
| Fechar issue | `forge issue close N [--comment] [--reason completed\|not-planned]` | `gh api PATCH repos/{r}/issues/N` com `state_reason` (padrão `completed`); o comentário vai antes |
| Reabrir issue | `forge issue reopen N [--comment]` | `gh api PATCH repos/{r}/issues/N` com `state: open`; o comentário vai depois |
| Ligar branch à issue | `forge branch-link N branch base` | `gh issue develop` (aparece em "Development"; GraphQL: sem ele, ignora com aviso) |
| Criar PR | `forge pr create --base … --title … --body-file - [--skip-checks "motivo"]` | pré-checagem (gates verde no SHA, branch no remoto e em dia com a base, título Conventional, `Closes #<issue>`) + `gh api POST repos/{r}/pulls` + assignee (`POST …/issues/N/assignees`, falha só avisa) + board se configurado |
| Pós-merge | `forge pr finish N [--close-body]` | volta à base com `pull --ff-only`, `wt rm`, `branch -d`, fecha issues pelas regras de `source`, atualiza o PR de release |
| Listar PRs | `forge pr list [--author] [--base] [--state]` | `gh api repos/{r}/pulls` (paginado; `--author` filtra no cliente) |
| Fechar PR | `forge pr close N [--comment]` | `gh api PATCH repos/{r}/pulls/N` |
| Ver PR | `forge pr view [N]` | `gh api repos/{r}/pulls/N` (pela branch: `pulls?head=owner:branch`) |
| Issues que o PR fecha | `forge pr refs N` | branch + linhas `Closes #N` |
| Editar descrição | `forge pr edit-body N --body-file -` | `gh api PATCH` (o `gh pr edit` falha com Projects clássico) |
| Mesclar | `forge pr merge N [--method]` | `gh api PUT repos/{r}/pulls/N/merge` + `DELETE git/refs/heads/<head>` (só branch do próprio repo; a branch local fica para o `/flow:merge`). Remoção recusada (proxy, permissão) ou branch de fork: exit 0 e `; branch remota <b> mantida (<motivo>)` no stdout |
| Status da CI | `forge ci status [N]` | check runs e status do commit de cabeça (`commits/{sha}/check-runs` e `/status`) + runs do Actions do commit (nome do workflow) |
| Esperar CI | `forge ci wait [N]` | polling |
| CI de um commit ou branch | `forge ci wait --ref <sha\|branch> [--workflow release.yml]` | `gh run list --commit` + `gh run watch` |
| Ver release | `forge release view <tag>` | `gh release view` |
| Log da falha | `forge ci logs RUN` | `gh run view --log-failed` |
| Reexecutar | `forge ci rerun RUN` | `gh run rerun --failed` |
| Acompanhar release | `forge release watch [SHA] [--workflow W]` | `gh run list --workflow` no commit da produção, polling, última tag |
| Sincronizar integração | `forge release sync` | `git rev-list --left-right --count` + PR de sincronização (`in-sync`, `behind`, `diverged`) |
| Board | `forge board add URL` | `gh project item-add` (GraphQL: sem ele, pula com aviso e não falha a criação) |

**Número da branch = issue resolvida.** A branch `{type}/{issue}` diz que o PR resolve aquela issue, por dois caminhos: o `forge pr refs` lista o número da branch (`source: branch`) e o `/flow:merge` fecha essa issue; e o `forge branch-link` liga a branch à issue em "Development", e o GitHub fecha a issue ligada quando um PR dessa branch é mesclado na branch padrão, seja qual for o corpo do PR (um `Refs #N` não impede). Por isso, trabalho que só referencia uma issue (a spec ou outro documento de uma feature que segue aberta) ganha **issue própria**, com `Parte de #N` no corpo, e a branch leva o número dela. Fechou por engano: `forge issue reopen N --comment "…"`.

Status normalizados: `success`, `failure`, `pending`, `cancelled` e `skipped`. O `ci wait` sai com 0 (verde), 1 (falhou), 3 (nenhuma CI disparada) ou 4 (só falhas de infraestrutura: job recusado por cota ou cobrança do Actions, ou workflow em `startup_failure`; o check sai com `cause: billing | startup_failure` no `--json`). O diagnóstico só consulta o GitHub quando a CI falha ou não aparece (uma anotação por run, mais os runs do commit em `actions/runs?head_sha=`). Workflow que nem começou não tem check no PR: sem nenhum outro check, o exit 4 vem depois do prazo `--appear`. Check `cancelled` não impede o exit 4 quando as falhas são todas de infraestrutura.

Leituras (`issue view`/`list`, `pr view`/`list`, `ci status`/`wait`) tentam de novo quando o erro do `gh` é de rede ou do GitHub (timeout, conexão, HTTP 5xx, rate limit secundário): 5 s, 15 s e 45 s, ajustável por `FORGE_RETRY_DELAYS`. Autenticação e 404 falham na hora. Escritas (`create`, `comment`, `merge`, `close`, `reopen`) **não** se repetem, para não duplicar o efeito.

## Sem GraphQL

Os subcomandos `gh issue …`, `gh pr …`, `gh repo view` e `gh run … --json` usam GraphQL, que alguns ambientes recusam (as sessões na nuvem do Claude Code respondem `HTTP 403: GitHub GraphQL is not available`). Por isso o `forge` fala com o GitHub pela API REST (`gh api repos/…`). Só duas operações existem apenas em GraphQL e, sem ele, viram aviso em vez de erro:

- **Board** (Projects v2): `forge issue create` e `forge pr create` avisam `board pulado` em stderr e saem 0; `forge board add` diz `ignorado`.
- **`forge branch-link`** (`gh issue develop`): diz `ignorado` e a branch segue só no git. O `Closes #N` do PR liga a issue do mesmo jeito.

O `ci wait` faz três chamadas por volta (cabeça do PR, check runs e status). Os runs do Actions do commit só são relidos quando aparece run novo ou, a cada 4 voltas, quando há job pendente.

## Autenticação

`gh auth login`. O `forge` usa o que o `gh` usar (inclusive Enterprise). Nunca exporte o token na linha de comando (`gh auth token`): o hook `guard` pede confirmação.

## Diferenças que já causaram bug

- **Checks externos** (ex.: GitGuardian) aparecem nos checks do commit mesmo em PR com `paths-ignore` ou `[skip ci]`, e costumam terminar antes de os workflows aparecerem. O `ci wait` só considera a CI pronta quando há check com `runId` (workflow do Actions); sem isso, sai com 3 depois do prazo `--appear`.
- **`gh pr edit --body`** falha em repo com Projects clássico. O `forge pr edit-body` usa a API REST.
- **Auto-close de issue** (`Closes #N`) só dispara quando o PR entra na branch padrão. Sub-PR de épico não fecha a issue sozinha.
- **Workflow de release** que roda por push na produção não aparece no `forge ci status N` (que lê os checks do PR): acompanhe o run do commit de merge com `forge release watch --pr N` ou, para outro workflow, `forge ci wait --ref <merge commit> --workflow <release.yml>`. O `--workflow` aceita o arquivo ou o nome do workflow. Com `--ref <branch>`, cada volta lê a cabeça atual da branch: para esperar um commit específico, passe o SHA.

## MCP

O MCP oficial do GitHub (`mcp__github__*`) continua útil para leitura e busca. Para o fluxo, prefira o `forge`: ele aplica o assignee, o board e a normalização de status do harness.

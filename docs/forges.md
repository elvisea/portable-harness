# Forge: GitHub

O harness só suporta **GitHub** (`github.com` e GitHub Enterprise em `*.ghe.com`). Commands e skills chamam **só** o `forge`, que usa o `gh` por baixo. Remote em outro host faz o `forge`, o `harness ci` e o `harness deps` falharem com `forge não suportado: <host>; o harness só suporta GitHub`.

| Operação | `forge` | Por baixo |
| --- | --- | --- |
| Contexto | `forge info` | `gh repo view` (nome canônico: resolve owner renomeado) |
| Começar a issue | `forge start N --type T [--worktree\|--hotfix\|--epic E]` | confere a issue, `git fetch` da base, `switch -c` (ou `wt new`), `gh issue develop`, `push -u` |
| Criar issue | `forge issue create --title … --body-file -` | `gh issue create --assignee @me` + board (Projects) se configurado |
| Ver issue | `forge issue view N` | `gh api` da issue e dos comentários (paginados) |
| Listar issues | `forge issue list [--state] [--label] [--assignee]` | `gh issue list --json` |
| Criar sub-issue (épico) | `forge issue create --title … --body-file - --parent N` | criação acima + `gh api POST repos/{r}/issues/N/sub_issues` (falha no vínculo só avisa) |
| Comentar issue | `forge issue comment N (--body … \| --body-file -)` | `gh issue comment --body-file -` |
| Fechar issue | `forge issue close N [--comment] [--reason completed\|not-planned]` | `gh issue close --reason` (padrão `completed`) |
| Ligar branch à issue | `forge branch-link N branch base` | `gh issue develop` (aparece em "Development") |
| Criar PR | `forge pr create --base … --title … --body-file - [--skip-checks "motivo"]` | pré-checagem (gates verde no SHA, branch no remoto e em dia com a base, título Conventional, `Closes #<issue>`) + `gh pr create` + board se configurado |
| Pós-merge | `forge pr finish N [--close-body]` | volta à base com `pull --ff-only`, `wt rm`, `branch -d`, fecha issues pelas regras de `source`, atualiza o PR de release |
| Listar PRs | `forge pr list [--author] [--base] [--state]` | `gh pr list --json` |
| Fechar PR | `forge pr close N [--comment]` | `gh pr close` |
| Ver PR | `forge pr view [N]` | `gh pr view --json …` |
| Issues que o PR fecha | `forge pr refs N` | branch + linhas `Closes #N` |
| Editar descrição | `forge pr edit-body N --body-file -` | `gh api PATCH` (o `gh pr edit` falha com Projects clássico) |
| Mesclar | `forge pr merge N [--method]` | `gh pr merge --merge --delete-branch` |
| Status da CI | `forge ci status [N]` | `statusCheckRollup` do PR (checks e status externos) |
| Esperar CI | `forge ci wait [N]` | polling |
| Log da falha | `forge ci logs RUN` | `gh run view --log-failed` |
| Reexecutar | `forge ci rerun RUN` | `gh run rerun --failed` |
| Acompanhar release | `forge release watch [SHA] [--workflow W]` | `gh run list --workflow` no commit da produção, polling, última tag |
| Sincronizar integração | `forge release sync` | `git rev-list --left-right --count` + PR de sincronização (`in-sync`, `behind`, `diverged`) |
| Board | `forge board add URL` | `gh project item-add` |

Status normalizados: `success`, `failure`, `pending`, `cancelled` e `skipped`. O `ci wait` sai com 0 (verde), 1 (falhou), 3 (nenhuma CI disparada) ou 4 (só falhas de infraestrutura: job recusado por cota ou cobrança do Actions, ou workflow em `startup_failure`; o check sai com `cause: billing | startup_failure` no `--json`). O diagnóstico só consulta o GitHub quando a CI falha ou não aparece (uma anotação por run, mais o `gh run list --commit`; gh sem essa flag só avisa e o `startup_failure` fica como "sem CI"). Workflow que nem começou não tem check no PR: sem nenhum outro check, o exit 4 vem depois do prazo `--appear`. Check `cancelled` não impede o exit 4 quando as falhas são todas de infraestrutura.

Leituras (`issue view`/`list`, `pr view`/`list`, `ci status`/`wait`) tentam de novo quando o erro do `gh` é de rede ou do GitHub (timeout, conexão, HTTP 5xx, rate limit secundário): 5 s, 15 s e 45 s, ajustável por `FORGE_RETRY_DELAYS`. Autenticação e 404 falham na hora. Escritas (`create`, `merge`, `close`) **não** se repetem, para não duplicar o efeito.

## Autenticação

`gh auth login`. O `forge` usa o que o `gh` usar (inclusive Enterprise). Nunca exporte o token na linha de comando (`gh auth token`): o hook `guard` pede confirmação.

## Diferenças que já causaram bug

- **Checks externos** (ex.: GitGuardian) aparecem no `statusCheckRollup` mesmo em PR com `paths-ignore` ou `[skip ci]`, e costumam terminar antes de os workflows aparecerem. O `ci wait` só considera a CI pronta quando há check com `runId` (workflow do Actions); sem isso, sai com 3 depois do prazo `--appear`.
- **`gh pr edit --body`** falha em repo com Projects clássico. O `forge pr edit-body` usa a API REST.
- **Auto-close de issue** (`Closes #N`) só dispara quando o PR entra na branch padrão. Sub-PR de épico não fecha a issue sozinha.
- **Workflow de release** que roda por push na produção não aparece no `forge ci status` (que lê os checks do PR): acompanhe o run do commit de merge com `gh run list`/`gh run watch`.

## MCP

O MCP oficial do GitHub (`mcp__github__*`) continua útil para leitura e busca. Para o fluxo, prefira o `forge`: ele aplica o assignee, o board e a normalização de status do harness.

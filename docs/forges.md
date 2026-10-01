# Forges: GitHub × Gitea

Commands e skills chamam **só** o `forge`. O driver é escolhido pelo host do remote: `github.com` → GitHub, qualquer outro host → Gitea. Também dá para forçar com `forge` no `.harness/config.json`.

| Operação | `forge` | GitHub (driver) | Gitea (driver) |
| --- | --- | --- | --- |
| Contexto | `forge info` | `gh repo view` | `GET /repos/{o}/{r}` (nome canônico: resolve owner renomeado) |
| Criar issue | `forge issue create --title … --body-file -` | `gh issue create --assignee @me` | `POST /issues` (assignee = usuário do token) |
| Fechar issue | `forge issue close N [--comment]` | `gh issue close --reason completed` | `POST /comments` + `PATCH /issues/N {state: closed}` |
| Ligar branch à issue | `forge branch-link N branch base` | `gh issue develop` | não existe (no-op; vínculo é `Closes #N`) |
| Criar PR | `forge pr create --base … --title … --body-file -` | `gh pr create` + board (Projects) se configurado | `POST /pulls` |
| Listar PRs | `forge pr list [--author] [--base] [--state]` | `gh pr list --json` | `GET /pulls` + filtro por `user.login`/base |
| Fechar PR | `forge pr close N [--comment]` | `gh pr close` | comentário + `PATCH /pulls/N {state: closed}` |
| Ver PR | `forge pr view [N]` | `gh pr view --json …` | `GET /pulls/N` |
| Issues que o PR fecha | `forge pr refs N` | branch + linhas `Closes #N` | idem |
| Editar descrição | `forge pr edit-body N --body-file -` | `gh api PATCH` (o `gh pr edit` falha com Projects clássico) | `PATCH /pulls/N` |
| Mesclar | `forge pr merge N [--method]` | `gh pr merge --merge --delete-branch` | `POST /pulls/N/merge {Do, delete_branch_after_merge}` |
| Status da CI | `forge ci status [N]` | `statusCheckRollup` do PR (checks e status externos) | `GET /actions/runs` filtrado pelo **SHA do head** |
| Esperar CI | `forge ci wait [N]` | polling | polling |
| Log da falha | `forge ci logs RUN` | `gh run view --log-failed` | `GET /actions/runs/{id}/jobs` → `GET /actions/jobs/{job}/logs` |
| Reexecutar | `forge ci rerun RUN` | `gh run rerun --failed` | `POST /actions/runs/{id}/rerun`; se recusado, sugere commit vazio (com OK) |
| Board | `forge board add URL` | `gh project item-add` | não existe (no-op) |

Status normalizados: `success`, `failure`, `pending`, `cancelled` e `skipped`. O `ci wait` sai com 0 (verde), 1 (falhou) ou 3 (nenhuma CI disparada).

## Autenticação

- **GitHub:** `gh auth login`. O `forge` usa o que o `gh` usar (inclusive Enterprise).
- **Gitea:** `GITEA_TOKEN` no ambiente ou, como fallback, o login do `tea` cujo `url` bate com o host (`~/.config/tea/config.yml`). O `tea` é opcional, porque o `forge` fala com a API direto.

## Diferenças que já causaram bug (Gitea 1.25)

- **Runs de PR vêm com `head_branch: null`** e `path: "ci.yml@refs/pull/N/head"`. Filtrar por branch não acha nada, por isso o casamento é pelo `head_sha`.
- **O id do job ≠ o id do run.** `jobs/{run_id}/logs` devolve o log errado ou 404. Siga sempre `runs/{id}/jobs`, depois `jobs/{job_id}/logs`.
- **`/actions/tasks`** (legado) usa `status: success|failure|running|waiting`, enquanto `/actions/runs` usa `status: completed` + `conclusion`, como o GitHub. O `forge` aceita os dois.
- **`/actions/runs` ignora `limit`** em algumas versões e devolve tudo. O `forge` pagina e para quando passa do SHA.
- **Cloudflare na frente do Gitea:** User-Agent de bibliotecas (ex.: Python `urllib`) leva 403 com code 1010. O `forge` envia um UA próprio.
- **`GITHUB_SERVER_URL` no runner aponta para o Gitea.** Por isso:
  - `uses: org/action@ref` **sem host** resolve contra o Gitea e falha. Use a URL absoluta: `uses: https://github.com/org/action@ref`.
  - Dependência `github:owner/repo` no `package.json` também resolve contra o Gitea (404). Use `git+https://github.com/...`.
  - Actions que clonam do GitHub com o token do runner (ex.: `aquasecurity/setup-trivy`) falham com `git exit 128`. Prefira instalar por binário com checksum.
- **O `GITHUB_TOKEN` automático não autentica no registry do Gitea.** Use um PAT em `secrets.REGISTRY_TOKEN`.
- **Labels** exigem IDs numéricos na API. O harness não usa labels.
- **Mirror:** pull-mirror (GitHub → Gitea) não dispara Actions no Gitea. Push-mirror (Gitea → GitHub) é só backup: não abra PR nem acompanhe CI no espelho.

## MCP

- GitHub: o MCP oficial (`mcp__github__*`) continua útil para leitura e busca. Para o fluxo, prefira o `forge`, que funciona igual nos dois forges.
- Gitea: existe o MCP oficial (`gitea-mcp`), opcional. O harness não depende dele.

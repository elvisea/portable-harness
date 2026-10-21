# Release: semantic-release, GHCR e deploy

`harness release` gera a release de um projeto do mesmo jeito que `harness ci` gera o CI: um
arquivo igual em todos os repos, com o que varia vindo de `.harness/config.json`. Nasceu da
comparação de sete `release.yml` escritos à mão que divergiam em token, preset, pin de actions,
tratamento de erro e tag `latest`, sem ninguém ter decidido nada disso.

```bash
harness release          # mostra o plano
harness release --yes    # escreve .github/workflows/release.yml e .releaserc.json
```

## O que acontece num release

1. PR da integração (`develop`) para a produção (`main`), mesclado com OK no chat (`/flow:merge`).
2. O push na produção dispara o `release.yml`. O **semantic-release** lê os commits (Conventional
   Commits), define a versão, cria a tag `vX.Y.Z`, a release no GitHub e o `CHANGELOG.md`, e faz
   o commit `chore(release): X.Y.Z [skip ci]` com o bump do `package.json`.
3. Se saiu versão nova, o job `image` publica `ghcr.io/<owner>/<imagem>:X.Y.Z`, uma por imagem
   declarada (matrix). Sem `latest`: quem consome fixa a versão exata.
4. Com `release.deploy.target: "homelab"`, o job `deploy` chama o workflow reutilizável
   `deploy-homelab.yml` do repo `elvisea/homelab` (ADR-013) com `serviço=X.Y.Z` e os secrets do
   repo, que viram o `.env` da app no host. O host troca a versão, espera `healthy` e commita o
   bump no repo dele; se não ficar healthy, volta a versão anterior e o job falha.
5. Com `branches.integration`, o job `sync` abre o PR `production → integration`, que leva o commit de
   release de volta à integração. Com `release.syncAutoMerge: true` e a integração só atrás, ele mescla
   sozinho. Se a integração tem commits próprios, deixa o PR com um comentário (precisa de CI e
   validação). O `/flow:merge` confere e conclui o que ficou aberto.

   O PR aberto pelo `GITHUB_TOKEN` não dispara CI, o que aqui é o desejado (o conteúdo é o da release). O repo precisa
   liberar **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**;
   sem isso, o job termina com aviso, e o PR é aberto à mão. Com a integração protegida por checks
   obrigatórios, o PR do token não roda CI: feche e reabra o PR para disparar, ou mescle pelo `/flow:merge`.

Ninguém cria tag à mão. `feat:` sobe minor, `fix:` sobe patch, `feat!:`/`BREAKING CHANGE` sobe major.

## Configuração

Tudo opcional. Sem nada, uma imagem com o nome do repo, Dockerfile na raiz e sem deploy.

```json
"release": {
  "images": [
    { "name": "lumen-app" },
    { "name": "lumen-voice", "context": "services/voice" }
  ],
  "deploy": { "target": "homelab", "services": { "lumen-app": "lumen-app" } }
}
```

| Chave | Padrão | O que é |
| --- | --- | --- |
| `images[].name` | nome do repo | imagem em `ghcr.io/<owner>/<name>` |
| `images[].context` | `.` | pasta do build |
| `images[].dockerfile` | `<context>/Dockerfile` | caminho do Dockerfile |
| `images[].target` | último stage | `--target` do build (ex.: `runner`) |
| `deploy.target` | sem deploy | só `homelab` |
| `deploy.repo` | `elvisea/homelab` | repo do workflow reutilizável |
| `deploy.services` | nome da imagem com `.` → `-` | imagem → serviço no homelab (`elvisea.dev` → `elvisea-dev`) |
| `deploy.sendEnv` | `true` | os secrets deste repo viram o `.env` da app no host |
| `sync` | `true` (com `branches.integration`) | job que abre o PR produção → integração depois da release |
| `syncAutoMerge` | `false` | o job mescla o PR quando a integração só está atrás. Desligado por causa do `merge.approval`; o dono liga por repo |

Com `release` na config, o bloco do `AGENTS.md` ganha a linha **Release** no próximo `harness sync`.

## Decisões fixadas no gerador

| Decisão | Por quê |
| --- | --- |
| `GITHUB_TOKEN`, sem PAT | nada para rotacionar; o commit `chore(release)` não dispara outros workflows |
| preset `conventionalcommits` | o preset padrão (angular) ignora `feat!:` e erra a major |
| bump do `package.json` (`@semantic-release/npm` com `npmPublish: false`) | a versão do repo acompanha a tag |
| sem `latest` | nada consome; o homelab fixa a versão exata (ADR-007) |
| só `build` antes da tag | build quebrado não vira tag sem imagem; os gates já rodaram no PR. Recebe o `ci.qualityEnv` (variáveis que o build valida, como a `API_URL` do Next) |
| semantic-release e plugins via `npx -p …@major` | não arrastam o `npm` e deps vulneráveis para a árvore do CI; majors em `cli/lib/actions.mjs` |
| actions pinadas por SHA | tabela única em `cli/lib/actions.mjs`, usada também pelo `harness ci` |
| runner de `vars.CI_RUNNER`, senão `ubuntu-latest` | o mesmo do `harness ci`; o self-hosted precisa de Docker (build da imagem) e do `gh` (job `sync`, que sem ele só avisa) |
| cache do build `type=gha` | best-effort: no self-hosted funciona pelo runtime do Actions, mas pode ser lento; sem cache, o build só demora mais |
| `provenance: false` | imagem de um manifesto só, sem entradas `unknown/unknown` no GHCR |
| crash do semantic-release = job vermelho | o `| tee` sozinho engolia o erro e o job ficava verde como "sem release" |

Desvio de um repo vai para a config. Se a config não cobre, o repo fica fora do gerador com o
`release.yml` dele (é o caso do deploy em VPS, abaixo). Arquivo gerado não se edita à mão:
`harness release --yes` o reescreve.

## Pins e Dependabot

As actions saem pinadas por SHA com a versão no comentário (`# v7.0.1`). O Dependabot de cada repo
(`harness deps`) bumpa esses pins normalmente. Regenerar nunca volta um pin para versão menor que a do
arquivo atual. Para subir a tabela do harness: `gh api repos/<action>/commits/<tag> --jq .sha`.

## Adotando num repo que já tem release

- Apague o que o gerador substitui: tag `vX.Y.Z` à mão, job que valida a tag, `workflow_dispatch`
  com tag, PAT de release, `semantic-release` nas devDependencies.
- Sem tag semver no repo, a primeira versão é **1.0.0**. Para começar em 0.x, crie `v0.1.0` num
  commit anterior antes do primeiro release. Com tags 0.x existentes, o semantic-release continua delas.
- No homelab, o compose passa a fixar `X.Y.Z` no lugar de SHA ou tag antiga no primeiro deploy.
- `qa:release-check` lê o `.releaserc.json` gerado e simula a versão antes do OK da release.

## Fora de escopo

**Deploy em VPS.** O deploy do stayclose-api são composite actions e um workflow dentro do próprio
repo, com os secrets de conexão SSH. Gerar isso é grande e repetiria código em cada repo. O caminho é
o mesmo que o homelab seguiu: um `deploy-vps.yml` reutilizável num repo central; depois o gerador só
aponta para ele. Até lá o stayclose fica com o `release.yml` dele.

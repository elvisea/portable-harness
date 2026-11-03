# Workflow por app

Um arquivo por app (`.github/workflows/<app>.yml`). Modelo da API; o do front muda o nome, os `paths`, o filtro e os `build-args`.

```yaml
name: API

on:
  push:
    branches: [main]
    paths: &paths
      - "apps/api/**"
      - "packages/shared/**"        # cada pacote interno que o app usa
      - "pnpm-lock.yaml"
      - "pnpm-workspace.yaml"
      - "turbo.json"
      - "tsconfig.base.json"
      - "biome.json"
      - "deploy/**"
      - ".github/workflows/api.yml"
  pull_request:
    paths: *paths
  workflow_dispatch:

permissions:
  contents: read

env:
  IMAGE: ghcr.io/${{ github.repository }}-api   # repo em minúsculas (exigência do GHCR)
  APP_DIR: /opt/${{ github.event.repository.name }}

jobs:
  quality:
    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}
    concurrency: { group: api-quality-${{ github.ref }}, cancel-in-progress: true }
    steps:
      - uses: actions/checkout@<sha> # vX
      - uses: biomejs/setup-biome@<sha> # vX — versão lida do lockfile
      - run: biome ci --error-on-warnings apps/api packages/shared

  gates:
    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}
    concurrency: { group: api-gates-${{ github.ref }}, cancel-in-progress: true }
    steps:
      - uses: actions/checkout@<sha> # vX
      - uses: pnpm/action-setup@<sha> # vX — versão do packageManager
      - uses: actions/setup-node@<sha> # vX
        with:
          node-version-file: .nvmrc
          cache: ${{ vars.CI_RUNNER == '' && 'pnpm' || '' }}   # no self-hosted, sem cache do setup-node
          package-manager-cache: ${{ vars.CI_RUNNER == '' }}
      - run: pnpm install --frozen-lockfile
      - run: pnpm audit --prod --audit-level high
      - run: pnpm turbo run typecheck test build --filter=api...

  deploy:
    needs: [quality, gates]
    if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'
    runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}
    environment: production
    concurrency: { group: api-deploy, cancel-in-progress: false }
    permissions: { contents: read, packages: write }
    steps:
      - uses: actions/checkout@<sha> # vX
      - uses: docker/setup-buildx-action@<sha> # vX
      - uses: docker/login-action@<sha> # vX
        with: { registry: ghcr.io, username: "${{ github.actor }}", password: "${{ secrets.GITHUB_TOKEN }}" }
      - uses: docker/build-push-action@<sha> # vX
        with:
          context: .
          file: apps/api/Dockerfile
          push: true
          provenance: false
          tags: ${{ env.IMAGE }}:${{ github.sha }}
          cache-from: type=gha,scope=api
          cache-to: type=gha,mode=max,scope=api
      - name: Copiar deploy/ para o servidor
        uses: appleboy/scp-action@<sha> # vX
        with:
          host: ${{ secrets.VPS_HOST }}
          username: ${{ secrets.VPS_USER }}
          key: ${{ secrets.VPS_SSH_KEY }}
          source: "deploy/*"
          target: ${{ env.APP_DIR }}
          strip_components: 1
      - name: Publicar
        uses: appleboy/ssh-action@<sha> # vX
        env: { TAG: "${{ github.sha }}", APP_DIR: "${{ env.APP_DIR }}" }
        with:
          host: ${{ secrets.VPS_HOST }}
          username: ${{ secrets.VPS_USER }}
          key: ${{ secrets.VPS_SSH_KEY }}
          envs: TAG,APP_DIR
          script: cd "$APP_DIR" && sh ./deploy.sh api "$TAG"
```

O `--filter=api...` usa o **nome** do pacote. Com nome em escopo (`@escopo/api`), use `--filter=@escopo/api...` ou o caminho, `--filter=./apps/api...`.

## Decisões

| Decisão | Por quê |
| --- | --- |
| `paths` com a config da raiz | mudar `turbo.json`, `biome.json` ou o lockfile pode quebrar o app sem tocar nele |
| âncora YAML (`&paths`/`*paths`) | push e PR com a mesma lista; o GitHub aceita âncoras. Se o editor ou ferramenta do projeto não aceitar, repita a lista |
| `concurrency` por job | checagens cancelam a execução anterior; o deploy nunca é cancelado no meio |
| `runs-on: ${{ vars.CI_RUNNER \|\| 'ubuntu-latest' }}` em todo job | com a variável de repo `CI_RUNNER` (label do runner self-hosted, que precisa de Docker para o build e as actions `appleboy/*`), nada gasta minutos do Actions; sem ela, o hospedado. Mesmo padrão do `harness ci`. No self-hosted o cache `type=gha` do build é best-effort: sem ele, o build só demora mais |
| `environment: production` | secrets do servidor só neste job; aprovação manual opcional nas configurações do ambiente |
| tag = SHA, `provenance: false` | imagem imutável e um manifesto só no GHCR |
| `pnpm audit --prod` | só o que vai para a imagem; as dev ficam com o Dependabot |
| `node-version-file: .nvmrc` | mesma versão do Node no dev, no CI e no Dockerfile |

## Actions pinadas

Use o SHA do commit da versão, com a versão em comentário, como o `harness ci` faz. A tabela em `cli/lib/actions.mjs` do agent-harness cobre as actions do `harness ci` (checkout, setup-node, pnpm, docker); as outras (setup-biome, scp-action, ssh-action) se pinam pelo SHA da tag da release, conferido no GitHub. O Dependabot (`package-ecosystem: github-actions`) atualiza os pins. Pin por tag (`@v6`) quebra em casos conhecidos (o `pnpm/action-setup` em runner self-hosted) e é vetor de supply chain.

## `--affected` em vez de `paths`

Um workflow só, com `turbo run … --affected`, também funciona: ele roda o que mudou desde a `main` (precisa de `fetch-depth: 0`). Workflow por app ganha quando os apps têm deploys diferentes (imagem, servidor, segredos); `--affected` ganha quando são muitos pacotes com um deploy só.

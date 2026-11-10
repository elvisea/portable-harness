---
name: deploy
description: Build e deploy dos apps de um monorepo — uma imagem Docker por app construída a partir da raiz (pnpm deploy para a API Node, output standalone para o Next), um workflow por app disparado só pelos caminhos dele, imagem marcada com versão (sem latest), deploy em VPS com Docker Compose e proxy reverso, healthcheck e volta automática para a versão anterior. Use quando pedirem "dockerfile da api no monorepo", "o deploy do web roda quando só mudei a api", "deploy na VPS", "como versionar as imagens", "rollback do deploy", "a imagem não acha o pacote shared", ou ao mexer em Dockerfile, compose ou workflow de deploy de um app do monorepo. NÃO use para Docker standalone ou healthcheck de um app Next fora de monorepo (use stack:nextjs), para revisar segurança da infraestrutura (use /infra:review), para o release.yml gerado de repo com um pacote só (use harness release) nem para o CI de gates de repo sem monorepo (use harness ci).
argument-hint: "[app] [tópico: dockerfile | ci | vps | rollback]"
---

# Deploy de apps do monorepo

Cada app é publicado sozinho: imagem própria, workflow próprio, versão própria. Os exemplos usam GHCR, GitHub Actions e Caddy; registry, proxy, domínios e servidor vêm do projeto (`AGENTS.md`, `.env` do servidor). Um commit que só mexe no `web` não reconstrói nem reinicia a `api`. Regras do projeto (`AGENTS.md`, ADR) vencem.

## 1. Imagem por app

- Build **a partir da raiz** (`docker build -f apps/<app>/Dockerfile .`): o app precisa do lockfile e dos pacotes internos.
- Multi-stage: instala com o lockfile congelado, compila o app e as dependências dele (`turbo run build --filter=<app>...`) e copia para a imagem final **só** o que roda.
  - **API Node (Nest):** `pnpm --filter <app> deploy --prod /out` gera a pasta com o `dist/` do app e só as dependências de produção, com os pacotes internos já compilados.
  - **Next:** `output: "standalone"` e `outputFileTracingRoot` na raiz do monorepo; copie `.next/static` e `public/` para dentro do standalone (ele não traz).
- Imagem final: `node:<major>-alpine`, `NODE_ENV=production`, usuário não-root, `HEALTHCHECK` com `127.0.0.1` (nunca `localhost`), sem segredo.
- `.dockerignore` na raiz exclui `node_modules`, saídas de build, `.git` e `.env*`.
- `NEXT_PUBLIC_*` entra no **build** (`ARG`), não no runtime.

Dockerfiles completos e os erros comuns: [references/dockerfile.md](references/dockerfile.md).

## 2. Workflow por app

- `on.push.paths`: o app, os pacotes que ele usa, o lockfile, a config da raiz que afeta o build e o próprio workflow. Pacote compartilhado dispara os dois apps; isso é o esperado.
- Jobs: um `verify` só, do mais barato ao mais caro (`biome ci --error-on-warnings` no app → audit → `turbo run typecheck test build --filter=<app>...` → e2e, se houver); imagem e deploy só se ele passar e só na branch de produção. Jobs de checagem separados viram fila com poucos runners ([ADR 0007](../../../../docs/adr/0007-ci-em-um-job.md)).
- Runner: todos os jobs em `${{ vars.CI_RUNNER || 'ubuntu-latest' }}`. Com a variável de repo `CI_RUNNER`, rodam no runner self-hosted (que precisa de Docker para a imagem e as actions de deploy) sem gastar minutos do Actions; sem ela, no hospedado.
- `concurrency` do workflow cancela a execução anterior do PR e da integração, nunca a da produção; o deploy tem grupo próprio **sem** cancelamento (`cancel-in-progress: false`): cancelar no meio deixa o servidor numa versão pela metade.
- Actions pinadas por SHA, com a versão em comentário. A tabela do harness (`cli/lib/actions.mjs`) cobre as que o `harness ci` usa; as demais (scp/ssh) se pinam pelo SHA da release, conferido no GitHub. Dependabot de `github-actions` mantém os pins.

Modelo completo: [references/ci.md](references/ci.md).

## 3. Versão da imagem

- Tag **imutável** por publicação: o SHA do commit (`ghcr.io/<dono>/<repo>-<app>:<sha>`), ou a versão do semantic-release quando o projeto o usa.
- **Sem `latest`** no deploy: o servidor fixa a tag exata. É o que torna o rollback possível e o que diz qual código está no ar.
- Nomes derivados do repositório (`${{ github.repository }}`, em minúsculas): projeto criado de template não precisa editar o workflow.

## 4. VPS

- `deploy/` versionado no repo: `docker-compose.yml`, configuração do proxy (Caddy emite HTTPS sozinho) e o `deploy.sh`. O workflow copia a pasta e chama o script por SSH.
- O compose lê a tag de cada app de variável (`${API_TAG:-nenhuma}`), gravada no `.env` do servidor pelo script.
- `deploy.sh <serviço> <tag>`: trava contra deploys simultâneos, grava a tag, `docker compose pull`, `up -d --wait` (espera o healthcheck) e, se não ficar saudável, **volta para a tag anterior** (sem depender do registry) e falha o job. Saudável, o host guarda duas versões do serviço (a atual e a anterior) e apaga as outras tags da mesma imagem. Modelo em [`templates/deploy/deploy.sh`](../../templates/deploy/deploy.sh).
- Segredos do app: secrets do GitHub (ou do ambiente `production`) → `.env` no servidor. Nunca na imagem, nunca no repo.
- Rastreio de erros: `SENTRY_DSN` no `.env` do servidor e `SENTRY_RELEASE` com o SHA da imagem, derivado da tag no compose (`SENTRY_RELEASE: ${API_TAG}`). No front, as `NEXT_PUBLIC_SENTRY_*` entram por build arg (`stack:nestjs` e `stack:nextjs` → `references/error-tracking.md`).
- Portas dos apps só na rede interna do compose; só o proxy publica 80/443.

Compose, proxy, preparação do servidor e rollback manual: [references/vps.md](references/vps.md).

## 5. Migrations e ordem

Migration do banco roda **antes** de a versão nova da API receber tráfego, e precisa ser compatível com a versão anterior (o rollback volta o código, não o banco). Mudança destrutiva em etapas (`stack:nestjs` → `references/prisma.md`). Contrato entre API e front muda em etapas também (`monorepo:contracts` → `references/evolution.md`).

## 6. Pronto

- Imagem construída localmente a partir da raiz (`docker build -f apps/<app>/Dockerfile .`) e o container responde no healthcheck.
- Workflow do app não dispara com mudança só no outro app (confira os `paths`).
- Deploy testado com uma versão que falha no healthcheck: o script volta para a anterior.
- Revisão de segurança da infraestrutura com `/infra:review` antes do primeiro deploy.

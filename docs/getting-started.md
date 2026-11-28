# Como funciona e como usar num projeto

## A ideia em uma frase

O harness tem **três peças**. Só a primeira é obrigatória.

```
┌──────────────────────────── github.com/elvisea/agent-harness ────────────────────────────┐
│                                                                                           │
│  1. PLUGINS do Claude Code          2. COMANDOS de terminal         3. CLI `harness`       │
│     (marketplace)                      forge · pm · gates · wt         init · sync ·       │
│     /flow:* · /sdd:* · qa:* …          (vêm dentro do plugin flow)     doctor · ci · deps  │
│     + hooks de proteção                                                                   │
└───────────────┬───────────────────────────────┬──────────────────────────────┬────────────┘
                │ o Claude Code baixa sozinho    │ o hook põe no PATH do agente  │ você roda uma vez
                ▼                                ▼                               ▼
┌──────────────────────────────────────── seu projeto ───────────────────────────────────────┐
│  .claude/settings.json   → "use o marketplace agent-harness e os plugins flow, qa…"         │
│  .harness/config.json    → o que é deste projeto (branches, portas, gates…) — opcional      │
│  .harness/review.md, scopes.md, qa.md → regras específicas do projeto — opcionais           │
│  AGENTS.md (bloco do harness) → as mesmas regras para Cursor/Codex — opcional               │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

1. **Plugins.** Os commands (`/flow:ship`…), as skills (`qa:smoke`…), os agentes (`code-reviewer`…) e os hooks **não são copiados** para o projeto. O projeto só **declara** no `.claude/settings.json` que usa o marketplace `agent-harness`. Na primeira sessão, o Claude Code baixa os plugins para `~/.claude/plugins/` (usando suas credenciais do GitHub, então funciona com o repo privado).
2. **Comandos `forge`, `pm`, `gates`, `wt`.** Vêm dentro do plugin `flow`. No início de cada sessão, o hook `session` os coloca no `PATH` do agente. Você só precisa instalá-los no seu terminal se quiser usá-los fora do Claude Code (`harness install-bin`).
3. **CLI `harness`.** É um gerador. Ele escreve no projeto os arquivos acima, detectando o que puder (forge, gerenciador, scripts). Você pode fazer tudo à mão (veja abaixo); o CLI só poupa trabalho e evita erro de digitação.

Nada disso exige instalar dependência no projeto: os scripts são Node puro (≥ 22).

---

## Projeto novo — jeito rápido (com o CLI)

Uma vez por máquina:

```bash
git clone https://github.com/elvisea/agent-harness ~/projects/agent-harness
~/projects/agent-harness/bin/harness install-bin       # forge, pm, gates, wt, theme-contrast, contract-check, harness em ~/.local/bin
```

No projeto (já com `git init` e um remote):

```bash
cd ~/projects/meu-app
harness doctor                        # diagnóstico: o que falta
harness init --profile next           # mostra o plano (perfis: default, next, nest, infra)
harness init --profile next --yes     # escreve os arquivos
harness ci --yes                      # CI com os mesmos gates (audit, Trivy, services e env via .harness/config.json → ci)
harness deps --yes                    # opcional: Dependabot (ou Renovate com --bot renovate)
harness release --yes                 # opcional: release (semantic-release → GHCR → deploy no homelab), ver docs/release.md
harness plugins --install             # instala no Claude Code os plugins declarados (veja o aviso abaixo)
git add -A && git commit -m "chore(agents): adota o agent-harness"
claude                                # reinicie a sessão se ela já estava aberta
```

### CI (`harness ci`)

O `harness ci` é o caminho padrão para o CI: não escreva o `ci.yml` à mão. Ele roda os mesmos
gates do `gates` local, com actions pinadas por SHA (tabela em `cli/lib/actions.mjs`). Dispara em
PR para a integração e a produção, em push na integração (na produção quem roda é o `release.yml`;
repo sem `develop` usa o push na produção) e em `workflow_dispatch`.

- **Repo de infraestrutura** (sem `package.json`: Ansible, Compose, scripts): um job `Gates` com os
  gates de infra que se aplicam (`secrets`, `shell`, `compose`, `ansible`, `actions`, os mesmos do
  `gates` local; com `gates.steps`, só os listados). As ferramentas vêm pinadas em
  `cli/lib/actions.mjs` → `INFRA_TOOLS`: Python num venv (ansible-core, ansible-lint, shellcheck,
  actionlint) e a imagem do gitleaks. O Ansible instala o `requirements.yml` e usa uma senha de vault
  fictícia: o CI valida sintaxe e inventário, nunca lê o valor de um segredo. Self-hosted precisa de
  Docker e `python3-venv`.
- **Sem a chave `ci`** no `.harness/config.json`: um job `Gates` (install, audit e gates).
- **Audit padrão** (sem gate `security` no projeto): só as dependências de produção, nível alto ou
  crítico, porque só elas vão para a imagem; as de dev ficam com o Dependabot (`harness deps`). Para
  auditar tudo, crie um script `audit:check` ou `security:check`. O bun não tem filtro e audita tudo.
- **Com a chave `ci`** (até `{}`): o mesmo job `Gates`, com a ordem security (audit, ou o gate
  `security` do projeto, mais o Trivy opcional) → gates → testes com `ci.services`. É um job só, do
  mais barato ao mais caro: estágios encadeados por `needs` voltavam para a fila do runner e
  repetiam o install a cada um ([ADR 0007](adr/0007-ci-em-um-job.md)). Com `ci.services` (o runner
  precisa de Docker), os serviços sobem no job e o gate `test` (ou o `ci.test`) roda por último.

```json
"ci": {
  "services": {
    "postgres": {
      "image": "postgres:18",
      "env": { "POSTGRES_USER": "app", "POSTGRES_PASSWORD": "app_ci", "POSTGRES_DB": "app_test", "TZ": "America/Sao_Paulo", "PGTZ": "America/Sao_Paulo" },
      "ports": ["5432:5432"],
      "health": "pg_isready -U app -d app_test"
    },
    "mailpit": { "image": "axllent/mailpit:v1.21", "ports": ["1025:1025", "8025:8025"] }
  },
  "env": { "DATABASE_URL": "postgresql://app:app_ci@localhost:5432/app_test" },
  "qualityEnv": { "API_URL": "http://localhost:3333", "NEXT_TELEMETRY_DISABLED": "1" },
  "preSteps": ["pm exec prisma validate"],
  "test": ["pm run test", "cp .env.test.example .env.test && pm run test:e2e"],
  "trivy": false
}
```

`env` vale só nos passos de teste com `services`; `qualityEnv`, só nos passos dos gates e dos
`preSteps` (as duas precisam da chave `ci`). Por isso as duas vão em cada passo, e não no job: a
`DATABASE_URL` dos services não vaza para o build, e a `API_URL` que o `next build` valida não vaza
para os testes. O passo `Build` do `release.yml` (`harness release`) usa a mesma
`qualityEnv`, porque é o mesmo build. Segredo vai como expressão: `"${{ secrets.X }}"`.
`preSteps` roda antes dos gates. `test` substitui o gate `test` nos passos com `services` (ex.:
`pm run db:migrate` antes dos testes no Drizzle). Os comandos aceitam `pm run <script>` e
`pm exec <bin>`, traduzidos para o gerenciador do projeto (o `pm` não existe no runner). Os serviços
ficam em `localhost`, nas portas publicadas.

**Runner.** Todos os jobs gerados (`Gates` e os do `release.yml`) rodam
em `${{ vars.CI_RUNNER || 'ubuntu-latest' }}`: sem configurar nada, usam o runner hospedado do GitHub.
Para usar um runner self-hosted (repo privado, sem gastar minutos), crie a variável de repo com o label
dele, `gh variable set CI_RUNNER --body <label>`, e apague-a para voltar ao hospedado, sem commit. Nesse
modo o cache do `setup-node` fica desligado. O runner self-hosted precisa de **Docker** (`services:` do
`test`, build da imagem no release) e, para o job `sync` do release, do `gh` (sem ele, o job só avisa e
o PR de sincronização fica para o `/flow:merge`). Runner sem Docker não serve para repo com `ci.services`
ou release com imagem.
No runner self-hosted, o `pnpm/action-setup` pela tag (`@v6`) quebra por falta de `libatomic.so.1`;
o gerado usa o SHA, que funciona.

Regenerar (`harness ci --yes`) mantém os pins que o Dependabot já subiu e não sobrescreve um `ci.yml`
escrito à mão: o gerado vai para `ci.harness.yml` para comparar (`--force` sobrescreve).

O release gerado (`harness release`) roda em push na branch de produção: o semantic-release define a
versão pelos commits, publica a imagem `ghcr.io/<owner>/<imagem>:X.Y.Z` e faz o deploy no homelab.
O que varia entre repos (imagens, serviço no homelab) fica em `.harness/config.json → release`;
o arquivo gerado não se edita à mão. Detalhes e decisões em [release.md](release.md).

---

## Projeto novo — 100% manual (sem o CLI)

Útil para entender o que o CLI faz, ou numa máquina sem o repo clonado.

### Passo 1 — declarar os plugins (o único obrigatório)

Opção A, pelo Claude Code (escreve o `.claude/settings.json` para você):

```bash
cd ~/projects/meu-app
claude plugin marketplace add elvisea/agent-harness --scope project
claude plugin install flow@agent-harness --scope project
claude plugin install qa@agent-harness --scope project      # e sdd, stack, infra, se quiser
```

Opção B, editando o arquivo. Crie ou complete o `.claude/settings.json`:

```json
{
  "extraKnownMarketplaces": {
    "agent-harness": { "source": { "source": "github", "repo": "elvisea/agent-harness" } }
  },
  "enabledPlugins": {
    "flow@agent-harness": true,
    "qa@agent-harness": true
  }
}
```

Commite esse arquivo: quem clonar o projeto recebe o convite para instalar os mesmos plugins.

> **Atenção: o convite nem sempre aparece.** O Claude Code só oferece instalar quando o marketplace é **desconhecido** na máquina. Se o `agent-harness` já foi usado em outro projeto seu, ele já é conhecido. Aí os plugins declarados no `.claude/settings.json` **ficam sem instalar, em silêncio**: a sessão abre normal, mas sem `/flow:*`. Para conferir e resolver:
>
> ```bash
> harness plugins             # declarado × instalado × versão publicada
> harness plugins --install   # instala, atualiza e habilita o que faltar
> ```
>
> Sem o CLI: `claude plugin install <plugin>@agent-harness --scope project` para cada plugin, e `claude plugin list` para conferir. O `harness doctor` também mostra esse estado.

Com só isso, você já tem `/flow:start`, `/flow:ship`, `pr-watch`, `qa:smoke`, os hooks de proteção e os comandos `forge`/`pm`/`gates`/`wt` dentro do Claude Code. Tudo o mais é detectado: o repo no GitHub pelo remote, npm/pnpm/yarn/bun pelo lockfile, gates pelos scripts do `package.json`.

### Passo 2 — configuração do projeto (opcional)

Só crie `.harness/config.json` se algo detectado não servir. Exemplo para um Next.js com `develop`:

```json
{
  "$schema": "https://raw.githubusercontent.com/elvisea/agent-harness/main/templates/harness/config.schema.json",
  "branches": { "integration": "develop", "production": "main" },
  "app": { "url": "http://localhost:3000" },
  "worktree": { "ports": { "PORT": 3000 } }
}
```

Todos os campos estão no [JSON Schema](../templates/harness/config.schema.json). Os mais usados:

| Campo | Quando mexer |
| --- | --- |
| `branches.integration` | repo sem `develop`: `null` |
| `gates.steps` / `gates.extra` | incluir `test:e2e`, `knip`, `depcruise`… |
| `architecture.dataLayer` | gate `architecture`: client do banco só na camada de dados (APIs NestJS) |
| `architecture.nest`, `architecture.next` | gate `architecture`: estrutura do Nest e do Next, com `off`, `warn` ou `error` por regra |
| `worktree.ports`, `db.perWorktree` | portas e banco próprios por worktree |
| `board` | adicionar PRs a um GitHub Project automaticamente |
| `stack.reference` | módulo de referência para o `stack:scaffold` |
| `ui.designSystem` | pacote de tema, registry shadcn e prints de referência de um design system compartilhado (opcional; sem ele, vale o modelo de tema do `stack:nextjs`, em `references/design-system.md`) |
| `deps` | ajustes do Dependabot/Renovate gerado |
| `merge.approval` | `"all"` (padrão): todo merge pede seu OK · `"release-only"`: PR para a `develop` com CI verde é mesclado sozinho |
| `hooks.stopGates` | desligar os gates ao encerrar (ex.: repo de infra) |

### Passo 3 — regras do projeto (opcional, recomendado)

| Arquivo | Conteúdo | Quem lê |
| --- | --- | --- |
| `.harness/review.md` | checklist de review específico (áreas de risco, regras, gotchas) | `/flow:review`, agente `code-reviewer` |
| `.harness/scopes.md` | escopos de commit e regras de agrupamento | `/flow:commit` |
| `.harness/qa.md` | rotas, env para subir o build, casos conhecidos | `qa:smoke`, `qa:perf`, `qa:errors`, `qa:seo` |
| `.harness/deps-policy.md` | decisões próprias sobre dependências | `qa:deps-update` |

Modelos em [`templates/harness/`](../templates/harness/).

### Passo 4 — outros agentes (Cursor, Codex) (opcional)

- `AGENTS.md` com as regras do projeto. Cole o bloco de [`templates/AGENTS.block.md`](../templates/AGENTS.block.md), trocando os `{{…}}`.
- `CLAUDE.md` com a linha `@AGENTS.md`.
- `.cursor/rules/agents-canonical.mdc` com `alwaysApply: true` e `@AGENTS.md` ([modelo](../templates/cursor/agents-canonical.mdc)).
- Comandos no terminal: `harness install-bin`, ou crie symlinks de `plugins/flow/bin/*` no seu `PATH`.

### Passo 5 — worktrees e ignores (opcional)

- `.worktreeinclude` com `.env` e `.env.local` (arquivos ignorados que cada worktree precisa).
- `.gitignore` com `.claude/worktrees/` e `.claude/settings.local.json`.

---

## O que acontece quando você abre o Claude Code no projeto

1. Na primeira vez, ele lê o `.claude/settings.json`, pergunta se você confia no projeto e, **se o marketplace for novo na máquina**, oferece instalar os plugins. Se não oferecer, rode `harness plugins --install` (veja o aviso no passo 1 do caminho manual).
2. A cada sessão, o hook `session` coloca `forge`, `pm`, `gates` e `wt` no `PATH` e injeta uma linha de contexto (`agent-harness: forge=github repo=… pm=pnpm branch=…`).
3. Antes de cada comando, o hook `guard` bloqueia o perigoso (push direto em `main`/`develop`, `--no-verify`, ler `.env`…) ou pede confirmação (`reset --hard`, `rm -rf` fora do projeto…).
4. Ao encerrar um turno em que **arquivos de código foram alterados nesta sessão**, o hook `stop` roda `gates --fast` (typecheck) e devolve o erro ao agente para ele corrigir. Sessão só de leitura não dispara; ferramenta ausente (deps não instaladas) vira aviso.
5. Você conversa normalmente, ou usa `/flow:ship` para o fluxo inteiro.

## Atualizar

- **Plugins:** cada plugin tem `version` no `plugin.json`. Quem não atualiza continua na versão que tem. Para atualizar, rode `harness plugins --install` (atualiza o marketplace e os plugins desatualizados) ou `claude plugin marketplace update agent-harness` + `claude plugin update <plugin>@agent-harness --scope project`, e reinicie a sessão. O `harness plugins` mostra a versão instalada × a publicada. Versões antigas se acumulam no cache (`~/.claude/plugins/cache`): `harness plugins --prune` lista as que nenhum projeto usa, e `--yes` apaga, depois de reiniciar as sessões abertas.
- **Arquivos gerados no projeto:** `harness sync --yes` re-renderiza o bloco do `AGENTS.md`, a regra do Cursor e o merge do settings.
- **CLI local:** `git -C ~/projects/agent-harness pull`.

## Usar só uma parte

| Quero… | Faça |
| --- | --- |
| Só os comandos de fluxo | `enabledPlugins`: só `flow@agent-harness` |
| Só as checagens de navegador | só `qa@agent-harness` (os comandos `pm`/`forge` vêm do `flow`; sem ele, as skills usam o que estiver no PATH) |
| Sem os gates ao encerrar | `.harness/config.json` → `"hooks": { "stopGates": false }` |
| Sem o guard | `"hooks": { "guard": false }` (não recomendado) |
| Desinstalar | `claude plugin uninstall flow@agent-harness --scope project` e apague as entradas do settings |

## Perguntas frequentes

- **O repo do harness é privado. Funciona?** Sim: o Claude Code clona com as suas credenciais git (as do `gh auth`). Quem não tiver acesso ao repo não recebe os plugins.
- **E fora do GitHub?** Não é suportado: o harness só funciona com repositórios no GitHub (`github.com` ou `*.ghe.com`). Com remote em outro host, o `forge` e o `harness doctor` avisam `forge não suportado`.
- **Abri o Claude e não apareceu nenhum `/flow:*`.** Os plugins não estão instalados para este projeto: `harness plugins --install` e reinicie a sessão.
- **Preciso do `.harness/config.json`?** Não. Sem ele, tudo é detectado. O `harness doctor` mostra o que foi detectado.
- **Onde ficam os plugins baixados?** Em `~/.claude/plugins/cache/agent-harness/…`. Não edite lá: edite no repo do harness e publique.
- **Quero o agente trabalhando sozinho por horas. É seguro?** Rode numa máquina isolada (VM, notebook ou servidor dedicado) com `HARNESS_AUTONOMY=sandbox` (ver `docs/hooks.md`, Modo sandbox) e proteja a `main` e a `develop` no servidor: [github-rulesets.md](github-rulesets.md). Repo privado em conta Free não aceita proteção de branch, e o guia diz o que fazer nesse caso.
- **Testar uma mudança no harness sem publicar?** `claude --plugin-dir ~/projects/agent-harness/plugins/flow` (repita para cada plugin).

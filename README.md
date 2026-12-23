# portable-harness

> **Piloto até 2026-11-06.** Este repo é um clone com histórico do [agent-harness](https://github.com/elvisea/agent-harness) para testar um harness que funcione igual em Claude Code, OpenCode, Codex e Cursor: o `harness sync` passa a materializar skills, agents, hooks e CLIs dentro de cada projeto, sem plugins do marketplace, e as regras críticas viram CLI ou git hook ([ADR 0013](docs/adr/0013-sync-no-projeto-e-regras-criticas-em-cli.md), épico #7).
>
> - **Remotes:** `origin` é este repo; `upstream` é o `agent-harness`. Correções feitas lá entram aqui com `git merge upstream/main`.
> - **Escrita via `gh`:** sempre com `--repo elvisea/portable-harness`. Num clone com `upstream`, o `gh` escreve no upstream por padrão.
> - **Durante o piloto,** os projetos consumidores continuam no marketplace do `agent-harness`, que fica intacto. Ao fim, este repo o substitui ou as mudanças voltam para lá.
>
> O restante deste README descreve o harness como ele é hoje, herdado do `agent-harness`.

Um harness de agentes de IA (Claude Code, Cursor, Codex) compartilhado entre projetos. Ele é agnóstico em três eixos:

- **forge**: GitHub (via `gh`);
- **gerenciador de pacotes**: npm, pnpm, yarn ou bun;
- **stack**: Next.js e NestJS como cenários de primeira classe.

Ele substitui as cópias de commands, skills e agents que cada repo mantinha (e que divergiam), e incorpora as boas práticas do MBA de Engenharia de Software com IA da Full Cycle: spec-driven development, contrato de aceite, evaluator independente, gates determinísticos e ADR com evidência.

## Como chega nos projetos

| Peça | O que é | Como chega |
| --- | --- | --- |
| **Plugins** (`flow`, `sdd`, `qa`, `infra`, `stack`, `monorepo`) | commands, skills, agents e hooks | marketplace do Claude Code: o projeto declara no `.claude/settings.json` e nada é copiado |
| **CLIs** (`forge`, `pm`, `gates`, `wt`) | a parte mecânica: forge, pacotes, gates, worktrees | vêm no plugin `flow` (o hook põe no `PATH`); `harness install-bin` para terminal e Cursor |
| **Sync no repo** (`distribution.mode: "sync"`) | o mesmo conteúdo dos plugins, versionado no projeto para Claude Code e OpenCode | `harness sync` materializa skills, agents, hooks, guard e CLIs ([docs/sync.md](docs/sync.md)) |
| **`harness`** | `init`, `sync`, `doctor`, `ci`, `agent`, `deps`, `release` | gera o que precisa morar no repo: bloco do `AGENTS.md`, `.harness/`, regra do Cursor, settings, CI, agente da fábrica, Dependabot, release |

```bash
git clone https://github.com/elvisea/agent-harness ~/projects/agent-harness && ~/projects/agent-harness/bin/harness install-bin
cd ~/projects/meu-app && harness doctor && harness init --profile next --yes && harness plugins --install
```

**Começando:** [docs/getting-started.md](docs/getting-started.md) explica como as peças se encaixam e como adotar num projeto novo, com o CLI ou 100% à mão. Para migrar um projeto que já tem commands próprios: [docs/adoption.md](docs/adoption.md).

## Plugins

| Plugin | Conteúdo |
| --- | --- |
| **flow** | `/flow:start` · `commit` · `review` · `pr` · `merge` · `ship` · `epic` · `worktree` · `gates` · `harness-report` · `handoff` · `retro`; skills `pr-watch`, `debug` e `harness-feedback`; agente `code-reviewer`; hooks `guard` / `session` / `stop` |
| **sdd** | `prd` (entrevista) → `spec` (spec, plan, contract) → `implement` → `evaluate` → `fix` → `loop`; `adr`; agentes `evaluator` e `context-reader` |
| **qa** | `smoke`, `perf`, `errors`, `seo` (chrome-devtools-mcp), `release-check`, `security`, `deps-update` |
| **infra** | `/infra:review`, `security-audit`, agente `infra-reviewer` (Ansible, Compose, Docker, CI) |
| **stack** | `scaffold` (a partir de um módulo de referência), `nextjs`, `nestjs`, `test-guide` (gera o `.harness/testing.md`); templates de regras por caminho |
| **monorepo** (opcional) | pnpm workspaces + Turborepo: `workspace`, `contracts` (Zod compartilhado entre Nest e Next), `scaffold` de ponta a ponta, `biome`, `deploy` por app; CLI `workspace-check` |

## Princípios

1. **Pronto = `gates` verde.** "Pronto" tem definição executável, igual na máquina, no hook e na CI.
2. **Um lugar para cada coisa.** O núcleo fica aqui. O que é do projeto vai em `.harness/` e no `AGENTS.md`. O que é da organização fica num overlay ([docs/overlays.md](docs/overlays.md)).
3. **Proteção por hook, não só por texto.** Push direto, `--no-verify`, leitura de `.env` e `rm -rf` amplo são bloqueados ([docs/hooks.md](docs/hooks.md)).
4. **Agnóstico por detecção.** Forge pelo remote, gerenciador pelo lockfile, gates pelos scripts. A config só sobrescreve.
5. **Paralelo com isolamento.** Um agente por worktree, com porta e banco próprios ([docs/worktrees.md](docs/worktrees.md)).

## Documentação

- [Como funciona e primeiros passos](docs/getting-started.md)
- [Migrar um projeto existente](docs/adoption.md)
- [Worktrees: quando, como e onde](docs/worktrees.md)
- [Forge: GitHub](docs/forges.md)
- [npm, pnpm, yarn, bun](docs/package-managers.md)
- [Hooks](docs/hooks.md)
- [Segurança: as camadas e quando cada uma roda](docs/security.md)
- [Achados dos projetos: o ciclo projeto → harness → projeto](docs/feedback.md)
- [Release: semantic-release, GHCR e deploy](docs/release.md)
- [Fábrica: o agente que trabalha issues sozinho](docs/factory.md)
- [Nomes e convenções (e renomeações)](docs/naming.md)
- [Escrevendo skills](docs/writing-skills.md)
- [Adapters: o que cada agente suporta no modo sync](docs/adapters.md)
- [Overlays](docs/overlays.md)
- [Config: JSON Schema](templates/harness/config.schema.json)

## Desenvolvimento

```bash
npm test                                   # node --test (sem dependências)
npm run validate                           # claude plugin validate --strict em todos os plugins (cli/validate-plugins.mjs)
```

Releases: suba a `version` do plugin (e do `marketplace.json`), atualize o `CHANGELOG.md` e rode `claude plugin tag plugins/<p>`.

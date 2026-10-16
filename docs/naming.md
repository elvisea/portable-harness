# Nomes e convenções

## Commands e skills

- **Inglês, curto, verbo ou substantivo de ação**: `start`, `commit`, `pr-watch`, `release-check`. O conteúdo é em pt-BR.
- **Namespace = plugin**: `/flow:ship`, `/sdd:spec`, `qa:smoke`. Nada de prefixo de projeto (`<projeto>-smoke-test` virou `qa:smoke`). O projeto entra pela config (`.harness/config.json`), não pelo nome.
- **Command** = ação que o usuário dispara e que muda estado (branch, commit, PR, merge). **Skill** = capacidade que o modelo pode acionar sozinho quando a descrição bate (pr-watch, smoke, perf).
- `disable-model-invocation: true` em ações irreversíveis ou caras: `merge`, `sdd:prd`, `sdd:loop`.

### Renomeações em relação aos kits antigos

| Antes (por projeto) | Agora | Por quê |
| --- | --- | --- |
| `branch` | `/flow:start` | Começa o trabalho: issue, branch e, se for o caso, worktree |
| `babysit-pr`, `pr-checks` | `flow:pr-watch` | "babysit" não diz o que faz; *watch* = acompanhar a CI até ficar verde |
| `complete-flow`, `fluxo-completo` | `/flow:ship` | Verbo comum para "levar até produção" |
| `review` | `/flow:review` | Mesmo nome, agora genérico + `.harness/review.md` do projeto |
| `worktree` | `/flow:worktree` + `wt` | O CLI faz o trabalho mecânico (deps, porta, banco) |
| — | `/flow:gates` + `gates` | "Pronto" passa a ter definição executável |
| `*-smoke-test`, `*-perf-audit`, `*-app-errors`, `page-errors` | `qa:smoke`, `qa:perf`, `qa:errors` | Sem prefixo de projeto |
| `seo-audit`, `release-check`, `security-audit` | `qa:seo`, `qa:release-check`, `qa:security` | — |
| `dependabot` | `qa:deps-update` | Funciona com qualquer gerenciador e forge, não só Dependabot |
| `infra-review`, `infra-reviewer` | `/infra:review`, agente `infra-reviewer` | — |
| `scaffold-module`, `scaffold-feature` | `stack:scaffold` | Um só, lê o módulo de referência da config |
| `merge-<org>` (global) | `/flow:merge` + perfil do overlay | O específico vira config do overlay |
| Estratégia de épico (no AGENTS.md de um projeto) | `/flow:epic` | Serve para qualquer projeto com CI limitada ou runner de pouca capacidade |

## Descrições de skill

O padrão vem da Full Cycle, e os evals de disparo dependem dele:

```
<o que faz em 1 frase>. Use quando <gatilhos concretos, frases que o usuário diz>.
NÃO use para <casos vizinhos> (use <skill certa>).
```

## Arquivos no projeto

| Arquivo | Dono | Conteúdo |
| --- | --- | --- |
| `AGENTS.md` | projeto + bloco gerado | Fonte única para todos os agentes. O bloco `BEGIN/END:agent-harness` é do harness |
| `CLAUDE.md` | projeto | `@AGENTS.md` e notas só do Claude |
| `.harness/config.json` | projeto | Config do harness (forge, branches, portas, gates, banco) |
| `.harness/review.md` | projeto | Checklist de review específico |
| `.harness/scopes.md` | projeto | Escopos de commit |
| `.harness/qa.md` | projeto (opcional) | Rotas, fluxos críticos e problemas conhecidos para `qa:smoke/perf/errors/seo` |
| `.harness/deps-policy.md` | projeto ou overlay (opcional) | Sobrescreve a política genérica do `qa:deps-update` |
| `.claude/settings.json` | projeto + merge do harness | Marketplace, plugins, permissões, `worktree.baseRef` |
| `.claude/commands`, `.claude/skills` | projeto | **Só** o que é exclusivo do projeto (ex.: `notifier-extensions`) |
| `.cursor/rules/agents-canonical.mdc` | gerado | Cursor lê o `AGENTS.md` |
| `.worktreeinclude` | projeto | Arquivos ignorados copiados para worktrees |
| `docs/PRD.md`, `docs/features/`, `docs/adr/` | projeto (via `sdd`) | Specs, contratos, relatórios de eval, decisões |

## Branches e commits

- Branch: `branches.pattern`, padrão `{type}/{issue}` (`feat/42`). Quem usa slug: `{type}/{issue}-{slug}`.
- Commits: Conventional Commits, no idioma do projeto, com escopos de `.harness/scopes.md`.
- Mudanças de harness: escopo `agents` (`chore(agents): …`).

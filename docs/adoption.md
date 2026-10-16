# Adotar o harness num projeto

## 1. Uma vez por máquina

```bash
git clone https://github.com/elvisea/agent-harness ~/projects/agent-harness
~/projects/agent-harness/bin/harness install-bin      # forge, pm, gates, wt, harness em ~/.local/bin
```

- O `install-bin` é opcional para o Claude Code: o hook de início de sessão já coloca os comandos no `PATH` do agente. Ele serve para o terminal, o Cursor e o Codex.
- GitHub: `gh auth login`. O harness só suporta repositórios no GitHub.

## 2. No projeto

```bash
cd ~/projects/<repo>
harness doctor                          # o que falta
harness init --profile next             # plano (perfis: default, next, nest, infra, ou caminho de um overlay)
harness init --profile next --yes       # aplica
harness ci                              # CI com os mesmos gates (estágios: .harness/config.json → ci); gera ci.harness.yml se já houver ci.yml
```

Depois:

1. **Preencha** `.harness/review.md` e `.harness/scopes.md` com o que já existia no `review.md` e no `commit.md` do projeto: checklists e escopos específicos.
2. **Remova** os commands, skills e agents locais que o harness substitui (tabela abaixo). Mantenha só os específicos do projeto.
3. **Ajuste** `.harness/config.json`:
   - portas de worktree;
   - `db.perWorktree`;
   - `stack.reference`;
   - `gates.extra`.
4. Rode `harness plugins --install` (o Claude Code não oferece a instalação se o marketplace já for conhecido na máquina), depois `harness doctor` até ficar verde e `gates` para conferir.
5. Commit `chore(agents): adota agent-harness` num PR (`/flow:ship`).

### O que remover do projeto

| Arquivo local | Substituto |
| --- | --- |
| `.claude/commands/{branch,commit,review,pr,merge,complete-flow,fluxo-completo,babysit-pr,worktree}.md` | plugin `flow` |
| `.claude/skills/{babysit-pr,pr-checks,code-review}/` | `flow:pr-watch`, `/flow:review` |
| `.claude/agents/code-reviewer.md` | agente `code-reviewer` do `flow` (+ `.harness/review.md`) |
| `.claude/agents/infra-reviewer.md`, `commands/{infra-review,security-audit}.md` | plugin `infra` |
| `.claude/skills/*{smoke-test,perf-audit,app-errors,page-errors,seo-audit,release-check,security-audit,dependabot}*` | plugin `qa` |
| `.claude/commands/{scaffold-module,scaffold-feature}.md` | `stack:scaffold` (+ `stack.reference`). Se houver script próprio, ele continua sendo usado |
| `.cursor/commands/*.md` que só apontam para `.claude/commands` | removidos (o Cursor lê o `AGENTS.md`) |

Antes de apagar, compare. Regra específica do projeto que estiver num desses arquivos vai para `.harness/review.md`, `.harness/scopes.md` ou o `AGENTS.md`.

## 3. Manter

- `harness sync --yes` re-renderiza o bloco do `AGENTS.md`, a regra do Cursor e o merge do settings quando o harness muda.
- Os plugins atualizam pelo marketplace (`/plugin` → Marketplaces → update, ou auto-update).

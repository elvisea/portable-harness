# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versões por plugin (`<plugin>--v<versão>`).

## [0.1.0] — 2026-10-01

### Adicionado
- Marketplace `agent-harness` com os plugins `flow`, `sdd`, `qa`, `infra` e `stack`.
- CLIs `forge` (GitHub/Gitea), `pm` (npm/pnpm/yarn/bun), `gates`, `wt` (worktrees com porta/banco/compose) e `harness` (init/sync/doctor/ci/install-bin).
- Hooks `guard` (PreToolUse), `session` (SessionStart) e `stop` (gates rápidos).
- Perfis `default`, `next`, `nest` e `infra`; JSON Schema do `.harness/config.json`.

### Mudado (em relação aos kits por projeto)
- `babysit-pr`/`pr-checks` → `flow:pr-watch`; `complete-flow` → `/flow:ship`; `branch` → `/flow:start`; skills de browser sem prefixo de projeto (`qa:*`). Ver `docs/naming.md`.

### Corrigido
- Logs de CI no Gitea passam por `runs/{id}/jobs` → `jobs/{job}/logs` (antes usavam o id do run no endpoint de job).

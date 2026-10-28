---
description: Agrupa as mudanças por contexto, roda os gates rápidos e propõe commits em Conventional Commits antes de gravar.
argument-hint: "[--all-gates]"
---

# Commit

Os commits são agrupados por incremento revisável e seguem **Conventional Commits**. Com semantic-release, as mensagens viram versão e changelog.

## Convenção

Formato: `tipo(escopo): descrição`, com até ~72 caracteres, no idioma do projeto (padrão pt-BR) e sem ponto final.

| Tipo       | Efeito na versão |
| ---------- | ---------------- |
| `feat`     | minor            |
| `fix`      | patch            |
| `perf`     | patch            |
| `refactor`, `test`, `docs`, `style`, `chore`, `ci`, `build` | nenhum |

- Se o `.harness/scopes.md` do projeto tiver outra tabela de versões (ex.: `refactor` gera patch), **ela vence**.
- Quebra de compatibilidade: `feat!:` ou o rodapé `BREAKING CHANGE:`. Só use para quebra real.
- **Escopos:** os do projeto ficam em `.harness/scopes.md`. Se o arquivo não existir, use a área do código (módulo ou feature) e `deps`, `ci`, `docker` e `agents`. `agents` cobre `AGENTS.md`, `CLAUDE.md`, `.claude/`, `.cursor/` e `.harness/`.
- **Corpo**, quando o título não basta: o porquê, o que muda para quem usa e a decisão tomada. Quando o commit vem de um agente, termine com a linha de coautoria.

## Workflow

1. **Entenda o escopo:** `git status`, `git diff` e `git diff --cached`.
2. **Valide:** rode `gates --skip build` (format, lint, typecheck e test, o mesmo que a CI checa). Com `--all-gates`, ou quando a mudança afeta build, rotas ou dependências, rode `gates`. Se falhar, corrija antes de commitar. Não pule nem enfraqueça um gate.
3. **Agrupe** por contexto e **proponha** os commits, com arquivos e mensagem.
4. **Peça confirmação.** Grave só depois do OK explícito do usuário, a menos que ele já tenha autorizado o fluxo completo (`/flow:ship` ou `/flow:epic`).
5. **Grave** com `git add <arquivos>` e `git commit`. Nunca use `git add -A` sem conferir o que entra. Nunca use `--no-verify`.

## Agrupamento

- O código e o teste dele vão no mesmo commit.
- Dependências e lockfile vão num `chore(deps)` separado. O lockfile é sempre gerado pelo gerenciador do projeto (`pm which`).
- Harness (`AGENTS.md`, `.claude/`, `.cursor/`, `.harness/`) vai num `chore(agents)` ou `docs(agents)` separado.
- Migrations de banco vão num commit próprio, com a mudança de schema.
- Quando possível, cada commit deve compilar e passar nos testes sozinho.

## Checklist

- [ ] O tipo é coerente com a branch e com o efeito na versão.
- [ ] Nenhum `.env*`, segredo ou dado pessoal no stage ou na mensagem.
- [ ] Nenhuma mudança sem relação com o commit.

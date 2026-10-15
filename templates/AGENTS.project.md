# {{repoDir}}

> Fonte única de instruções para agentes (Claude Code, Cursor, Codex). O `CLAUDE.md` só importa este arquivo. Em caso de conflito, este arquivo vence.

## Produto

O que é, para quem e o que não é. (2–5 linhas)

## Stack

- Runtime e framework, com as versões que importam.
- Banco e ORM.
- Gerenciador de pacotes: {{pm}}.

## Comandos

| Ação                | Comando              |
| ------------------- | -------------------- |
| Instalar            | `pm install`         |
| Dev server          | `pm run dev`         |
| Gates (pronto)      | `gates`              |

## Arquitetura

- Pastas principais e direção das dependências (ex.: controller → service → repository → banco).
- Módulo ou feature de referência para copiar o padrão (o mesmo de `stack.reference` no `.harness/config.json`).
- Quem pode falar direto com o banco além da camada de dados (health check, auditoria) e por quê.
- ADRs que mudam o padrão do harness, com link.

## Gotchas conhecidos

- …

{{block}}

# {{repoDir}}

> Fonte única de instruções para agentes (Claude Code, Cursor, Codex). O `CLAUDE.md` só importa este arquivo. Em caso de conflito, este arquivo vence.
>
> Este arquivo entra inteiro em toda sessão: fica só o que vale para o projeto todo, abaixo de ~200 linhas. O que é de uma pasta vai no `AGENTS.md` dela (tabela abaixo), e pendência vira issue.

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
- ADRs que mudam o padrão do harness, com link.

## Instruções por pasta

O que vale só para uma parte do código fica num `AGENTS.md` dentro dela; no Claude Code, o `CLAUDE.md` ao lado importa esse arquivo e ele entra no contexto quando você mexe na pasta. Antes de mexer numa área, leia o `AGENTS.md` dela, também quando a tarefa chega por outra pasta (tela do front que chama o módulo da API).

| Pasta | Conteúdo |
| ----- | -------- |

## Gotchas conhecidos

Só os que valem em mais de uma pasta (ferramenta, gerenciador, CI, ambiente).

- …

{{block}}

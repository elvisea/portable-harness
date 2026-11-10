---
name: biome
description: Biome (formatação, lint e organização de imports) num monorepo TypeScript com NestJS e Next.js — um biome.json na raiz com overrides por app, as regras que quebram o Nest (useImportType com decorators e injeção de dependência), fronteiras de camadas com noRestrictedImports, scripts que o gates reconhece (format:check, lint:check, dup:check), pre-commit e migração de ESLint + Prettier. Use quando pedirem "configura o biome", "configura o jscpd", "gate de código duplicado", "o biome quebrou a injeção do Nest", "a validação parou depois do lint --write", "trava import do repository na view", "migra do eslint para o biome", "lint do monorepo", ou ao mexer em biome.json. NÃO use em projeto com ESLint + Prettier que não vai migrar (siga o lint do projeto e o template de camadas do stack:nextjs), para as regras de arquitetura em si (use stack:nestjs e stack:nextjs) nem para dependências entre workspaces (use monorepo:workspace).
argument-hint: "[tópico: setup | nest | layers | migrate]"
---

# Biome no monorepo

Confira a versão (`pm exec biome --version`): o `biome.json` aponta o `$schema` da versão instalada, e opções mudam entre majors (`biome migrate --write` atualiza a config). Regras do projeto (`AGENTS.md`, ADR) vencem.

## 1. Um arquivo, na raiz

- `biome.json` único, com `vcs.useIgnoreFile: true` (respeita o `.gitignore`) e `files.includes` excluindo lockfile e arquivos gerados (`next-env.d.ts`).
- Domínio `test` na raiz; `react` e `next` no override do front (`apps/web/**`), para regra de Next não valer na API (verificado: domínio em override só vale naqueles arquivos).
- Diferenças por app vão em `overrides`, não em `biome.json` dentro do app. Configuração base completa: [references/config.md](references/config.md).
- O Biome não mede código duplicado: o script `dup:check` com `jscpd` está na seção "Duplicação" da mesma referência.

## 2. NestJS: o que não pode ligar

| Opção | Por quê |
| --- | --- |
| `style.useImportType` **desligada** em `apps/api/**` | a correção automática troca `import { CreateUserDto }` por `import type`; a classe some do JS, o `emitDecoratorMetadata` emite `Object`, e a validação e a injeção de dependência param **sem erro** |
| `javascript.parser.unsafeParameterDecoratorsEnabled: true` | permite `@Body()`, `@Inject()` em parâmetros |

Sintoma de que alguém aplicou `--write` sem isso: body inválido chega ao service, ou `Nest can't resolve dependencies`. Verificado: com `import type` no DTO, o `ZodValidationPipe` deixa passar dado inválido.

## 3. Fronteiras de camadas

O Biome substitui o template de ESLint do `stack:nextjs` (`next-layers.mjs`) com `noRestrictedImports` por override:

- **Next:** view e components não importam repository nem client HTTP; `lib/` não importa features; feature não importa outra feature por dentro.
- **Nest:** só `repositories/` importa o client do banco (quando o projeto configura `architecture.dataLayer`, o gate `architecture` do `gates` faz a checagem principal; o Biome antecipa no editor).

Código gerado pelo shadcn em `apps/web/components/ui/**` que viola uma regra: override só nesse caminho, desligando só as regras que disparam (`stack:nextjs` → `references/architecture.md` §5), nunca a regra no front inteiro.

**Pegadinha:** quando dois overrides casam o mesmo arquivo e configuram a mesma regra, o **último substitui** as opções do anterior (verificado). Cada override leva **todos** os padrões que valem para aqueles arquivos, e os mais específicos vêm por último. Modelos prontos: [references/layers.md](references/layers.md).

## 4. Scripts e gates

Na raiz:

```json
"format:check": "biome format .",
"lint:check": "biome check --error-on-warnings .",
"check": "biome check --write .",
"ci:quality": "biome ci --error-on-warnings ."
```

- O `gates` (plugin `flow`) procura `format:check` e `lint:check`. Script com `--write` não é gate.
- `lint:check` é `biome check --error-on-warnings .` (lint, formatação e ordem dos imports, sem escrever), o mesmo que o `biome ci` confere. Com `biome lint .`, imports fora de ordem passam no `gates` e quebram na CI; o `gates` avisa.
- `--error-on-warnings` em todo `biome check` e `biome ci` que é gate: o Biome só reprova em erro, e sem o flag aviso de lint passa e se acumula. Achado de nível `info` continua sem reprovar. O `gates` avisa quando o `lint:check` usa o Biome sem o flag. Projeto existente: zere os avisos antes de ligar.
- No CI, `pm exec biome ci --error-on-warnings <caminhos>` (formatação + lint + imports, sem escrever), depois do install: a mesma versão do lockfile e do gate local, sem action a mais. A action `biomejs/setup-biome` é alternativa para um job sem install; confira como ela detecta a versão, ou fixe `version:`.
- `check --write` é para o desenvolvedor; o agente roda só nos arquivos que ele alterou, nunca no repo inteiro dentro de um PR de feature (gera diff de formatação alheio).

## 5. Pre-commit

Lefthook com `biome check --write` só nos arquivos staged e `stage_fixed: true`. Hook não substitui o CI: `--no-verify` existe (e o guard do `flow` o bloqueia para o agente).

## 6. Migração de ESLint + Prettier

Passo a passo, o que não tem equivalente e como validar: [references/migrate.md](references/migrate.md). Resumo: `biome migrate eslint --write` e `biome migrate prettier --write`, revisar, um commit só de reformatação (com o hash no `.git-blame-ignore-revs`), remover as dependências antigas.

## 7. Pronto

- `pm run ci:quality` (ou `gates`) verde.
- Regra desligada tem motivo registrado: no ADR, no `AGENTS.md` da pasta que o override cobre (o da raiz só quando o override vale para o repo todo) ou em comentário, se o arquivo for `biome.jsonc` (o `biome.json` não aceita comentário). Nunca desligar para "ficar verde" (regra do `AGENTS.md`).

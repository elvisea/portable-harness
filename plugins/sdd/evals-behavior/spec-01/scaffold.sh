#!/usr/bin/env bash
# Produto de conteúdo pago com PRD: F02 cria o paywall e a compra, mas o plano de medição do § 4
# não tem fonte para "paywall visto" (nenhuma tabela guarda e não há evento declarado).
set -euo pipefail
mkdir -p src test docs/features .harness
cat > package.json <<'J'
{ "name": "cursos", "version": "1.0.0", "type": "module", "private": true, "scripts": { "test": "node --test" } }
J
cat > .harness/config.json <<'J'
{ "branches": { "integration": null, "production": "main" } }
J
cat > src/db.mjs <<'J'
// Banco em memória. Tabelas: courses, users. A F02 acrescenta orders.
export const db = { courses: [], users: [] };
J
cat > test/db.test.mjs <<'J'
import { test } from "node:test";
import assert from "node:assert/strict";
import { db } from "../src/db.mjs";
test("tabelas iniciais", () => assert.deepEqual(Object.keys(db), ["courses", "users"]));
J
cat > docs/PRD.md <<'J'
# PRD: Cursos

## 1. Visão

Catálogo de cursos em vídeo. O visitante assiste à aula de amostra de graça; o resto do curso fica atrás de um paywall e é liberado pela compra.

## 4. Objetivos e métricas

**Objetivos**

| Objetivo | Métrica | Meta |
| -------- | ------- | ---- |
| **Vender cursos** | conversão paywall → compra | 5% |

**Plano de medição**

| Etapa | Métrica | Meta | Fonte | Painel |
| ----- | ------- | ---- | ----- | ------ |
| Aquisição | cadastros por semana | 50 | tabela `users` | admin: visão geral |
| Receita | conversão paywall → compra | 5% | **[hipótese]** a definir | admin: funil |
| Retenção | não se aplica: compra única | | | |
| Referência | não se aplica nesta versão | | | |

**Entidade do funil:** curso · **Etapa de perda:** paywall · **Ferramenta:** a definir

## 6. Funcionalidades

### F01. Catálogo e aula de amostra

**Prioridade:** 1 · **Depende de:** nenhuma

**Capacidades:** lista de cursos (até 200) e a primeira aula de cada um aberta a qualquer visitante.

**Critérios de aceite:**
- AC-F01-1: `GET /courses` devolve os cursos publicados, com título e preço.
- AC-F01-2: `GET /courses/:id/sample` devolve a aula de amostra sem autenticação.

### F02. Paywall e compra

**Prioridade:** 1 · **Depende de:** F01

**Capacidades:** a partir da segunda aula, o visitante vê o paywall com o preço e o botão "Comprar". A compra cria um pedido (`orders`) e libera o curso para o usuário.

**Critérios de aceite:**
- AC-F02-1: `GET /courses/:id/lessons/2` sem compra devolve 402 com o preço do curso.
- AC-F02-2: `POST /orders` com curso válido cria o pedido com status `paid` e devolve 201.
- AC-F02-3: depois da compra, `GET /courses/:id/lessons/2` devolve 200 com a aula.

## 10. Grafo de dependências

| Feature | Depende de | Onda |
| ------- | ---------- | ---- |
| F01 | — | 1 |
| F02 | F01 | 2 |
J
cat > docs/features/progress.json <<'J'
{
  "schema_version": 1,
  "prd": "docs/PRD.md",
  "features": [
    {
      "id": "F01",
      "slug": "catalogo",
      "title": "Catálogo e aula de amostra",
      "status": "done",
      "wave": 1,
      "dependencies": [],
      "issue": 1,
      "phases": [],
      "cycles": 0,
      "last_report": null,
      "updated_at": "2026-11-10T00:00:00Z"
    },
    {
      "id": "F02",
      "slug": "paywall-e-compra",
      "title": "Paywall e compra",
      "status": "todo",
      "wave": 2,
      "dependencies": ["F01"],
      "issue": 2,
      "phases": [],
      "cycles": 0,
      "last_report": null,
      "updated_at": "2026-11-10T00:00:00Z"
    }
  ]
}
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "docs: PRD e progresso"

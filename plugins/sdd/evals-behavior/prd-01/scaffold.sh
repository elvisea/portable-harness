#!/usr/bin/env bash
# PRD no formato anterior ao plano de medição: o § 4 promete a conversão paywall → compra,
# mas nenhuma feature captura "paywall visto" e não existe painel.
set -euo pipefail
mkdir -p docs/features .harness
cat > package.json <<'J'
{ "name": "cursos", "version": "1.0.0", "type": "module", "private": true, "scripts": { "test": "node --test" } }
J
cat > .harness/config.json <<'J'
{ "branches": { "integration": null, "production": "main" } }
J
cat > docs/PRD.md <<'J'
# PRD: Cursos

## 1. Visão

Catálogo de cursos em vídeo. O visitante assiste à aula de amostra de graça; o resto do curso fica atrás de um paywall e é liberado pela compra. Público: adultos que estudam à noite pelo celular.

## 2. Problema

Hoje os cursos são vendidos por mensagem, à mão: cerca de 30 vendas por mês e nenhuma visão de quantos desistem no preço.

## 3. Público

**Visitante:** chega por link de rede social e assiste à amostra.
**Comprador:** paga uma vez e assiste ao curso inteiro.
**Admin:** publica cursos e acompanha as vendas.

## 4. Objetivos e métricas

| Objetivo | Métrica | Meta | Como medir |
| -------- | ------- | ---- | ---------- |
| **Vender cursos** | conversão paywall → compra | 5% | contagem no painel do admin |
| **Atrair visitantes** | visitantes únicos por semana | 1.000 | contagem no painel do admin |

## 5. Histórias de usuário

### F01. Catálogo e aula de amostra
- Como visitante, quero ver os cursos e assistir à primeira aula para decidir se compro.

### F02. Paywall e compra
- Como visitante, quero comprar o curso no paywall para assistir às demais aulas.

## 6. Funcionalidades

### F01. Catálogo e aula de amostra

**Prioridade:** 1 · **Depende de:** nenhuma

**Capacidades:** lista de cursos (até 200) e a primeira aula de cada um aberta a qualquer visitante.

**Experiência:** 1. O visitante abre a lista. 2. Escolhe um curso. 3. Assiste à primeira aula.

**Critérios de aceite:**
- AC-F01-1: a lista mostra os cursos publicados, com título e preço.
- AC-F01-2: a aula de amostra abre sem login.

### F02. Paywall e compra

**Prioridade:** 1 · **Depende de:** F01

**Capacidades:** a partir da segunda aula, o paywall mostra o preço e o botão "Comprar". A compra grava o pedido (`orders`) e libera o curso.

**Experiência:** 1. O visitante abre a segunda aula. 2. Vê o paywall. 3. Compra. 4. Assiste.

**Critérios de aceite:**
- AC-F02-1: sem compra, a segunda aula mostra o paywall com o preço.
- AC-F02-2: a compra aprovada grava o pedido com status `paid`.
- AC-F02-3: depois da compra, a segunda aula abre.

## 7. Fora de escopo

- Assinatura mensal.
- Cupom de desconto.

## 8. Requisitos não funcionais

| Tema | Requisito | Meta |
| ---- | --------- | ---- |
| Performance | p95 das rotas públicas | 150 ms [hipótese] |

## 9. Hipóteses

- p95 de 150 ms nas rotas públicas.

## 10. Grafo de dependências

| Feature | Depende de | Onda |
| ------- | ---------- | ---- |
| F01 | — | 1 |
| F02 | F01 | 2 |

```mermaid
graph LR
  F01 --> F02
```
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

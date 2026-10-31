# Plano: <F03> <Nome da feature>

*Gerado por `/sdd:spec`. Cada fase vira um commit (`feat(<F03>): fase N/M — <nome>`) e, fatiada em sub-issues, uma sub-PR: até ~30 arquivos por fase. Detalhes técnicos ficam na `spec.md`; aqui fica a ordem.*

**Pré-requisitos:**
- <dependências de features (F01 pronta), libs novas, variáveis de ambiente>

## Fase 1/3 — <Nome curto>

**Objetivo:** <o que fica funcionando ao fim desta fase, em 1 a 2 frases.>

**Passos:**
1. **<Componente>**: <o que fazer, 1 a 3 frases, sem código. Referencie a spec: "ver spec § 4".>
2. **<Componente>**: <…>

**Arquivos (~N):** `<caminho>`, `<caminho>`

**Componentes por nível (front):** `features/<f>/components/{atoms,molecules,organisms}/<nome>`, `components/<nível>/<nome>` quando compartilhado; template: `<template de página>` (omita fora do front)

**Arquivos de registro:** `<índice de seed, catálogo de erros, schema, módulo raiz que a fase edita>` (ou "nenhum")

**Testes:** <testes que entram nesta fase: arquivo e casos.>

**Itens do contrato atendidos:** `API-UPLOAD-01`, `API-UPLOAD-02`

**Gates ao final:** `gates --fast` durante; `gates` completo antes do commit.

## Fase 2/3 — <Nome curto>

<…mesma estrutura…>

## Fase 3/3 — <Nome curto>

<Última fase: integração ponta a ponta e pré-requisitos do contrato (fixtures, seed, `.env.example`).>

**Gates ao final:** `gates` completo, com build.

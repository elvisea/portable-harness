#!/usr/bin/env bash
# Projeto mínimo com a feature F01 já especificada (spec, plan, contract) e a branch da issue criada.
set -euo pipefail
F=docs/features/F01-soma
mkdir -p src test .harness "$F"
cat > package.json <<'J'
{ "name": "calc", "version": "1.0.0", "type": "module", "private": true, "scripts": { "test": "node --test" } }
J
cat > .harness/config.json <<'J'
{ "branches": { "integration": null, "production": "main" } }
J
cat > docs/features/progress.json <<'J'
{
  "schema_version": 1,
  "prd": null,
  "features": [
    {
      "id": "F01",
      "slug": "soma",
      "title": "Soma de valores",
      "status": "spec",
      "wave": null,
      "dependencies": [],
      "issue": 1,
      "phases": [],
      "cycles": 0,
      "last_report": null,
      "updated_at": "2026-11-10T00:00:00Z"
    }
  ]
}
J
cat > "$F/spec.md" <<'J'
# Spec: F01 Soma de valores

*Gerada por `/sdd:spec` a partir da issue #1. Issue: #1. Complexidade: trivial.*

## 1. Contexto

Função `soma(valores)` em `src/soma.mjs` que devolve a soma de uma lista de números, e um comando `node src/cli.mjs 1 2 3` que imprime o resultado.

## 2. Escopo

**Incluído:**
- `soma(valores)`: lista vazia devolve 0; item que não é número lança `TypeError` com a mensagem `valor inválido: <item>`.
- CLI que lê os argumentos como números e imprime a soma.

**Fora de escopo:**
- Outras operações.

## 3. Arquitetura e componentes

| Arquivo | Novo/Alterado | Papel |
| ------- | ------------- | ----- |
| `src/soma.mjs` | Novo | função pura |
| `src/cli.mjs` | Novo | lê `process.argv` e imprime |

## 9. Estratégia de testes

| Arquivo de teste | Tipo | Alvo | Casos principais |
| ---------------- | ---- | ---- | ---------------- |
| `test/soma.test.mjs` | unitário | `soma` | lista com valores, lista vazia, item inválido |
| `test/cli.test.mjs` | integração | CLI | `1 2 3` imprime `6` |
J
cat > "$F/plan.md" <<'J'
# Plano: F01 Soma de valores

*Gerado por `/sdd:spec`. Cada fase vira um commit.*

## Fase 1/1 — Soma e CLI

**Objetivo:** `soma` e o CLI funcionando, com testes.

**Passos:**
1. **soma**: função pura em `src/soma.mjs` (spec § 2).
2. **CLI**: `src/cli.mjs` chama `soma` com os argumentos.

**Arquivos (~4):** `src/soma.mjs`, `src/cli.mjs`, `test/soma.test.mjs`, `test/cli.test.mjs`

**Arquivos de registro:** nenhum

**Testes:** `test/soma.test.mjs` (lista, vazia, inválido) e `test/cli.test.mjs` (`1 2 3` → `6`).

**Itens do contrato atendidos:** `CLI-SOMA-01`, `CLI-SOMA-02`

**Gates ao final:** `npm test`.
J
cat > "$F/contract.md" <<'J'
# Contrato: F01 Soma de valores

*Gerado por `/sdd:spec` a partir da issue #1. Não edite à mão.*

**Issue:** #1 · **Depende de:** nenhuma

## Pré-requisitos

**Serviços:**
- Node 22 no PATH.

## Gates

`npm test` passa.

## Coverage Manifest

| AC | Critério | Coberto por |
| -- | -------- | ----------- |
| AC-F01-1 | o comando imprime a soma dos números passados | `CLI-SOMA-01` |
| AC-F01-2 | valor que não é número é recusado com mensagem | `CLI-SOMA-02` |

## CLI

**Verificação:** rodar o comando no terminal e ler a saída e o código de saída.

### Soma

#### `CLI-SOMA-01` — soma os argumentos
- **Dado:** o projeto instalado
- **Quando:** `node src/cli.mjs 1 2 3`
- **Então:**
  - imprime `6`
  - sai com 0
- **Verificar:** fs

#### `CLI-SOMA-02` — argumento inválido
- **Dado:** o projeto instalado
- **Quando:** `node src/cli.mjs 1 x`
- **Então:**
  - a saída de erro contém `valor inválido: x`
  - sai com código diferente de 0
- **Verificar:** fs
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "docs(F01): spec, plano e contrato"
git switch -q -c feat/1

# 0001. Escrever os scripts sem dependências npm

- **Status:** aceita
- **Data:** 2026-10-16 (registro retroativo; regra em vigor desde a 0.1.0, 2026-10-01)
- **Relacionada a:** nenhuma

## Contexto

Os CLIs `forge`, `pm`, `gates`, `wt` e `harness` e os hooks do plugin `flow` rodam **dentro dos projetos consumidores**, a partir do cache de plugins do Claude Code ou de `harness install-bin`. Esses projetos usam npm, pnpm, yarn ou bun, e o plugin chega sem nenhum passo de instalação. Os hooks rodam a cada chamada de ferramenta, com timeout de 10 s no `guard`.

## Opções consideradas

1. **Só a biblioteca padrão do Node 22**: roda em qualquer projeto sem install. O preço é escrever à mão parsing de argumentos, YAML simples e chamadas ao `gh`.
2. **Dependências empacotadas (bundle com esbuild ou ncc)**: dá acesso ao ecossistema, mas exige um passo de build e um artefato versionado, e o código revisado deixa de ser o código que roda.
3. **Dependências instaladas no projeto consumidor**: polui o `package.json` dos projetos e depende do gerenciador de cada um.

## Decisão

Opção 1. O plugin precisa funcionar assim que é instalado, em qualquer gerenciador, sem build. O código que roda é o mesmo que foi revisado.

## Consequências

- **Melhora:** zero install, nenhuma superfície de supply chain nos plugins, startup rápido dos hooks.
- **Piora:** utilitários escritos à mão (`plugins/flow/scripts/lib/sh.mjs`, `parseArgs`), que precisam de teste próprio.
- **Passa a exigir:** Node ≥ 22 nos ambientes; revisão de qualquer `import` novo.

## Evidência

```bash
node --test --test-name-pattern="sem dependências" tests/repo.test.mjs
```

`ok 1 - sem dependências: só imports node:* ou relativos` (2026-10-16).

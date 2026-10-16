# 0003. Suportar só o GitHub como forge

- **Status:** aceita
- **Data:** 2026-10-16 (registro retroativo; decisão aplicada na flow 0.7.0, 2026-10-08, commit 67853b6)
- **Relacionada a:** [CHANGELOG.md § flow 0.7.0](../../CHANGELOG.md), [docs/forges.md](../forges.md)

## Contexto

Até a flow 0.6.0, o `forge` tinha dois drivers: GitHub (`gh`) e Gitea (API REST com o token do `tea`). O `harness ci` e o `harness deps` geravam arquivos para os dois (`.gitea/workflows/ci.yml`, Renovate por padrão no Gitea), e o piloto rodou em repos no Gitea.

Os projetos deixaram de usar o Gitea. O segundo driver passou a ser código sem usuário, mas cada recurso novo (estágios do CI, release, board) ainda teria de ser escrito e testado duas vezes.

## Opções consideradas

1. **Só GitHub**: um driver, um formato de workflow, Dependabot nativo. Repos fora do GitHub ficam sem suporte.
2. **GitHub e Gitea**: mais alcance, mas cada recurso novo (estágios do CI, release, board) precisa existir duas vezes.

## Decisão

Opção 1, porque nenhum projeto consumidor usa mais o Gitea. O driver `forge-gitea.mjs` e os geradores `.gitea/` saíram. Host fora de `github.com` ou `*.ghe.com` falha com uma mensagem clara.

## Consequências

- **Melhora:** metade do código de forge e de geração de CI.
- **Piora:** voltar a suportar outro forge exige reintroduzir a camada de drivers (`plugins/flow/scripts/lib/forge.mjs` mantém o ponto de extensão).
- **Passa a exigir:** projetos consumidores no GitHub.

## Evidência

```bash
node --test --test-name-pattern="remote fora do GitHub" tests/harness.test.mjs
```

O teste confirma que `harness ci` e `harness deps` falham com `forge não suportado: <host>; o harness só suporta GitHub`.

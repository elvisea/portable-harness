# 0002. Manter o núcleo agnóstico e levar o específico para config e overlays

- **Status:** aceita
- **Data:** 2026-10-16 (registro retroativo; em vigor desde a 0.1.0, 2026-10-01)
- **Relacionada a:** [docs/overlays.md](../overlays.md), [docs/naming.md](../naming.md)

## Contexto

O harness nasceu da fusão de kits por projeto (`aerobi-smoke-test`, `merge-aerobi` e outros; a tabela de renomeações está em `docs/naming.md`, já com nomes genéricos). Esses kits duplicavam o mesmo fluxo com nomes, boards, branches e portas fixos no texto. O marketplace aponta para `main` e, na época, era consumido por projetos de mais de uma organização. Desde 2026-10-16 só os projetos pessoais o consomem: a outra organização mantém um harness próprio (issue #1). A decisão continua valendo, porque o núcleo segue servindo projetos de stacks e configurações diferentes.

## Opções consideradas

1. **Núcleo genérico, com o específico no `.harness/config.json` e em overlays** (repo da org com perfil de `harness init` e arquivos físicos): um fluxo só para manter. Exige que tudo o que varia seja config.
2. **Um plugin por organização**: autonomia, mas o fluxo diverge e a correção feita num plugin não chega aos outros.
3. **Núcleo com ramificações por organização no texto**: simples no início, mas vaza nomes e acopla todos os projetos às decisões de um só.

## Decisão

Opção 1. Commands e skills chamam `forge`, `pm`, `gates` e `wt`, que leem a config do projeto. O que é de uma organização vira perfil ou overlay. Um overlay só ganha plugin próprio se tiver um command que não faça sentido no núcleo.

## Consequências

- **Melhora:** uma correção chega a todos os projetos; os nomes descrevem a ação, não o projeto.
- **Piora:** toda variação nova exige uma chave de config, com schema e teste.
- **Passa a exigir:** checar no review se não entrou nome de org, porta, domínio ou IP em `plugins/` ou `templates/`.

## Evidência

```bash
node --test --test-name-pattern="nomes de projeto" tests/repo.test.mjs
```

`ok 1 - núcleo sem nomes de projeto ou org nem IPs específicos` (2026-10-16, depois de remover duas menções em comentários de `config.mjs` e `approval.mjs`).

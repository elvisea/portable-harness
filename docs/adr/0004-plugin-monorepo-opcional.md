# 0004. Suporte a monorepo como plugin opcional, sem alterar os existentes

- **Status:** aceita
- **Data:** 2026-10-18
- **Relacionada a:** [ADR 0002](0002-nucleo-agnostico-e-overlays.md), [plugins/monorepo/README.md](../../plugins/monorepo/README.md)

## Contexto

Os projetos consumidores são um app por repo (API NestJS ou front Next.js). Surgiu um template de monorepo (pnpm workspaces + Turborepo) com API, front e um pacote de contratos Zod compartilhado. Parte do que ele precisa não existe no harness (grafo de workspaces, catálogo, contratos entre apps, deploy por app), e parte diverge do padrão atual: o `stack:nestjs` manda DTO com `class-validator`, e o template valida com Zod via `nestjs-zod` para compartilhar o schema com o front; o lint do template é Biome, não ESLint + Prettier.

O marketplace aponta para a `main`: qualquer mudança nos plugins existentes chega a todos os projetos na próxima atualização.

## Opções consideradas

1. **Plugin novo `monorepo`, opcional, no mesmo marketplace**: nada muda para quem não o ativa; reaproveita `flow`, `stack`, `sdd` e `qa`; a unificação futura é mover skill de um plugin para outro.
2. **Alterar `stack` e os geradores do `harness` para entender monorepo**: um lugar só, mas muda comportamento de projetos que não são monorepo e exige migração (Zod × `class-validator`).
3. **Um harness separado (fork) para monorepo**: liberdade total, mas duas cópias do `flow` (hooks, `gates`, `forge`) divergindo, conflito de nome de marketplace e correções feitas duas vezes. É a opção 2 que o ADR 0002 rejeitou.

## Decisão

Opção 1. O plugin `monorepo` traz as skills `workspace`, `contracts`, `scaffold`, `biome` e `deploy`, o CLI `workspace-check` (Node puro, sem dependências) e modelos (`biome.json`, `deploy.sh`, regras por caminho). Nenhum arquivo dos plugins existentes, do `cli/` ou dos `templates/` do núcleo muda.

As divergências com o `stack` ficam no plugin novo e valem só com ADR no projeto: o `monorepo:contracts` substitui a seção de DTO do `stack:nestjs`, e a regra `nest-dto-zod.md` substitui a `nest-dto.md`. As descrições das skills apontam umas para as outras (gatilho e anti-gatilho) para não disputarem o mesmo pedido.

## Consequências

- **Melhora:** projetos monorepo ganham checagem determinística do grafo e guias verificados (variáveis no Turbo 2, `ZodSerializerInterceptor`, overrides do Biome, `pnpm deploy`); os demais não mudam.
- **Piora:** duas skills tratam DTO de Nest (`stack:nestjs` e `monorepo:contracts`), separadas só pela existência do pacote de contratos e do ADR do projeto. O `harness ci` e o `harness release` não geram workflows por app.
- **Passa a exigir:** quando o `stack` mudar uma regra que o `monorepo` cita (camadas, DTO, Docker do Next), revisar as referências do `monorepo`. Unificar no futuro (perfil `monorepo` no `harness init`, CI por app gerado) vira um ADR novo.

## Evidência

```bash
node --test tests/monorepo.test.mjs
node plugins/monorepo/scripts/workspace-check.mjs --root <monorepo> --graph
```

`# pass 20`, `# fail 0` (2026-10-18, depois da revisão independente do código). O `workspace-check` passou limpo no template (3 workspaces) e acusou os erros plantados nos testes (protocolo, app como dependência, ciclo, import não declarado, import relativo entre workspaces, catálogo).

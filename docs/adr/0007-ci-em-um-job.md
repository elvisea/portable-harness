# 0007. CI em um job por workflow

- **Status:** aceita
- **Data:** 2026-11-10
- **Relacionada a:** #212, `harness ci` (`cli/lib/ci.mjs`), `monorepo:deploy` (`references/ci.md`)

## Contexto

O `harness ci`, com a chave `ci`, gerava três jobs encadeados por `needs`: `security` → `quality` → `test`. O modelo de workflow por app do `monorepo:deploy` tinha `quality` (Biome) e `gates` em jobs separados. Os projetos rodam a CI em runner self-hosted (`vars.CI_RUNNER`), em geral 1 ou 2 runners num host pequeno.

Medido em dois monorepos consumidores, num host de 4 núcleos com 1 ou 2 runners por projeto:

- o job de Biome executava em ~19 s depois de 4 a 7 min de fila (mediana);
- um PR passava de 14 min (mediana) a 40 min (p90) da criação ao fim, quase tudo de fila;
- o setup de cada job (checkout, setup e install com o store quente no runner) ficava abaixo de 30 s.

Com poucos runners, jobs "em paralelo" viram fila, e estágios encadeados voltam para a fila a cada `needs`. O custo é a espera, não o install repetido.

## Opções consideradas

1. **Um job só**, com os passos na ordem security → gates → testes com services: uma vaga na fila e um install por execução, e a primeira falha interrompe o resto. Perde o paralelismo quando sobra runner e o nome do estágio que falhou (o passo continua com nome).
2. **Manter os estágios** e só mandar o leve (security) para o `ubuntu-latest`: menos espera no self-hosted, mas gasta cota de minutos em repo privado e mantém duas esperas.
3. **Manter os estágios** e aumentar os runners: o host não comporta.

## Decisão

Opção 1, no `harness ci` e no modelo do `monorepo:deploy`.

- `harness ci` com a chave `ci` gera o mesmo job `Gates` do caso sem a chave, na ordem install → audit (ou o gate `security`) → Trivy → `preSteps` → gates → testes com `services`. Os `services` ficam no job.
- O isolamento de variáveis passa do job para o passo: `ci.qualityEnv` vai em cada passo dos gates e dos `preSteps`, e `ci.env` em cada passo de teste. A `DATABASE_URL` dos services continua fora do build, e a `API_URL` do build continua fora dos testes.
- O workflow por app do `monorepo:deploy` tem um job `verify` e um `concurrency` do workflow, que cancela a execução anterior do PR e da integração e nunca a da produção (deploy). O push na integração continua: sem merge queue nem "exigir branch atualizado" (repo privado no plano Free), é a única verificação do código integrado.

## Consequências

- **Melhora:** um PR ocupa uma vaga por workflow, e a falha barata (lint, audit) aparece sem esperar a fila de outro job.
- **Piora:** com runner sobrando, a execução leva a soma dos passos. O check do PR tem um nome só (`Gates` ou `verify`), e quem usava os nomes `security`, `quality` e `test` como check obrigatório precisa trocar.
- **Passa a exigir:** projeto que já tem o `ci.yml` gerado roda `harness ci --yes` para regenerar.

## Evidência

```bash
node --test tests/harness.test.mjs --test-name-pattern "^ci:"
```

Os testes conferem um job só, a ordem dos passos, os `services` no job e o env por passo.

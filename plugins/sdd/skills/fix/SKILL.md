---
name: fix
description: Corrige só os itens FAIL e BLOCKED do último eval-report de uma feature (ou os gates vermelhos que ele apontou), roda os gates e grava um único commit fix(F<ID>) - ciclo <N>, atualizando cycles no progress.json. Use depois de um sdd:evaluate com status failure, ou quando pedirem para "corrigir as falhas da avaliação" de F03. NÃO use sem relatório de avaliação (use sdd:evaluate), para CI vermelha de PR (use flow:pr-watch), para bug fora de feature com contrato (use /flow:ship) nem para mudar o escopo ou o contrato (regenere com sdd:spec).
argument-hint: "<F03 | #42 | docs/features/F03-…> [--report caminho] [--cycle N]"
---

# Fix

Passada corretiva e cirúrgica: lê o que a avaliação reprovou, mexe no mínimo para os itens passarem e entrega **um** commit. Não reavalia: o veredito vem do próximo `/sdd:evaluate`.

## 1. Resolver

1. Pasta da feature (`F03`, `#42` via `docs/features/progress.json`, ou caminho).
2. Relatório: `--report`, ou o mais recente: `ls -t <pasta>/eval-report-*.md | head -1`. Nenhum: pare e indique `/sdd:evaluate <id>`.
3. `**Status:** success` no relatório: nada a corrigir, pare.
4. Ciclo `N`: `--cycle`, ou `cycles + 1` do `progress.json`.
5. Branch: não pode ser a de integração nem a de produção (`.harness/config.json`). Árvore limpa, exceto o próprio relatório não commitado.

## 2. Carregar só o necessário

- Do relatório, as seções **Gates** e **Falhas para o fix** (ID, esperado, observado, causa provável, onde olhar) e a evidência dos itens reprovados. Relatório grande: peça ao agente `context-reader` só essas seções.
- Do `contract.md`, o corpo de cada item reprovado, o "Dado comum" da capacidade e as entradas de **Pré-requisitos** que esses itens usam.
- Da `spec.md`, só as seções que tocam esses itens (componentes, API/UI, dados, erros).
- Não leia o `plan.md`, nem pastas de outras features.

Itens `MANUAL` não são corrigidos aqui: são revisão humana.

## 3. Diagnosticar

| Situação | Onde olhar primeiro |
| -------- | ------------------- |
| Gates vermelhos | o gate e as linhas de erro no relatório; reproduza com `gates --only <gate>` |
| `API-` FAIL | controller/rota, DTO e validação, service, repositório, filtro de exceção |
| `JOB-` FAIL | handler da fila ou do cron, registro do processador, efeito no banco ou no disco |
| `UI-` FAIL | página ou componente, estado, chamada à API, texto exibido |
| `E2E-` FAIL | a costura entre web e API (rota, cookie, CORS, URL base) |
| BLOCKED por pré-requisito | o artefato que falta: seed (`alice`), fixture no caminho declarado, chave no `.env.example` ou config de teste, migration |
| BLOCKED por ambiente (app não sobe) | o log no relatório: erro de boot, env ausente, migration quebrada |

Esperado 201 e observado 500: leia o corpo do erro na evidência e siga até a exceção. Observado 404: rota ausente ou caminho errado.

Causa que a evidência do relatório não explica, ou primeira correção que não resolveu: siga a skill `flow:debug` (reproduzir, rastrear até a causa raiz, teste que falha antes da correção). Não troque código por tentativa: cada tentativa gasta uma das 3 do passo 5.

## 4. Corrigir

- **O menor conjunto de mudanças** que faça os itens passarem. Nada de refatorar o que não falhou.
- **Contrato manda no observável; spec manda na estrutura.** Corrija o código, não a expectativa.
- Teste existente que afirma o formato antigo e contradiz o contrato: ajuste o teste. Teste novo que cubra a regressão é bem-vindo, se for barato.
- **Framework primeiro:** correção que precisa de infraestrutura (rate limit, CSRF, hashing, cifra, transação, auth, fila, cache) usa a solução da doc oficial do framework (Context7 quando disponível, senão a página), na ordem de decisão do `qa:deps-update` → `references/adoption.md` e com o anel da tabela da skill de stack (no NestJS, `stack:nestjs` → "Framework primeiro"). Achado ou falha que cita a solução oficial pelo nome: aplique essa solução; a implementação própria não é alternativa equivalente. Desviar exige motivo registrado (ADR do projeto ou spec § 8): com usuário presente, pergunte; **sem usuário** (subagente ou sessão `claude -p`, sem ninguém para responder; um orquestrador interativo pergunta, mesmo com `--yes`, que autoriza commits, não desvios), não escreva a implementação própria, registre como **[hipótese]** nas pendências e termine com `aborted` e o motivo.
- Migration: edite o schema do projeto e gere a migration com o comando do projeto (`pm exec prisma migrate dev --name …` só se não for interativo; senão, registre o comando que falta rodar).
- **Nunca** edite `contract.md`, `spec.md`, `plan.md` nem relatórios. Se a correção exige mudar o contrato (o item está errado ou o escopo mudou), pare e diga: o caminho é ajustar o PRD ou a issue e rodar `/sdd:spec <id> --regen`.
- Proibido enfraquecer gate ou teste para passar (regras do `/flow:gates`).

## 5. Validar

1. `gates --only <gate>` nos gates afetados, depois `gates` completo.
2. Quando der, reproduza o item rapidamente (o `curl` do relatório, ou abrir a tela) para ver o comportamento novo.
3. Vermelho: leia, ajuste, rode de novo. **Até 3 tentativas.** Esgotou: **sem commit**, árvore fica suja para inspeção, status `gates-failed`.
4. Falha pré-existente (fora dos arquivos tocados e já vermelha antes): registre e não conte como tentativa.

## 6. Commit

Seguindo `/flow:commit` (já autorizado quando chamado pelo `/sdd:loop`; avulso, mostre a mensagem e confirme):

```
fix(<F03>): ciclo <N> — <resumo curto do que foi corrigido>

Itens: API-UPLOAD-02, UI-UPLOAD-03.
Relatório: docs/features/F03-upload-de-video/eval-report-<run_id>.md

<linha de coautoria do agente>
```

- `git add` só dos arquivos tocados e do relatório que motivou o ciclo. Nada de `git add -A`, `--no-verify` ou `--amend`.
- Um commit por execução. Não faça push (o `/flow:pr` faz).

Depois do commit, atualize **só a entrada da feature** no `progress.json`: `cycles: N`, `status: "in-progress"`, `updated_at`.

## 7. Relatório

```
F03 fix ciclo 2 — fixed | gates-failed | aborted
Itens tratados: API-UPLOAD-02, UI-UPLOAD-03
Arquivos: apps/api/src/videos/videos.controller.ts, apps/web/app/upload/page.tsx
Commit: a1b2c3d (ou nenhum)
Gates: OK (ou gate e erro)
Pendências: <comando de migration a rodar, item que depende de decisão humana>
Próximo passo: /sdd:evaluate F03 (ou only failed)
```

- `fixed`: commit feito, gates verdes.
- `gates-failed`: 3 tentativas sem verde; sem commit.
- `aborted`: correção exigiria mudar contrato ou escopo, desviar da solução oficial sem ADR (sem usuário para decidir), ou faltou insumo (relatório, pasta, branch).

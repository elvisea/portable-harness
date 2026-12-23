# sdd — spec-driven development

Leva uma ideia até um PR verificado: PRD por entrevista, spec/plano/contrato por feature, implementação por fases, avaliação independente contra o contrato e correção em ciclos. Usa as ferramentas do plugin `flow` (`forge`, `pm`, `gates`, `wt`) e os commands dele para commit e PR.

## Fluxo

```
/sdd:prd ──► docs/PRD.md + docs/features/progress.json  (F01..Fnn, AC-Fxx-n, ondas; issues opcionais)
   │
   ▼
/sdd:spec F03 ──► docs/features/F03-<slug>/{spec,plan,contract}.md
   │                (ou /sdd:spec #42 sem PRD; /sdd:spec prontas ou onda 2 em batch)
   ▼
/flow:start 42 (ou forge start 42 --type feat --worktree)
   │
   ▼
/sdd:implement F03 ──► 1 commit por fase, gates ao fim de cada fase
   │
   ▼
/sdd:evaluate F03 ──► eval-report-<ISO>.md (agente evaluator: PASS/FAIL por item)
   │        │
   │     failure
   │        ▼
   │   /sdd:fix F03 ──► commit fix(F03): ciclo N — … ──► /sdd:evaluate de novo
   │
 success
   ▼
/flow:pr ──► pr-watch ──► /flow:merge
```

`/sdd:loop F03` faz implement → evaluate → fix → evaluate sozinho (orçamento de 3 ciclos, para quando a mesma falha se repete) e abre o PR só com `success` e, em feature com tela, com a aprovação visual do dono (prints em 360 px com toque e em desktop; sem ninguém para aprovar, a feature fica `awaiting-visual-approval` e o PR espera). Uma feature parada de propósito (parecer pendente, decisão de produto) fica `parked` no `progress.json`, à mão: o loop não a pega e ela só segura quem depende dela. `/sdd:loop prontas` roda em paralelo, um worktree por feature, toda feature com spec cujas dependências diretas estão `done`, sem esperar a onda inteira (`/sdd:loop onda 2` restringe a uma onda).

`/sdd:adr` registra decisões de arquitetura com evidência verificável, em qualquer ponto do fluxo.

## Peças

| Tipo | Nome | Para quê |
| ---- | ---- | -------- |
| skill | `prd` | entrevista e PRD com plano de medição (AARRR), features, critérios de aceite e ondas |
| skill | `spec` | spec, plano e contrato Dado/Quando/Então de uma feature |
| skill | `implement` | implementação fase a fase, um commit por fase |
| skill | `evaluate` | veredito do contrato pelo agente `evaluator` |
| skill | `fix` | correção só do que a avaliação reprovou |
| skill | `loop` | orquestração com orçamento, circuit breaker, journal e PR |
| skill | `adr` | decisão de arquitetura numerada, com evidência |
| agente | `evaluator` | avaliador read-only (HTTP, navegador, banco, filesystem) |
| agente | `context-reader` | extrai só o trecho pedido de PRD, spec, contrato ou relatório |
| CLI | `contract-check` (`scripts/contract-check.mjs`; no terminal, via `harness install-bin`) | confere contrato, plano e spec sem interpretar o texto (estrutura, IDs, portão de cobertura, manifest, pré-requisitos, fases, sobra do modelo, adjetivo sem medida); exit 1 com erro. `contract-check --rules` lista as regras |
| script | `ready` (`node scripts/ready.mjs`, sem atalho no terminal) | lista as features prontas para o `spec` ou o `loop` (dependências diretas `done`, sem olhar a onda) e, com `--check F21 F22`, recusa o lote só quando uma depende de outra da lista |

Modelos dos artefatos: `templates/sdd/` do agent-harness (cópias em `skills/*/references/`; mantenha os dois iguais).

## Artefatos no projeto

```
docs/
  PRD.md
  adr/README.md, adr/0001-<slug>.md
  features/
    progress.json                       # status por feature: todo → spec → in-progress → eval-failed → awaiting-visual-approval → done; parked = parada de propósito
    F03-<slug>/
      spec.md  plan.md  contract.md     # contract.md é gerado: não edite à mão
      eval-report-<ISO>.md              # um por avaliação
      eval-<run_id>/                    # screenshots
      screens/<ISO>/                    # prints aprovados pelo dono (feature com tela)
      orchestration-<ISO>.md            # journal do /sdd:loop
```

## Quando **não** usar

- **Bug pequeno, ajuste de texto, chore, dependência, CI**: só `/flow:ship` (ou `/flow:start` → `/flow:commit` → `/flow:pr`).
- Mudança sem critério de aceite verificável: escreva os critérios na issue primeiro, ou siga sem sdd.
- Spike ou protótipo descartável: o contrato custa mais do que o código.
- Revisão de código: `/flow:review`. Smoke de tela sem contrato: `qa:smoke`.

## Requisitos

- Plugin `flow` instalado (`forge`, `pm`, `gates`, `wt` no PATH) e `.harness/config.json` no projeto.
- Para itens `UI-`/`E2E-`: chrome-devtools-mcp habilitado (plugin `qa` ou configuração do usuário, com o servidor chamado `chrome-devtools`). Sem ele, esses itens saem `BLOCKED`.

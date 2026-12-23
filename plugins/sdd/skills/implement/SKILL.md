---
name: implement
description: Implementa uma feature a partir do plan.md, fase a fase - testes primeiro (vistos falhando) e depois o código, gates ao fim de cada fase, um commit por fase em Conventional Commits (regras do /flow:commit), pré-requisitos do contrato produzidos junto (fixtures, seed, configuração), progress.json atualizado e relatório de prontidão contra o contract.md. Use depois do sdd:spec, quando pedirem para implementar F03 ou a issue que já tem spec. NÃO use sem spec/plan/contract (rode sdd:spec), para corrigir falhas de avaliação (use sdd:fix), para verificar o contrato (use sdd:evaluate) nem para mudança pequena sem spec (use /flow:ship).
argument-hint: "<F03 | #42 | docs/features/F03-…> [--from-phase N | --phase N] [--yes]"
---

# Implement

Escreve o código de uma feature seguindo o `plan.md`. Não verifica os itens do contrato: isso é do `/sdd:evaluate`. Aqui o trabalho é deixar o contrato **exercitável** e os gates verdes, com um commit por fase.

## 1. Resolver e checar

1. Resolva a pasta `docs/features/<id>-<slug>/` a partir de `F03`, `#42` (via `issue` no `docs/features/progress.json`) ou caminho. Faltou `spec.md`, `plan.md` ou `contract.md`: pare e indique `/sdd:spec <id>`. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/contract-check.mjs" <pasta>` (se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use o caminho absoluto desta skill + `../../scripts/contract-check.mjs`; o script não roda: pare e informe, não siga sem validar): exit diferente de 0 é contrato, plano ou spec malformado (ou ausente), então pare e indique `/sdd:spec <id> --regen`.
2. **Branch:** leia `branches` em `.harness/config.json`. Na branch de integração ou de produção, pare: o trabalho começa com `/flow:start <issue>` (ou `forge start <issue> --type feat --worktree`). A branch da feature segue o padrão do flow (`feat/<issue>`).
3. **Árvore limpa:** `git status --porcelain` vazio, ou só arquivos desta feature. Mudança alheia: pergunte antes de seguir.
4. **Dependências:** toda dependência da feature com `status: "done"` no `progress.json`. Faltou alguma: pare, a menos que a pessoa confirme.
5. **Autorização de commit:** este fluxo grava um commit por fase. Se a pessoa não autorizou ainda (`--yes`, `/sdd:loop` ou pedido explícito), confirme uma vez: "Vou implementar N fases com um commit por fase. Sigo?".
6. Atualize a entrada da feature no `progress.json`: `status: "in-progress"`, `updated_at`. Só essa entrada.

## 2. Ler o contexto

Leia **inteiros** `contract.md` e `plan.md`. Da `spec.md`, leia as seções que cada fase cita (use o agente `context-reader` se a spec for longa). Leia também `AGENTS.md`, `.harness/review.md`, `.harness/testing.md` (como este projeto testa: camada, montagem, mocks; se não existir, siga os testes vizinhos e o padrão da skill de stack) e os ADRs citados na spec.

**Desempate:**
- **Contrato manda no comportamento observável** (status, corpo, código de erro, texto na tela, efeito persistido). Spec diz uma coisa e um item diz outra: siga o item e registre o desvio.
- **Spec manda na estrutura interna** (caminhos, nomes, colunas não observáveis, libs), dentro do padrão de stack. Plano que foge da skill de stack sem ADR em `docs/adr/` que o autorize (confira antes; no NestJS, um controller e um service para o módulo inteiro, em vez de um por caso de uso, como manda o `stack:nestjs`; no Next.js, feature sem níveis atômicos ou página sem template, como manda o `stack:nextjs`): siga a skill de stack e registre o desvio no relatório.
- Teste: "quem verifica de fora perceberia a diferença?" Sim: contrato. Não: spec.

## 3. Fases

Para cada fase do `plan.md`, em ordem (ou a partir de `--from-phase N`).

**`--phase N`** (sub-issue de fase, chamado pelo `/sdd:loop --by-phase`): execute só a fase N e pare. As fases anteriores precisam ter commit na branch (vieram da epic): faltou alguma, pare com `parado na fase N` e diga qual falta. A verificação final (§ 4) só roda se N for a última fase; nas outras, o status é `phase-done` e o relatório traz só a fase (commit, gates, itens do contrato, desvios).

1. **Já feita?** `git log --oneline -30 --grep "(<F03>): fase <N>/"`. Achou: pule e informe.
2. **Teste primeiro.** Para cada teste listado na fase e cada item do contrato que ela cobre, escreva o teste **antes** do código e rode-o (`gates --only test` ou o runner no arquivo): ele precisa **falhar pelo motivo esperado** (rota ou função ausente, asserção). Passou sem o código, ou falhou por outro motivo (import quebrado, fixture faltando): o teste não verifica o item, ajuste antes de seguir. Fase sem comportamento testável (migration, config, docs) pula este passo e diz isso no relatório.
3. **Implemente** o mínimo para os testes da fase passarem e refatore com eles verdes. Teste que continua vermelho por motivo que não é óbvio: siga a skill `flow:debug` em vez de mudar o código por tentativa. No Next.js, componente usado por duas features sobe para `components/`, e padrão repetido em três lugares (regra de três) vira componente, na feature ou em `components/` se for entre features. Siga os padrões do projeto (`AGENTS.md`, módulo de referência em `stack.reference`) e a skill de stack da camada que a fase toca: `stack:nestjs` (estrutura por caso de uso e camadas de dados) e `stack:nextjs` (MVVM, níveis atômicos, templates e shadcn/ui). Leia o `references/architecture.md` dela antes do primeiro arquivo da fase.
   **Framework primeiro:** antes de escrever infraestrutura própria (rate limit, CSRF, hashing, cifra, transação, auth, fila, cache, agendamento, config), consulte a doc oficial do framework na versão instalada (Context7 quando disponível, senão a página) e use a solução que ela indica, na ordem de decisão do `qa:deps-update` → `references/adoption.md` e com o anel da tabela da skill de stack (no NestJS, `stack:nestjs` → seção "Framework primeiro" e `references/packages.md`). A `spec.md` § 8 já pode ter escolhido a solução: siga-a. Desviar dela, ou escrever a própria onde a doc tem solução, exige motivo registrado (ADR do projeto ou spec § 8): com usuário presente, pergunte antes; **sem usuário** (subagente ou sessão `claude -p`, sem ninguém para responder; um orquestrador interativo pergunta, mesmo com `--yes`, que autoriza commits, não desvios), registre como **[hipótese]** nos desvios do relatório e pare a fase (status `parado na fase N`), sem escrever a implementação própria.
4. **Pré-requisitos do contrato** que a fase naturalmente produz (migration, seed de `alice`, fixture, chave no `.env.example`) entram nesta fase, não no fim. **Feature de IA** (itens com **Roteiro**): o roteiro declarado em Fixtures e o mecanismo do modelo falso com a trava de produção e o teste dela (no NestJS, `stack:nestjs` → `references/ai-eval-fake.md`, se o projeto ainda não o tem) são pré-requisitos como os outros. Sem eles, o avaliador marca os itens `BLOCKED`.
5. **Exercite** o que testes unitários não cobrem: suba o app com `pm run dev` na raiz do worktree (ou o comando do `AGENTS.md`) e chame a rota com `curl`. Feature de IA: suba com as chaves do modelo falso (`AI_EVAL_ENV=1 AI_FAKE_SCRIPT=<roteiro> pm run dev`), senão o `curl` chama o provedor real. Prefira o script `dev` do projeto (`pm run dev`) a um atalho como `pm exec turbo run dev --filter=…`: é o script que costuma carregar o env do worktree. Confira que a porta é a do `wt env`. Na porta base do checkout principal, o dev está sem o env do worktree e provavelmente usa o banco errado; o `wt stop` e o `wt ls` avisam. Grave o log e o PID com o nome do worktree, como `${TMPDIR:-/tmp}/dev-<issue>.log`, nunca com um nome fixo: o scratchpad é compartilhado entre os subagentes de worktrees diferentes. Para tela coberta por itens `UI-`/`E2E-`, abra no navegador (chrome-devtools-mcp ou `qa:smoke` do plugin qa). Não deu para subir: registre como pendência, não declare a fase pronta por fé. Porta da config faltando no worktree: `wt sync`, nunca edite o env. Ao terminar, encerre só o que você subiu (o PID do processo em segundo plano, ou `wt stop`); nunca `pkill`/`killall` por nome, que derruba o dev de outros worktrees.
6. **Gates:** leia o código de saída do próprio `gates`, sem pipe na frente (`gates > <log> 2>&1; G=$?`; com `| tail`, o `$?` é do `tail`). `gates --fast` enquanto trabalha; ao fim da fase, os gates que o plano pede (padrão: `gates` completo). Falhou por causa desta fase: corrija e rode `gates --only <gate>` até passar, depois `gates`. Até **3 tentativas**; esgotou, pare a execução (status `parado na fase N`).
   - Falha pré-existente (já falhava antes, em arquivo não tocado): registre e não conte como tentativa.
   - Proibido contornar gate: nada de desligar regra, `@ts-ignore`, `any`, pular ou enfraquecer teste (regra do `/flow:gates`).
7. **Commit** seguindo `/flow:commit` (já autorizado no passo 1.5):
   - `git add <arquivos da fase>` (nunca `git add -A`), sem `--no-verify`, sem `--amend`.
   - Mensagem:
     ```
     feat(<F03>): fase <N>/<M> — <nome da fase>

     Itens do contrato: API-UPLOAD-01, API-UPLOAD-02.
     <desvios relevantes, se houver>

     <linha de coautoria do agente>
     ```
   - Fase só de testes, refactor ou docs usa o tipo correspondente (`test(F03): …`). Dependência nova: commit `chore(deps): …` separado, com o lockfile gerado pelo `pm`. Migration em commit próprio quando o projeto separa.
   - A branch já foi publicada pelo `forge start`. Depois dos commits, push só no PR (`git push`).

**Nunca altere `contract.md`.** Item parece errado ou impossível: pare e explique. O caminho é ajustar o PRD ou a issue e rodar `/sdd:spec <id> --regen`, ou registrar a decisão com `/sdd:adr`.

## 4. Verificação final

Depois da última fase:

1. **`gates` completo** (com build). Falha nova que não apareceu por fase é **regressão**: corrija (até 3 tentativas) com um commit `fix(<F03>): …`.
2. **Componentes:** todo arquivo da tabela de componentes da `spec.md` existe e cumpre o papel descrito. Faltou: liste.
3. **Pré-requisitos do contrato:** para **Estado**, **Fixtures** e **Configuração**, confirme que existe o artefato (seed que cria `alice`, arquivo de fixture com a forma declarada, chave no `.env.example` ou config de teste). Feature de IA: o roteiro tem uma regra para cada item com **Roteiro**, e a app sobe com `AI_EVAL_ENV=1` e `AI_FAKE_SCRIPT` e loga `AI fake models active`. Faltou e dá para produzir agora: commit `chore(<F03>): pré-requisito do contrato — <apelido>`. Serviços e dependências externas ficam para quem avalia.
4. **Prontidão por critério:** para cada linha do Coverage Manifest, marque `~ pronto` (gates verdes, pré-requisitos ok, componentes completos) ou `✗ bloqueado: <motivo>`. Isto **não** é veredito: o veredito é do `/sdd:evaluate`.
5. **Aprovação visual** (feature com tela: item `UI-` ou `E2E-` no contrato, ou diff com tela pelo critério do `/flow:pr` § Aprovação visual), ao fim da última fase que toca tela, depois dos passos 1 a 4. Chamado pelo `/sdd:loop` (o prompt avisa), pule: o loop aprova antes do PR, com o contrato verde, porque o fix ainda pode mudar a tela. Siga os passos 1 a 6 do `/flow:pr` § Aprovação visual: prints de cada tela nova ou alterada em 360 px com toque e em desktop, nos dois temas se houver, em `<pasta>/screens/<ISO>/`, mostrados ao usuário com a referência de `ui.designSystem.references` ao lado, e espere o OK.
   - **OK:** commit `docs(<F03>): aprovação visual` com a rodada aprovada e a entrada da feature no `progress.json` com `"visual_approval": {"at": "<ISO>", "commit": "<sha do código aprovado>", "screens": ["/rota"], "dir": "<pasta>/screens/<ISO>/"}`. O `/flow:pr` põe a linha `Aprovação visual:` no corpo a partir dela.
   - **"Ajusta X":** volte ao § 3 com o ajuste (teste quando muda comportamento, código, gates, commit `fix(<F03>): ajuste visual — <resumo>`) e faça uma rodada nova.
   - **Sem usuário** (subagente ou sessão `claude -p`, sem ninguém para responder; um orquestrador interativo pergunta, mesmo com `--yes`, que autoriza commits, não desvios): grave os prints, ponha `visual_approval` na entrada com `at: null` (e `dir`, `commit`, `screens`), mantenha `status: "in-progress"` (o contrato ainda não foi avaliado; o `/sdd:evaluate` com `success` passa a entrada para `awaiting-visual-approval`) e termine com o status `awaiting-visual-approval`. Quem retomar com o usuário presente mostra os prints e grava o OK.

Status final:
- `success`: tudo acima verde.
- `incomplete`: falta componente ou pré-requisito, ou algum critério bloqueado.
- `regressions`: gates vermelhos que não deu para resolver.
- `parado na fase N`: a execução parou nas fases.
- `phase-done`: com `--phase N`, a fase N foi commitada com gates verdes e não é a última.
- `awaiting-visual-approval`: tudo verde, prints gravados, sem ninguém para aprovar (passo 5).

Atualize o `progress.json`: mantenha `status: "in-progress"` (o `done` vem só do evaluate) e `updated_at`.

## 5. Relatório

```
F03 Upload de vídeo — success | incomplete | regressions | parado na fase N | awaiting-visual-approval
Branch: feat/42 · Fases: 3/3 commitadas (a1b2c3d, d4e5f6a, 0b1c2d3)
Gates: OK (ou o gate que falhou)

Critérios (prontidão preliminar; o veredito é do /sdd:evaluate):
~ AC-F03-1 [API-UPLOAD-01, UI-UPLOAD-01]
✗ AC-F03-3 [JOB-PROCESS-01] — bloqueado: fixture video-30s.mp4 não produzida

Aprovação visual: <data e telas | aguardando: <pasta dos prints> | sem tela | fica com o /sdd:loop>
Pendências: <componentes, pré-requisitos, verificações que não deu para rodar>
Desvios: <"spec dizia X, item API-UPLOAD-02 pedia Y, segui Y">
Próximo passo: /sdd:evaluate F03
```

## Regras

- Um commit por fase. Nada de commit gigante no fim, nem fase sem commit.
- Framework primeiro: infraestrutura própria onde a doc oficial tem solução só com ADR ou decisão na spec § 8 (§ 3, passo 3).
- Teste antes do código, visto falhando. Teste escrito depois, que nunca foi visto vermelho, não prova que verifica o item.
- Não verifique os itens do contrato como se fosse o avaliador, nem marque a feature `done`.
- Feature com tela não segue para o PR sem a aprovação visual do usuário (§ 4, passo 5); contrato verde não a substitui.
- Não edite `contract.md`, `spec.md` (fora de corrigir erro de digitação com OK) nem relatórios de avaliação.
- Nada de `.env*` real, segredo ou dado pessoal em commit ou mensagem.

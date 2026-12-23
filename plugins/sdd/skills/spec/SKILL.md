---
name: spec
description: Gera spec.md, plan.md e contract.md de uma feature (F03 do PRD ou número de issue) em docs/features/<id>-<slug>/. O contrato é Dado/Quando/Então agnóstico de stack, com itens API-/UI-/JOB-/E2E-, pré-requisitos e Coverage Manifest ligando cada critério de aceite aos itens. Com OK, fatia a feature em uma sub-issue por fase (épico). Aceita em modo batch uma onda ("onda 2"), uma lista ("F21 F22") ou as features prontas (dependências diretas done, "prontas") e funciona sem PRD, usando os critérios de aceite da issue. Use antes de implementar uma feature com critérios de aceite, ou para regenerar a spec depois de mudar o PRD. NÃO use para escrever o PRD (use sdd:prd), para implementar (use sdd:implement) nem para bug pequeno ou chore (use /flow:ship).
argument-hint: "<F03 | #42 | prontas | onda N | F04 F05> [--regen] [--auto]"
---

# Spec

Transforma uma feature em três arquivos irmãos, gerados juntos ou não gerados:

| Arquivo | Conteúdo | Modelo |
| ------- | -------- | ------ |
| `spec.md` | como: contexto, escopo, componentes, dados, API/UI, regras, casos de borda, decisões, testes | [references/spec.md](references/spec.md) |
| `plan.md` | ordem: fases pequenas, cada uma com arquivos, testes, itens do contrato e gates ao final | [references/plan.md](references/plan.md) |
| `contract.md` | promessa testável: pré-requisitos, gates, Coverage Manifest e itens Dado/Quando/Então | [references/contract.md](references/contract.md) e [references/contract-rules.md](references/contract-rules.md) |

Pasta: `docs/features/<id>-<slug>/`, ex.: `docs/features/F03-upload-de-video/`.

## 1. Resolver a entrada

| `$ARGUMENTS` | Fonte |
| ------------ | ----- |
| `F03` | `docs/PRD.md` § F03 e a entrada em `docs/features/progress.json` |
| `#42` ou `42` | se alguma feature do `progress.json` tem `issue: 42`, é ela. Senão, **modo issue**: `forge issue view 42` |
| `prontas`, `onda 2`, `F04 F05` | **modo batch** (ver abaixo) |

- **Modo issue (sem PRD ou feature fora dele):** a fonte é o corpo da issue. Os critérios de aceite são os itens da seção "Aceite", numerados na ordem como `AC-F<nn>-1…`. O ID é o próximo `F<nn>` livre no `progress.json` (crie o arquivo com só essa feature, se não existir, com `wave: null`). Issue sem critérios verificáveis: pare e proponha critérios para a pessoa aprovar.
- Slug: o do `progress.json`; sem ele, título em minúsculas, sem acento, espaços viram `-`, só `[a-z0-9-]`.
- Pasta já existe com os três arquivos e sem `--regen`: pergunte se é para regenerar. Com só um ou dois arquivos, regenere os três.

## 2. Pré-análise

1. **Dependências:** para cada dependência da feature, veja o `status` no `progress.json`. Alguma não está `done`: avise ("F05 depende de F04, ainda em `spec`. Continuar?") e siga só com OK.
2. **Fundação:** se o PRD lista features de Fundação e nenhuma está implementada, recomende começar por elas.
3. **Contexto do PRD sem carregar tudo:** peça ao agente `context-reader` a seção da feature (capacidades, experiência, erros, critérios `AC-F03-*`, critérios de integração que citam F03, requisitos `RNF-D*` aplicáveis) e as linhas do grafo.
4. **Descoberta no código** (obrigatória quando o repo não está vazio). Anote:
   - stack e layout (Next.js App Router, NestJS, monorepo `apps/*`), ORM e migrations, auth, formato de resposta e erro, validação;
   - testes: framework, onde ficam, **caminho de fixtures**, **mecanismo de seed**, **arquivo de configuração de teste**, mocks;
   - contratos anteriores em `docs/features/*/contract.md` (as convenções deles valem para este);
   - ADRs em `docs/adr/` que afetam a feature;
   - portas e URL: `.harness/config.json` (`app.url`, `worktree.ports`).
   - feature com tela: a referência de design system (no Next.js, `stack:nextjs` → `references/design-system.md`; `ui.designSystem` em `.harness/config.json`, se existir; sem nenhuma das duas, valem os mínimos do `contract-rules.md`), se o projeto tem tema escuro (classe `dark`, `next-themes`, `prefers-color-scheme`) e a ação primária de cada tela.
   - feature de IA: o módulo de modelos por nome, se o mecanismo do modelo falso já existe (no NestJS, `AI_FAKE_SCRIPT`, `stack:nestjs` → `references/ai-eval-fake.md`) e onde ficam os roteiros de contratos anteriores.
   - Repo vazio: as perguntas de stack entram na entrevista.
5. **Medição:** a feature cria ou altera uma **ação de conversão**, uma etapa do funil AARRR ([metrics.md](../prd/references/metrics.md) do `sdd:prd`)? Exemplos: cadastro, primeira ação-chave, compra, assinatura, toque no CTA principal, compartilhamento. Se não, siga. Se sim:
   - **Procure a fonte** da métrica dessa etapa, nesta ordem: o plano de medição do PRD § 4 (peça ao `context-reader` também essa tabela e a lista de eventos), uma tabela de negócio que a ação grava (a métrica sai por consulta: tem fonte) ou um evento já declarado no projeto (o enum de eventos do contrato da API). Projeto sem PRD ou sem lista de eventos: a falta da lista também é lacuna.
   - **Sem fonte, avise** ("F05 cria a compra, mas nada mede paywall → compra") e leve a decisão para a entrevista (§ 3), com duas opções, a primeira recomendada:
     1. **Medir nesta feature:** um critério de aceite novo, com o próximo número livre (`AC-F05-4: a compra grava o evento purchase_completed com o id da oferta`), proposto à pessoa. Aceito, ele entra no manifest e ganha um item como qualquer outro critério: `API-` quando o servidor grava o evento, `E2E-` quando o cliente dispara (toque, impressão), ID no formato do contrato (`API-COMPRA-01`), uma observação por linha no Então (evento gravado; cada propriedade) e `Verificar: db` (mais `http` ou `browser`). Valores reais, sem `<…>`. O evento entra na lista do projeto; se o critério veio de um PRD, sugira levá-lo ao PRD pelo `sdd:prd --update`.
     2. **Medir em outra feature:** uma nota na `spec.md` § 8 apontando a feature de medição do PRD que cobre a etapa, ou sugerindo criá-la pelo `sdd:prd --update`.

   A pessoa pode recusar as duas: é aviso, não bloqueio, e a escolha vai para a `spec.md` § 8. Com `--auto`: não crie critério nem item; registre a lacuna como **[hipótese]** na `spec.md` § 8 e cite-a no relatório (linha "Medição").

## 3. Entrevista (modo único)

Pergunte **uma coisa por vez**, sempre com a sua recomendação, só o que o PRD, a issue e o código **não** respondem: forma do schema, assinatura de rotas, nome de arquivos novos, escolha de lib sem padrão no projeto, casos de borda que o PRD não cobre, superfícies do contrato (tem UI? precisa de E2E?). Detalhe omitido no PRD ("upload em partes" sem tamanho da parte): pergunte, não suponha.

Com `--auto` (usado no batch): não pergunte. Aplique a recomendação, siga a convenção mais frequente do código e registre cada escolha como **[hipótese]** na `spec.md` § 8.

## 4. Gerar

Anuncie: "Gerando spec, plano e contrato…". Os arquivos vão para a pasta de rascunho do § 5, nunca direto para a pasta da feature.

- **spec.md**: siga o modelo. Profundidade proporcional à complexidade (trivial: omita dados e API se não houver). Sem código de implementação. Decisão relevante para além desta feature: sugira `/sdd:adr` e referencie o número.
  - **Spec que contraria o PRD, o documento de contexto ou um ADR:** a tabela de decisões não basta. Mostre a contradição e proponha, na mesma entrega, o ADR (`sdd:adr`) e a edição da fonte, para o documento não continuar dizendo o contrário. Com `--auto`: não contrarie a fonte. Siga-a, registre a alternativa como **[hipótese]** e sugira o ADR no relatório.
- **plan.md**: fases pequenas e revisáveis (trivial 1, simples 2, média 3–4, complexa 5–7). Cada fase compila e passa nos testes sozinha, porque vira **um commit**. **Orçamento: até ~30 arquivos por fase** (código, testes e docs contados), porque cada fase pode virar uma sub-PR revisável. Fase acima disso se divide por grupo de rotas, de telas ou de jobs; no NestJS, cada rota já custa ~6 arquivos (controller, service e docs, cada um com spec), então uma fase de API comporta ~4 rotas. Cada fase lista arquivos (com a contagem), os **arquivos de registro** que edita (índice de seed, catálogo de erros, schema, módulo raiz: os que conflitam entre branches paralelas; guia em `stack:nestjs` → `references/registry-files.md`), testes, itens do contrato atendidos e **componentes por nível** em feature de front (`features/<f>/components/{atoms,molecules,organisms}`, ou `components/` quando compartilhados, e o template de página usado) e **gates ao final** (`gates --fast` durante, `gates` antes do commit; a última fase roda `gates` completo com build). A última fase entrega os pré-requisitos do contrato (fixtures, seed, `.env.example`). Os caminhos seguem os nomes do módulo de referência (`stack.reference`) e a granularidade da skill de stack; quando os dois divergem e não há ADR em `docs/adr/` que autorize a referência, vale a skill: no NestJS, um `controllers/<acao>-<recurso>.controller.ts`, um `services/<acao>-<recurso>.service.ts` e um `docs/<acao>-<recurso>.docs.ts` por rota (`stack:nestjs`); no Next.js, componentes por nível atômico e página por template, salvo ADR da variante "pastas por área" (`stack:nextjs` → `references/architecture.md` §5 e §11); com `components.json`, componentes do shadcn/ui (`stack:nextjs`).
- **contract.md**: siga [references/contract-rules.md](references/contract-rules.md) à risca. A fonte dos itens são os critérios de aceite, capacidades, experiência e erros do PRD (ou da issue), não as escolhas internas da spec. Ordem de trabalho:
  1. filtre os critérios do escopo desta feature;
  2. escolha as superfícies (`API`, `JOB`, `UI`, `E2E`);
  3. gere itens por capacidade, cobrindo sucesso, erro e bordas;
  4. monte o Coverage Manifest;
  5. derive os Pré-requisitos dos apelidos usados nos itens.

  Feature com tela: os itens `UI-A11Y-` do bloco Acessibilidade e mobile, com as telas avaliadas e a linha `AC-<id>-A11Y` no manifest (`contract-rules.md` § Feature com tela), mesmo que a fonte não fale em acessibilidade e mesmo que peçam só para conferir se a tela abre. A `spec.md` § 5 lista as mesmas telas e cita a referência de design system.

  Feature de IA: itens sobre o comportamento em volta do modelo, cada um com a linha **Roteiro**, nunca sobre a qualidade do texto (`contract-rules.md` § Feature de IA). O roteiro é um pré-requisito do contrato: o plano o entrega junto com o mecanismo do modelo falso, se o projeto ainda não o tem, e a `spec.md` § 8 registra as linhas "IA: …".

  O cabeçalho em itálico avisa que o arquivo é gerado e que edição manual é sobrescrita.

## 5. Validar e gravar

Os três arquivos nascem numa pasta de rascunho dentro do repo, `docs/features/.<id>-<slug>.draft/` (uma por feature, também no batch; caminho literal, sem `mktemp`, para os comandos ficarem dentro do workspace e a autonomia aprová-los), e só vão para `docs/features/<id>-<slug>/` depois de validados:

1. Escreva `spec.md`, `plan.md` e `contract.md` no rascunho.
2. Rode `node "${CLAUDE_PLUGIN_ROOT}/scripts/contract-check.mjs" docs/features/.<id>-<slug>.draft` (se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use o caminho absoluto desta skill + `../../scripts/contract-check.mjs`; o script não roda: pare e informe, não siga sem validar). Ele confere o que não depende de interpretar o texto: estrutura, IDs, campos dos itens, **portão de cobertura**, manifest, "Usado por", declarações órfãs, itens do plano, orçamento por fase, **sobra do modelo** nos três arquivos (`<…>` do modelo, `TODO:`, `TBD`, `???`) e adjetivo sem medida no Então ou no manifest (`--rules` lista as regras).
   - **Exit 1:** não grave nada. Corrija no rascunho e rode de novo; se não convergir, mostre os erros (critério sem cobertura no formato do `contract-rules.md`) e pare.
   - Avisos não bloqueiam, mas cada um precisa de motivo (na própria fase, para o orçamento).
3. Confira à mão o que o script não cobre:
   - [ ] Todo apelido usado num item está declarado nos Pré-requisitos.
   - [ ] Nenhum pré-requisito depende de feature fora do fecho de dependências.
   - [ ] `spec.md` não tem tabela critério → teste (isso é do manifest).
   - [ ] Regeneração: itens que continuam existindo mantêm o ID.
4. Mova os três para a pasta da feature (`mkdir -p` dela e `mv` de cada arquivo), releia para confirmar e apague o rascunho (`rm -r docs/features/.<id>-<slug>.draft`, também quando parar no passo 2). Movimento que falhou no meio: devolva ao rascunho o que já foi movido, para não ficar um conjunto parcial. O rascunho nunca entra em commit.

Atualize a entrada da feature no `progress.json`: `status: "spec"` (só se estava `todo`), `slug`, `updated_at`. Não toque nas outras entradas.

## 6. Issue

- Feature sem issue: pergunte "Abro a issue de F03?". Com OK, crie como em `/sdd:prd` § Issues (título `feat(F03): <título>`, seção Aceite com os critérios e o caminho da pasta) e grave o número devolvido no `progress.json`.
- Feature com issue: só informe o número. O `forge` não edita issue; se o escopo mudou, sugira atualizar a issue à mão.

**Sub-issues por fase (épico).** Com issue e duas fases ou mais, pergunte: "Fatio F03 em N sub-issues, uma por fase (sub-PRs pequenas pelo `/sdd:loop --by-phase`)?". No `--auto`, só fatie se o pedido disser. Com OK:

1. Para cada fase, em ordem: `forge issue create --title "feat(F03): fase N/M — <nome>" --parent <issue da feature> --body-file -`, com o objetivo da fase, os itens do contrato, os arquivos de registro e `Parte de #<issue>. Plano: docs/features/<id>-<slug>/plan.md § Fase N/M.`
2. Registre a ordem na issue da feature, como no `/flow:epic`: `forge issue comment <issue> --body-file -` com "Sub-issues, na ordem: #51 (fase 1), #52 (fase 2)…".
3. Grave na entrada do `progress.json` `"phases": [{ "n": 1, "issue": 51 }, …]`. Regenerou com outro número de fases: avise que as sub-issues antigas precisam ser fechadas ou ajustadas à mão, e não crie duplicatas.

`forge issue create` saiu com 3 (stderr `#N criada, mas não ligada…`): a issue existe; use o número do stdout nos passos 2 e 3 e siga para as outras fases. Não recrie: rode o `forge issue link` que o stderr indica. Se falhar de novo, siga e liste no relatório a sub-issue sem vínculo.

## 7. Relatório

```
F03 Upload de vídeo (média) → docs/features/F03-upload-de-video/
Plano: 3 fases · Contrato: 11 itens (API 6, JOB 1, UI 3, E2E 1) · 7/7 critérios cobertos
Hipóteses: 2 (spec § 8) · Issue: #42 · Sub-issues: #51–#53 (ou "não fatiada")
Medição: compra → evento purchase_completed (API-COMPRA-01) (ou "sem ação de conversão" / "lacuna: <etapa> sem fonte")
Próximo passo: /flow:start 42 (ou forge start 42 --type feat --worktree) e depois /sdd:implement F03 (ou /sdd:loop F03)
               fatiada: /sdd:loop F03 --by-phase
```

A spec entra no PR da implementação, na branch da issue da feature. O `wt new <issue>` leva ao worktree os arquivos da feature ainda sem commit e a entrada dela no `progress.json`, sem tocar no checkout principal. Só copie à mão se ele não levou (issue sem feature no `progress.json`), e nunca apague a origem antes de conferir o destino (`/flow:worktree`, Pegadinhas). Se a pessoa quiser revisá-la e mesclá-la antes, num PR só de documentação, esse PR ganha issue própria (`docs(F03): spec de <título>`, com `Parte de #42`) e a branch leva o número dela: o merge de uma branch com o número da feature fecha a issue da feature (`/flow:start`, passo 1).

## Modo batch (onda ou lista)

1. Resolva a lista com o script (só lê o `progress.json`; sem `${CLAUDE_PLUGIN_ROOT}` expandido, use o caminho absoluto desta skill + `../../scripts/ready.mjs`):
   - `prontas`: `node "${CLAUDE_PLUGIN_ROOT}/scripts/ready.mjs" --stage spec`. Entram as linhas `✓` (status `todo`, dependências diretas `done`), qualquer que seja a onda. As linhas `…` (dependência `todo`, `in-progress` ou `parked`) ficam para depois; mostre-as.
   - `onda N`: o mesmo com `--wave N`. A onda não espera as anteriores: só as dependências de cada feature contam.
   - lista (`F21 F22`): `ready.mjs --check F21 F22`. Ondas diferentes não importam. Exit 1 (uma feature depende de outra da mesma lista, direta ou indiretamente): recuse só essa parte ("F26 depende de F21: gere F21 agora e F26 na próxima leva, a spec da dependente fica melhor com a dependência pronta") e ofereça seguir com as demais.
2. Para cada feature, marque: `nova`, `já tem spec (pular/regenerar?)`, `dependência faltando` ou `Fundação (sequencial)`.
3. Mostre o plano consolidado e pergunte uma vez: "Gero N specs com as recomendações aceitas automaticamente (`--auto`)? Abro as issues que faltam?". Sem "sim", não faça nada.
4. Despache um subagente `general-purpose` por feature, **todos na mesma mensagem** (em paralelo). Fundações vão uma de cada vez, antes das demais. Prompt de cada um:
   ```
   Invoque a skill sdd:spec com "F04 --auto" (se a Skill tool não estiver disponível,
   leia ${CLAUDE_PLUGIN_ROOT}/skills/spec/SKILL.md e siga para essa feature).
   Não pergunte nada: registre cada escolha como [hipótese] na spec.md § 8.
   Issue: <criar | não criar>. Devolva só: pasta, nº de fases, itens por superfície,
   critérios cobertos/total, hipóteses, issue, medição (ok | sem ação de conversão |
   lacuna: <etapa>), ou o erro que impediu a geração.
   ```
5. Consolide: `✓ F04 → docs/features/F04-…/`, `✗ F05 → <motivo>`. Falha de uma não cancela as outras. Liste à parte as lacunas de medição (`F04: lacuna em receita`), para a pessoa decidir depois.

## Regras

- Os três arquivos são gravados juntos ou nenhum.
- Nada de estimativa de tempo, nem código pronto na spec.
- `contract.md` não se edita à mão: comportamento mudou, regenere.
- Não invente convenção de fixture, seed ou configuração quando o projeto já tem uma.

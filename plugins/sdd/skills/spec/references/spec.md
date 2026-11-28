# Spec: <F03> <Nome da feature>

*Gerada por `/sdd:spec` a partir de `docs/PRD.md` § <F03> (ou da issue #<N>). Issue: #<N>. Complexidade: trivial | simples | média | complexa.*

## 1. Contexto

<O que será implementado e por quê, em termos técnicos. 2 a 4 parágrafos. Não repita o PRD: cite a seção.>

## 2. Escopo

**Incluído:**
- <capacidade>
- **Entrada (consome):** <dado vindo de F01: campos principais>
- **Saída (fornece):** <dado que F05 vai usar>

**Fora de escopo:**
- <o que fica para outra feature ou versão, com o ID quando houver>

## 3. Arquitetura e componentes

```mermaid
graph TD
  A[Usuário] --> B["apps/web/app/upload/page.tsx"]
  B --> C["POST /videos"]
  C --> D[VideosService]
  D --> E[(Banco)]
```

| Arquivo | Novo/Alterado | Papel |
| ------- | ------------- | ----- |
| `apps/api/src/videos/videos.controller.ts` | Novo | <responsabilidades> |
| `apps/web/app/upload/page.tsx` | Novo | <…> |

## 4. Modelo de dados

**Tabela `<nome>`** (ou modelo do ORM do projeto)

| Coluna | Tipo | Nulo | Padrão | Descrição |
| ------ | ---- | ---- | ------ | --------- |
| `id` | uuid | não | gerado | chave primária |

**Índices e restrições:** <índice, unique, FK com ON DELETE>

**Migration:** <nome e o que faz. Omita a seção se a feature não toca dados.>

## 5. API e UI

### `POST /<rota>`

- **Autenticação:** <sessão | JWT | pública>
- **Requisição:** `{ "campo": "valor" }`, com validação por campo.
- **Resposta 201:** `{ "id": "…", "campo": "…" }`
- **Erros:**

| Código | HTTP | Quando |
| ------ | ---- | ------ |
| `VIDEO_TOO_LARGE` | 413 | arquivo acima de 2 GB |

### Tela `/<rota>`

- **Estados:** vazio, carregando, sucesso, erro.
- **Componentes:** <server/client, formulários, feedback>
- **Textos visíveis:** <rótulos e mensagens que o contrato verifica>
- **Ação primária:** o texto visível do botão que conclui a tarefa da tela ("Enviar"), ou "sem ação primária".

**Telas avaliadas** (acessibilidade e mobile): rota, estado e ação primária de cada tela criada ou alterada, os temas do projeto (claro e escuro, ou só claro) e a referência de design system que a feature segue (no Next.js, `stack:nextjs` → `references/design-system.md`; com `ui.designSystem` no `.harness/config.json`, o pacote indicado ali; sem referência, os mínimos do bloco no contrato). São as telas dos itens `UI-A11Y-` do contrato.

## 6. Regras de negócio

1. <regra com número concreto>
2. <…>

## 7. Casos de borda e erros

| Caso | Comportamento esperado |
| ---- | ---------------------- |
| <entrada inválida, concorrência, timeout, dado ausente> | <resposta, mensagem, estado final> |

## 8. Decisões e hipóteses

| Decisão | Escolha | Alternativa | Trade-off | Origem |
| ------- | ------- | ----------- | --------- | ------ |
| <tema> | <escolha> | <alternativa> | <o que se aceita> | PRD / código / entrevista / [hipótese] / ADR-000N |

Decisão que contraria o PRD, o contexto ou um ADR leva o ADR novo em "Origem", e a fonte é editada na mesma entrega.

**Soluções do framework/bibliotecas usadas:** quando a feature toca rate limit, CSRF, hashing, cifra, transação, auth, fila ou cache, uma linha por necessidade com a solução que a doc oficial do framework indica (conferida na versão do projeto, pelo Context7 ou pela página) e a fonte, por exemplo `Rate limit | @nestjs/throttler | guard próprio | — | doc oficial (security/rate-limiting)`. Na stack com tabela necessidade → solução (no NestJS, `stack:nestjs` → "Framework primeiro"), parta dela. Solução própria no lugar da oficial cita o ADR do projeto em "Origem"; em `--auto`, escolha a solução oficial, nunca a própria sem ADR. Se a solução é um pacote novo, é a mesma linha, com o anel (abaixo).

Dependência nova entra como uma linha desta tabela com o anel de maturidade e a data da avaliação (`qa:deps-update` → `references/adoption.md`; a tabela da skill da stack, se houver), por exemplo `rate-limit-lib 2.3.0: Adotar (avaliado em 27/11/2026)`. Fora de Adotar, a linha cita o ADR do projeto em "Origem" e a alternativa madura descartada em "Alternativa".

**Feature de IA** (chama LLM, expõe tool a um modelo ou gera embedding): uma linha da tabela para cada item abaixo, com "IA" no início do tema. O pacote do SDK e a solução de cada política (timeout, retry, limite de passos) já são linhas de "Soluções do framework", com o anel. Aqui fica só o que é desta feature:

- **IA: modelos:** os nomes usados (`default`, `fast`) e o caso de uso de cada um, nunca o ID do provedor (no NestJS, `stack:nestjs` → `references/ai.md` § 2).
- **IA: tools:** cada tool exposta, com o escopo ou a permissão que o service confere e a origem do tenant e do usuário (contexto montado pelo service, nunca o input do modelo).
- **IA: aprovação humana:** que tool ou ação exige aprovação, quem pode aprovar e o que acontece na recusa. Nenhuma: escreva "nenhuma".
- **IA: limites:** passos (`isStepCount(5)`), tokens de saída por nome, timeout e retries da chamada.
- **IA: log e telemetria:** rótulo da chamada (`orders.support-chat`), `usage`, `finishReason` e duração, sem prompt, mensagem nem resposta.
- **IA: avaliação:** o mecanismo do modelo falso (no NestJS, `references/ai-eval-fake.md`; ADR 0011 do harness) e o caminho do roteiro da feature, que o contrato declara como fixture.

Convenções de teste adotadas: fixtures em `<caminho>`, seed por `<mecanismo>`, configuração de teste em `<arquivo>`.

## 9. Estratégia de testes

| Arquivo de teste | Tipo | Alvo | Casos principais |
| ---------------- | ---- | ---- | ---------------- |
| `apps/api/src/videos/videos.service.spec.ts` | unitário | `VideosService` | <casos> |
| `apps/api/test/videos.e2e-spec.ts` | integração | rotas | <casos> |

A ligação entre critérios de aceite e verificação fica no `contract.md` (Coverage Manifest), não aqui.

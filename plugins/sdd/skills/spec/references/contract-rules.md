# Regras do contract.md

O contrato é a promessa testável da feature. Tem dois leitores (quem implementa e quem verifica) e não nomeia nenhum dos dois: descreve comportamento observável na fronteira da feature. Formato em [contract.md](contract.md).

## Estrutura fixa

Ordem: título → linha em itálico de "gerado, não edite" → `Issue/Depende de` → `## Pré-requisitos` → `## Gates` → `## Coverage Manifest` → superfícies na ordem `API`, `JOB`, `UI`, `E2E`.

- Emita só as superfícies que a feature tem. Superfície nova (ex.: `CLI`, `WS`) só se for exercitada de um jeito diferente de todas as outras, com sua própria linha **Verificação**.
- Toda superfície começa com **Verificação:** (como exercitar).
- Sem comentário HTML no contrato.

## Superfícies e IDs

| Superfície | Prefixo | Quando | Verificar com |
| ---------- | ------- | ------ | ------------- |
| API | `API-` | rota HTTP (REST, RPC, GraphQL) | `http`, `db` |
| JOB | `JOB-` | fila, cron, worker, evento assíncrono | `db`, `fs`, `http` |
| UI | `UI-` | tela navegável | `browser` |
| E2E | `E2E-` | fluxo que só faz sentido atravessando camadas | `browser`, `http`, `db`, `fs` |

- ID: `<PREFIXO>-<CAPACIDADE>-<NN>`, ex.: `API-UPLOAD-03`. Capacidade em MAIÚSCULAS, sem o ID da feature (a pasta já identifica). `NN` com dois dígitos, sequencial dentro da capacidade. IDs únicos no arquivo e **estáveis** entre regenerações: item que continua existindo mantém o ID.
- Subtítulos com vocabulário de **capacidade** ("Upload", "Login"), não de rota (`### POST /videos`). A rota vai no **Quando**.
- `Verificar:` lista os meios: `http`, `browser`, `db`, `fs`. É o que diz a quem verifica como observar cada "Então".

## Item

```markdown
#### `API-LOGIN-02` — senha errada
- **Dado:** (comum), e a senha enviada é "errada"
- **Quando:** `POST /auth/login` com essa senha
- **Então:**
  - 401 com código `INVALID_CREDENTIALS`
  - a mensagem não diz qual campo errou
  - nenhum cookie de sessão
- **Verificar:** http
- **Nota:** <opcional, uma linha: "subjetivo; revisão manual", "aguardar até 60 s">
```

- **Dado:** estado declarativo, não passos de setup ("rode o seed" é proibido).
- **Quando:** exatamente **uma** ação.
- **Então:** consequências observáveis, uma por linha:
  1. **Coesão**: tudo verificável pelos meios da superfície. Precisa olhar o banco num item de UI? Mova para E2E.
  2. **Atomicidade**: efeito assíncrono vira item de JOB, não linha extra.
  3. **Até ~5 linhas.** Mais que isso, provavelmente são duas ações. Nunca mais de 10.
  4. **Uma observação por linha**. "201 e cookie e linha no banco" são três linhas.
- **Dado comum:** quando vários itens da capacidade partem do mesmo estado, declare uma vez (`**Dado comum:** …`) e use `(comum)` ou `(comum), e …` no item.

## Pré-requisitos

Cinco subseções, nesta ordem, omitindo as vazias: **Serviços**, **Estado**, **Fixtures**, **Configuração**, **Dependências externas**.

- Condições **para frente**: o que precisa valer quando os itens rodarem. Produzir isso faz parte da implementação.
- **Estado** (contas, linhas, sessões, tokens dentro do sistema) é declarativo: "alice existe, ativa, com senha X". Nunca operacional.
- **Fixtures** são arquivos em disco, no caminho de fixtures que o projeto já usa (ou que contratos anteriores já declararam). Não invente caminho novo. Formato: `` `<caminho>`: <forma>. Usado por: `<IDs>`. ``
- Estado e fixture não se misturam: conta nunca é fixture; arquivo nunca é estado.
- Todo apelido usado num item (`alice`, `video-30s.mp4`) está declarado aqui, e toda declaração é usada por pelo menos um item.
- **Fecho de dependências**: todo pré-requisito é satisfeito pela própria feature ou pelas features de que ela depende (direta ou indiretamente). Precisa de algo de uma feature fora desse fecho (ex.: auth de uma feature irmã)? Use o **padrão de preparação**: a própria feature entrega um stub, flag ou override de teste, e o pré-requisito descreve esse mecanismo, não o estado real da outra feature.
- Serviços apontam para portas e URL do ambiente (`wt env`, `app.url`), nunca para portas fixas inventadas.

## Coverage Manifest

| AC | Critério (texto do PRD ou da issue) | Coberto por |
| -- | ----------------------------------- | ----------- |

- Uma linha por critério **do escopo desta feature**, com o texto literal da fonte. A exceção é a linha `AC-<id>-A11Y` da feature com tela (§ Feature com tela).
- Critério cuja verificação pertence a outra feature (que depende desta, ou irmã) não entra: some sem aviso.
- Critério de integração entra no contrato da feature que **consome**.
- Critério subjetivo ("visual consistente com a marca") ganha um item-marcador com `Nota: subjetivo; revisão manual`.
- **Portão de cobertura**: todo critério do manifest tem pelo menos um item. Se algum ficar descoberto, não grave nenhum dos três arquivos e mostre:
  ```
  ERRO: critérios sem cobertura em F03:
    - AC-F03-4 "<texto>"
  Gere itens que os cubram ou ajuste o PRD/issue.
  ```

## Feature de IA

O texto do modelo varia, então o contrato verifica o **comportamento determinístico em volta do modelo**, com a app rodando sobre o modelo falso e o roteiro da feature (no NestJS, o mecanismo de `stack:nestjs` → `references/ai-eval-fake.md`; a decisão é o ADR 0011 do harness, e estas regras bastam para gerar o contrato):

- a tool é chamada com os argumentos certos, e o efeito dela aparece no banco ou na resposta;
- o escopo ou o tenant de outro usuário é recusado (o modelo pede o recurso alheio, e ele não volta);
- a pendência de aprovação é criada, e aprovar ou recusar tem o efeito esperado (inclusive a segunda decisão e a de outro tenant);
- o provedor fora (429, 529) ou o tempo esgotado viram 503 com o código do catálogo;
- a saída estruturada inválida vira o erro de domínio, e a válida é gravada ou devolvida com os campos do schema;
- a conversa fica persistida por tenant e usuário.

Regras:

- **Roteiro:** o arquivo de roteiro é uma fixture (`**Fixtures:**`, no caminho de fixtures do projeto), e as chaves que ligam o modelo falso vão em `**Configuração:**` (`AI_EVAL_ENV=1`, `AI_FAKE_SCRIPT=<caminho do roteiro>`). O provedor simulado aparece em `**Dependências externas:**`.
- **Todo item que passa pelo modelo** tem a linha `- **Roteiro:**`, com a regra que ele usa e o que ela fixa: `` regra `reembolsa o pedido o-100` de `F07-assistente.json` (modelo `default`: tool `refundOrder` com `{ "orderId": "o-100" }`, depois texto) ``. O Quando manda a mensagem que casa a regra.
- **Nunca** um Então sobre a qualidade do texto ("responde algo útil", "a resposta é coerente", "entende a pergunta"). O texto só entra quando o roteiro o fixa, e o Então cita o literal.
- **Item com o provedor real** leva `[provedor-real]` no fim do título, não tem linha **Roteiro** e declara a chave em **Configuração** pelo nome (`ANTHROPIC_API_KEY` exportada no ambiente de quem avalia), nunca o valor. É opcional: sem a chave, quem verifica marca `SKIPPED`, e o resultado dele não muda o status da avaliação. Ele nunca é a única cobertura de um critério do manifest (o `contract-check` recusa) e não tem linha **Roteiro** (o `contract-check` avisa).

```markdown
#### `API-CHAT-03` — reembolso fica pendente de aprovação
- **Dado:** (comum)
- **Quando:** `POST /conversations/c-1/messages` com `{ "text": "reembolsa o pedido o-100" }`
- **Roteiro:** regra `reembolsa o pedido o-100` de `F07-assistente.json` (modelo `default`: tool `refundOrder` com `{ "orderId": "o-100" }`)
- **Então:**
  - 201 com `status: "awaiting-approval"` e um `approvalId`
  - existe uma aprovação `pending` para `refundOrder` no tenant de `ana`
  - o pedido `o-100` continua sem reembolso
- **Verificar:** http, db
```

## Feature com tela: acessibilidade e mobile

Toda feature que cria ou altera tela ganha o bloco **Acessibilidade e mobile**, medido em cada uma dessas telas, mesmo que o PRD ou a issue não fale nisso. Feature cuja tela só aparece em item `E2E` ganha também a seção `## UI`, com a linha **Verificação**, para os itens do bloco. Os números vêm da WCAG 2.2 AA e da referência de design system do projeto (no Next.js, `stack:nextjs` → `references/design-system.md`). Sem referência no projeto, valem os mínimos da tabela:

| Medida | Mínimo | Origem |
| ------ | ------ | ------ |
| alvo interativo, a 360 px com toque | ≥ 24×24 px, ou espaçamento que dê o círculo de 24 px sem tocar outro alvo; o link dentro de uma frase fica de fora | WCAG 2.5.8 |
| ação primária da tela, a 360 px com toque | ≥ 44×44 px, sem exceção de espaçamento | design system (WCAG 2.5.5, AAA, adotado) |
| `input`, `select` e `textarea` | `font-size` ≥ 16 px | evita o zoom do iOS ao focar o campo |
| axe com `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` e `wcag22aa` | nenhuma violação `serious` ou `critical` | WCAG 1.4.3 (contraste de texto) e as outras regras automáticas |
| foco pelo Tab | indicador visível em todo focável, que nunca fica inteiro coberto | WCAG 2.4.7 e 2.4.11 |
| largura de 320 px | sem rolagem horizontal | WCAG 1.4.10 |
| Lighthouse, acessibilidade no mobile | ≥ 95 | |

Regras:

- **Dois itens por feature, não um por item `UI-`:** `UI-A11Y-01` (toque, fonte e reflow) e `UI-A11Y-02` (teclado e auditoria), na capacidade `### Acessibilidade e mobile`, no fim da superfície `UI`. Os outros itens `UI-` não repetem as medidas: herdam o bloco por esses dois. Mais de 4 telas: um par para cada grupo de até 4 (`UI-A11Y-03` e `UI-A11Y-04`, e assim por diante).
- **Conferência:** o `contract-check` avisa (regra `ui-a11y`) quando o contrato tem itens `UI-` e nenhum `UI-A11Y-`.
- **Plano:** os itens `UI-A11Y-` entram na fase do `plan.md` que entrega a última tela da lista.
- **Dado:** as telas avaliadas, uma por linha, com a rota, o estado e o texto visível da ação primária (os mesmos da `spec.md` § 5), e os temas.
- **Ação primária** é a que conclui a tarefa da tela ("Enviar", "Salvar", "Entrar"): uma por tela. Tela sem ação que conclui algo (só leitura): "sem ação primária".
- **Temas:** claro e escuro quando o projeto tem os dois (classe `dark`, script de tema no layout raiz, `next-themes`, `prefers-color-scheme` no CSS); só o claro quando não tem tema escuro.
- **Manifest:** uma linha `AC-<id>-A11Y` (ex.: `AC-F03-A11Y`) com o texto "Acessibilidade e mobile das telas (bloco herdado de contract-rules.md)", coberta pelos itens `UI-A11Y-`. É a única linha do manifest sem texto literal da fonte, e passa pelo portão de cobertura como as outras.
- **Contraste de controle e de foco** (WCAG 1.4.11: borda de campo e anel de foco com ≥ 3:1) não tem regra no axe. Fica com os gates do projeto sobre os tokens do tema, descritos na referência de design system, e o contrato não o repete.
- Critério do PRD mais duro que o bloco (alvo de 48 px, nível AAA) substitui a linha correspondente, com o número da fonte. Mais brando, não: o bloco é o piso.

```markdown
### Acessibilidade e mobile

#### `UI-A11Y-01` — toque, fonte e reflow
- **Dado:** `alice` autenticada; temas claro e escuro; as telas:
  - `/upload`, vazia, ação primária "Enviar"
  - `/biblioteca`, com um vídeo, sem ação primária
- **Quando:** abre cada tela na viewport de 360 px com toque
- **Então:**
  - todo alvo interativo mede ≥ 24×24 px ou tem o espaçamento da WCAG 2.5.8
  - a ação primária mede ≥ 44×44 px
  - todo `input`, `select` e `textarea` tem `font-size` ≥ 16 px
  - na largura de 320 px, o documento não rola na horizontal
- **Verificar:** browser

#### `UI-A11Y-02` — teclado e auditoria
- **Dado:** as telas e os temas de `UI-A11Y-01`
- **Quando:** percorre cada tela com Tab, do primeiro ao último focável
- **Então:**
  - todo focável mostra indicador de foco visível e não fica inteiro coberto
  - o axe com `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` e `wcag22aa` não acusa violação `serious` nem `critical`
  - o Lighthouse dá acessibilidade ≥ 95 no mobile
- **Verificar:** browser
```

## Antipadrões (recuse)

- "Então" que só repete o "Quando".
- "Então" ou critério com adjetivo sem medida ("rápido", "seguro", "intuitivo"): troque por valor observável (tempo, código, texto). Sem número na fonte, pergunte; critério de fato subjetivo ganha `**Nota:** subjetivo; revisão manual`.
- Sobra do modelo (`<texto literal>`, `<caminho>`, `TODO:`, `TBD`) em qualquer dos três arquivos.
- Item por classe, função, value object ou arquivo de teste. Unidade interna é assunto da `spec.md` § testes.
- "Então" do tipo "o teste passa" ou "a função é chamada".
- Item de IA sem **Roteiro** (fora do `[provedor-real]`), ou Então sobre a qualidade do texto do modelo.
- UI sem critério de tamanho e contraste: feature com tela sem os itens `UI-A11Y-`, ou com um Então do tipo "a tela abre", "o layout fica bom no celular" ou "é acessível" no lugar das medidas do bloco.
- Setup operacional no "Dado".
- Linha do manifest sem "Coberto por".
- Apelido sem declaração em Pré-requisitos, ou declaração órfã.
- Caminho de fixture inventado quando o projeto já tem convenção.
- Superfície sem linha **Verificação**.

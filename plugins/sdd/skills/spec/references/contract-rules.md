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

- Uma linha por critério **do escopo desta feature**, com o texto literal da fonte.
- Critério cuja verificação pertence a outra feature (que depende desta, ou irmã) não entra: some sem aviso.
- Critério de integração entra no contrato da feature que **consome**.
- Critério subjetivo ("visual consistente com a marca") ganha um item-marcador com `Nota: subjetivo; revisão manual`.
- **Portão de cobertura**: todo critério do manifest tem pelo menos um item. Se algum ficar descoberto, não grave nenhum dos três arquivos e mostre:
  ```
  ERRO: critérios sem cobertura em F03:
    - AC-F03-4 "<texto>"
  Gere itens que os cubram ou ajuste o PRD/issue.
  ```

## Antipadrões (recuse)

- "Então" que só repete o "Quando".
- "Então" ou critério com adjetivo sem medida ("rápido", "seguro", "intuitivo"): troque por valor observável (tempo, código, texto). Sem número na fonte, pergunte; critério de fato subjetivo ganha `**Nota:** subjetivo; revisão manual`.
- Sobra do modelo (`<texto literal>`, `<caminho>`, `TODO:`, `TBD`) em qualquer dos três arquivos.
- Item por classe, função, value object ou arquivo de teste. Unidade interna é assunto da `spec.md` § testes.
- "Então" do tipo "o teste passa" ou "a função é chamada".
- Setup operacional no "Dado".
- Linha do manifest sem "Coberto por".
- Apelido sem declaração em Pré-requisitos, ou declaração órfã.
- Caminho de fixture inventado quando o projeto já tem convenção.
- Superfície sem linha **Verificação**.

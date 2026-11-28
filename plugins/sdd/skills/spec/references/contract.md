# Contrato: <F03> <Nome da feature>

*Gerado por `/sdd:spec` a partir de `docs/PRD.md` § <F03> (ou da issue #<N>). Não edite à mão: a regeneração sobrescreve o arquivo inteiro. Para mudar um comportamento, ajuste o PRD ou a issue e rode `/sdd:spec <F03> --regen`.*

**Issue:** #<N> · **Depende de:** <F01, F02 | nenhuma>

## Pré-requisitos

Condições do ambiente em que os itens são exercitados. Produzi-las faz parte da entrega da feature, junto com o código: enquanto faltarem, o contrato não está falhando, está em construção. Depois da entrega, um pré-requisito ausente bloqueia os itens que dependem dele.

**Serviços:**
- a API está no ar e responde em `<base da API>/health` (porta do worktree, ver `wt env`)
- o web está no ar em `app.url` (`.harness/config.json`) ou na porta do worktree
- o banco está migrado

**Estado:**
- `alice`: usuária `alice@example.com` / `Senha1234`, ativa. Usado por: `API-UPLOAD-01`, `UI-UPLOAD-01`, `UI-A11Y-01`.

**Fixtures:**
- `<caminho de fixtures do projeto>/video-30s.mp4`: MP4 H.264, cerca de 30 s, menos de 5 MB. Usado por: `API-UPLOAD-01`.

**Configuração:**
- `MAX_VIDEO_BYTES=2147483648`
- cookie de sessão `session`

**Dependências externas:**
- <rede, sandbox ou mock exigidos por algum item. Omita a subseção se não houver.>

## Gates

O comando `gates` do projeto (format, lint, typecheck, test, build e extras) passa sem erro.

## Coverage Manifest

| AC | Critério (texto do PRD ou da issue) | Coberto por |
| -- | ----------------------------------- | ----------- |
| AC-F03-1 | <texto literal do critério> | `API-UPLOAD-01`, `UI-UPLOAD-01` |
| AC-F03-2 | <texto literal> | `API-UPLOAD-02` |
| AC-F03-A11Y | Acessibilidade e mobile das telas (bloco herdado de contract-rules.md) | `UI-A11Y-01`, `UI-A11Y-02` |

## API

**Verificação:** requisição HTTP ao serviço no ar; conferir status, cabeçalhos, corpo e efeito direto persistido.

### Upload

**Dado comum:** `alice` autenticada; nenhum vídeo cadastrado.

#### `API-UPLOAD-01` — upload válido
- **Dado:** (comum)
- **Quando:** `POST /videos` multipart com `video-30s.mp4`
- **Então:**
  - 201 com corpo `{ id, status: "processing" }`
  - o vídeo existe no banco com `status = processing`
- **Verificar:** http (`curl`), db (consulta pelo `id` devolvido)

#### `API-UPLOAD-02` — arquivo grande demais
- **Dado:** (comum), e um arquivo acima de `MAX_VIDEO_BYTES`
- **Quando:** `POST /videos` com esse arquivo
- **Então:**
  - 413 com código `VIDEO_TOO_LARGE`
  - nenhum vídeo é persistido
- **Verificar:** http, db

## JOB

**Verificação:** disparar ou aguardar o processamento em segundo plano; conferir o efeito no banco ou no filesystem depois que ele termina.

### Processamento

#### `JOB-PROCESS-01` — gera miniatura
- **Dado:** um vídeo enviado com `status = processing`
- **Quando:** o processamento termina (aguardar até 60 s)
- **Então:**
  - o vídeo passa a `status = ready`
  - existe uma miniatura em `<pasta de mídia>/<id>.jpg`
- **Verificar:** db, fs

## UI

**Verificação:** abrir a página num navegador real, agir como o usuário (clicar, digitar) e conferir o que aparece: texto visível, navegação, estado dos elementos e erros no console.

### Upload

#### `UI-UPLOAD-01` — envio mostra progresso e confirmação
- **Dado:** `alice` autenticada em `/upload`
- **Quando:** seleciona `video-30s.mp4` e clica em "Enviar"
- **Então:**
  - aparece uma barra de progresso
  - ao terminar, aparece o texto "Vídeo enviado"
  - nenhum erro no console
- **Verificar:** browser

### Acessibilidade e mobile

#### `UI-A11Y-01` — toque, fonte e reflow
- **Dado:** `alice` autenticada; temas claro e escuro; as telas:
  - `/upload`, vazia, ação primária "Enviar"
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

## E2E

**Verificação:** sistema completo no ar; percorrer o fluxo como um usuário real e conferir o comportamento entre camadas.

### Upload até a biblioteca

#### `E2E-UPLOAD-01` — vídeo enviado aparece na biblioteca
- **Dado:** `alice` autenticada, biblioteca vazia
- **Quando:** envia `video-30s.mp4` em `/upload` e abre `/biblioteca`
- **Então:**
  - o vídeo aparece na lista com o nome do arquivo
  - o registro existe no banco
- **Verificar:** browser, db

# Avaliação: <F03> <Nome da feature>

*Gerado pelo agente `evaluator` (plugin sdd). Cada execução cria um arquivo novo; não edite à mão.*

**Execução:** `<2026-05-02T14-30-00Z>` · **Ciclo:** <0 | N>
**Branch:** `<branch>` · **Commit:** `<sha curto>`
**Ambiente:** API `<url>` · Web `<url>` · banco `<nome, sem credenciais>` (origem: `wt env` | `app.url` | `.env`)
**Dependências simuladas:** <nenhuma | não determinado | modelo de IA (modelo falso, roteiro `test/fixtures/ai/F03-….json`), PSP (sandbox)>
**Status:** `success | failure`
**Itens:** <P> PASS · <F> FAIL · <B> BLOCKED · <M> MANUAL · <S> SKIPPED (de <total>)
**Critérios:** <V> ✓ · <X> ✗ · <U> ⊘ (de <total>)

> <Com dependência simulada ou `não determinado`: "PASS aqui não é validação de ponta a ponta: `<dependência>` foi simulada ou não foi confirmada." Omita com `nenhuma`.>
>
> <Linha opcional: "A maioria dos itens falha com `<padrão>`; a implementação pode não estar no lugar." Só quando ≥ 80% dos itens executados falham pelo mesmo motivo.>

## Gates

- ✓ | ✗ `gates` — exit <N> — <gate que falhou e 1 linha do erro>

## Pré-requisitos

| Pré-requisito | Resultado | Observado |
| ------------- | --------- | --------- |
| API em `<url>/health` | ✓ | 200 em 45 ms |
| `alice` existe | ✓ | linha encontrada em `users` |
| `video-30s.mp4` | ✗ | arquivo ausente em `<caminho>` |

## Coverage Manifest

| AC | Marca | Itens |
| -- | ----- | ----- |
| AC-F03-1 | ✓ | `API-UPLOAD-01` PASS, `UI-UPLOAD-01` PASS |
| AC-F03-2 | ✗ | `API-UPLOAD-02` FAIL |
| AC-F03-3 | ⊘ | `UI-UPLOAD-02` BLOCKED (sem navegador) |

✓ todos os itens PASS · ✗ algum FAIL · ⊘ nenhum FAIL, mas algum BLOCKED, MANUAL ou SKIPPED.

## Resumo dos itens

| ID | Veredito | Resumo |
| -- | -------- | ------ |
| `API-UPLOAD-01` | PASS | 201, linha criada |
| `API-UPLOAD-02` | FAIL | esperado 413, observado 500 |

Item `[provedor-real]` (feature de IA): `SKIPPED` sem a chave do provedor; com ela, o veredito fica aqui como informativo, fora do **Status** do cabeçalho, dos critérios e de "Falhas para o fix".

## Falhas para o fix

Uma entrada por item FAIL ou BLOCKED, na ordem do contrato. É o que o `/sdd:fix` lê.

### `API-UPLOAD-02` — FAIL
- **Esperado:** 413 com código `VIDEO_TOO_LARGE`
- **Observado:** 500 `{"message":"Internal server error"}`
- **Causa provável:** <1 linha baseada na evidência, ou "não determinada; ver evidência">
- **Onde olhar:** <arquivo ou camada provável, se a evidência apontar>

## Detalhe dos itens

### `API-UPLOAD-01` — upload válido

**Veredito:** PASS

- ✓ 201 com corpo `{ id, status: "processing" }` · observado: 201 `{"id":"…","status":"processing"}`
- ✓ vídeo no banco com `status = processing` · observado: 1 linha, `status=processing`

<details>
<summary>Evidência</summary>

```
$ curl -sS -i -X POST <url>/videos -F file=@<fixture>
HTTP/1.1 201 Created
…
```

</details>

### `UI-UPLOAD-01` — envio mostra progresso e confirmação `*`

`*` = algum "Então" foi interpretado (não tinha tradução mecânica); a interpretação está escrita no item.

**Veredito:** PASS

- ✓ barra de progresso visível · observado: `progressbar` no snapshot
- `*` "Vídeo enviado" · interpretado como: texto visível no `status` da página · observado: presente

Screenshot: `eval-<run_id>/UI-UPLOAD-01.png`

## Observações

- <pré-requisito declarado e não usado por nenhum item; processo iniciado e encerrado; limitações do ambiente>

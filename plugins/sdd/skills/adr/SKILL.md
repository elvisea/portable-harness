---
name: adr
description: Registra uma decisão de arquitetura em docs/adr/NNNN-<slug>.md (numeração sequencial) com status, data, contexto, opções consideradas, decisão, consequências e evidência verificável (comando ou teste que prova a decisão), e atualiza o índice docs/adr/README.md. Também marca um ADR antigo como substituído. Use quando uma decisão técnica com efeito além de uma feature for tomada ou trocada (na spec, num review, num incidente), ou quando pedirem "registrar ADR" ou "documentar essa decisão". NÃO use para escolhas locais de uma feature, que cabem na seção Decisões da spec.md (use sdd:spec), nem para requisitos de produto (use sdd:prd).
argument-hint: "<título da decisão> [--supersedes NNNN] [--status proposta|aceita]"
---

# ADR

Um ADR registra **uma** decisão: por que ela foi tomada, o que se descartou e como provar que continua valendo. Modelo: [references/adr.md](references/adr.md).

## Quando vale um ADR

- Afeta mais de uma feature ou módulo (padrão de autenticação, formato de erro da API, estratégia de cache, ORM, fila).
- É cara de reverter, ou alguém vai perguntar "por que é assim?" daqui a seis meses.
- Troca uma decisão anterior.

Escolha local de uma feature (nome de componente, coluna, lib usada só ali) fica na `spec.md` § 8.

## Workflow

1. **Número e nome.**
   ```bash
   ls docs/adr/ 2>/dev/null
   ```
   Próximo número = maior `NNNN` existente + 1, com 4 dígitos (`0001` se não houver; `0000` é reservado para template). Slug do título: minúsculas, sem acento, `[a-z0-9-]`, curto. Arquivo: `docs/adr/NNNN-<slug>.md`.

2. **Reunir o conteúdo.** Aproveite o que já está na conversa, na spec ou no PR. Pergunte **uma coisa por vez** só o que faltar:
   - **Contexto**: o problema e os fatos que pesaram (requisito do PRD, número medido, incidente, restrição).
   - **Opções consideradas**: pelo menos duas, com prós e contras em uma linha.
   - **Decisão**: a escolhida e o motivo. Depende de um número? Mostre a conta.
   - **Consequências**: o que melhora, o que piora, o que passa a exigir operação ou vigilância.
   - **Evidência**: um comando, teste ou trecho de configuração que qualquer pessoa roda para confirmar que a decisão está em vigor. Exemplos: `gates --only test` com o nome do teste que trava o comportamento; `grep -rn "…" apps/api/src`; `curl -sI <url> | grep -i cache-control`; uma regra de lint ou do `depcruise` nos `gates.extra`.

   Sem evidência verificável, o ADR fica com `Status: proposta` e uma pendência: "evidência a definir".

3. **Rodar a evidência** quando for barato e seguro (comando de leitura, teste local). Registre o resultado observado e a data. Comando que muda estado ou acessa produção: não rode, só documente.

4. **Escrever** o arquivo pelo modelo. `Data` = hoje (`date +%F`). `Relacionada a`: feature (`F03`), issue, PR.

5. **Substituição** (`--supersedes NNNN`): no ADR antigo, troque só a linha de status para `substituída por [NNNN](NNNN-<slug>.md)`. O resto do texto antigo fica intacto, é histórico.

6. **Índice** `docs/adr/README.md`. Crie se não existir:
   ```markdown
   # Decisões de arquitetura (ADRs)

   Uma decisão por arquivo, numerada em sequência. Modelo e fluxo: `/sdd:adr`.

   | Nº | Decisão | Status | Data |
   | -- | ------- | ------ | ---- |
   | [0001](0001-<slug>.md) | <título> | aceita | 2026-05-02 |
   ```
   Acrescente a linha nova em ordem numérica e atualize o status de um ADR substituído.

7. **Ligações.** Se a decisão nasceu numa spec, cite o ADR na `spec.md` § 8 (coluna Origem: `ADR-NNNN`). Não altere `contract.md`.

8. **Commit**: proponha via `/flow:commit` (`docs(adr): registra ADR NNNN — <título>`). Não grave sem OK.

## Relatório

```
ADR 0007 — Usar cookies HttpOnly para a sessão (aceita)
Arquivo: docs/adr/0007-sessao-em-cookie-httponly.md
Índice: docs/adr/README.md atualizado
Evidência: curl -sI …/auth/login | grep -i set-cookie → HttpOnly; Secure; SameSite=Lax (rodado em 2026-05-02)
Substitui: 0003 (status atualizado)
```

## Regras

- Um ADR por decisão. Não reescreva ADR aceito: decisão nova substitui a antiga.
- Números nunca são reaproveitados, nem de ADR rejeitado.
- Nada de segredo, credencial ou dado pessoal na evidência (mascare tokens e hosts internos se for o caso).

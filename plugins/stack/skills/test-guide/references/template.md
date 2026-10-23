# Formato do `.harness/testing.md`

Até ~250 linhas: tabela e regra curta, com caminho real em cada exemplo. Seções vazias ficam com "nenhum" ou "a decidir", nunca somem.

```markdown
# Testes — <repo>

> Gerado por `stack:test-guide` em <AAAA-MM-DD> a partir do código; ajuste à mão e rode `stack:test-guide --atualizar` quando mudar runner, setup ou padrão.

## 1. Como rodar

| O quê      | Comando                                    | Observação          |
| ---------- | ------------------------------------------ | ------------------- |
| Unitários  | `pm run test`                | …                   |
| Integração | …                                          | banco: …            |
| Um arquivo | …                                          |                     |
| Na CI      | job `<nome>` do workflow de CI | serviços, variáveis |

Runner e versões: … · Config: `<arquivo>` · Ambiente padrão: `node`/`jsdom` · Aliases: …

## 2. Onde ficam e como se chamam

Convenção de nome e pasta, com exemplo real; o que a CI e o `gates` pegam (regex do runner).

## 3. O que testar por tipo de artefato

| Artefato | Padrão de arquivo | Camada | O que provar | Exemplo no repo | Com teste / total |
| -------- | ----------------- | ------ | ------------ | --------------- | ----------------- |

Exceções (artefato que foge da camada dominante) e tipos comuns da stack ainda ausentes no repo, com a camada recomendada.

## 4. Montagem e padrões

Receitas curtas copiadas dos testes existentes: montar o módulo/componente, fábricas e fixtures, mocks permitidos (e onde ficam), asserção de erro no padrão do projeto, limpeza.

## 5. Sistemas externos

| Sistema | Nos testes | Na CI | Exemplo |
| ------- | ---------- | ----- | ------- |

## 6. Não faça

Anti-padrões deste repo, cada um com o motivo e o caminho do exemplo bom.

## 7. Armadilhas

Problemas já vividos (com o commit ou a issue), configs que enganam (`passWithNoTests`), fuso, ordem, env lido no import.

## 8. Checklist ao implementar

| Criou ou mudou | Testes exigidos |
| -------------- | --------------- |

## 9. A decidir

Perguntas sem resposta e propostas ainda não aceitas pelo time.
```

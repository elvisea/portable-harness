# PRD: <Nome do produto>

<!-- Gerado por /sdd:prd. Texto marcado com [hipótese] não foi confirmado pelo usuário. -->

## 1. Resumo

<2 a 3 parágrafos: o que é o produto, para quem, qual o valor central e como funciona em alto nível.>

## 2. Problema e oportunidade

### Problema

**<Dor 1>**
- <impacto, com número quando houver>
- <exemplo real>

**<Dor 2>**
- <…>

### Oportunidade

- <Dor 1> → <como o produto resolve e qual o diferencial>
- <Dor 2> → <…>

## 3. Público

**<Perfil 1>**
- <característica ou necessidade>
- <…>

**<Perfil 2>**
- <…>

## 4. Objetivos e métricas

**Objetivos**

| Objetivo | Métrica | Meta |
| -------- | ------- | ---- |
| **<Verbo> <resultado>** | <métrica> | <número> |

**Plano de medição** <!-- AARRR; ver references/metrics.md do sdd:prd -->

| Etapa | Métrica | Meta | Fonte | Painel |
| ----- | ------- | ---- | ----- | ------ |
| Aquisição | <métrica> | <número> | <tabela `x` ou evento `y` (Fxx)> | <tela, quem vê> |
| Ativação | <…> | <…> | <…> | <…> |
| Retenção | <…> | <…> | <…> | <…> |
| Receita | <…> | <…> | <…> | <…> |
| Referência | <… ou "não se aplica: motivo"> | | | |

**Eventos:** <lista fechada, `snake_case`: `page_viewed`, `cta_clicked`… Omita se todas as métricas saem de tabelas de negócio.> · **Entidade do funil:** <entidade principal> · **Etapa de perda:** <ex.: paywall> · **Ferramenta:** <eventos próprios no banco (ADR NNNN) | outra, com o motivo>

## 5. Histórias de usuário

### F01. <Nome da feature>
- Como <perfil>, quero <ação concreta> para <benefício>.
- Como o sistema, quero <processo> para <garantia>. <!-- features sem interação direta -->

### F02. <Nome da feature>
- <…>

## 6. Funcionalidades

### F01. <Nome da feature>

**Prioridade:** 1 · **Depende de:** nenhuma

**Consome:** <dados que vêm de outras features, com o ID de origem. Omita se não houver. Não liste autenticação.>

**Fornece:** <dados que outras features usam, com quem usa: (usado por F03, F04). Omita se não houver.>

**Capacidades:** <limites e regras concretos: tamanhos (2 GB), quantidades (20 itens), prazos (SLA 5 min), formatos.>

**Experiência:** <fluxo passo a passo: campos, validações, estados, mensagens.>

**Erros:** <3 a 5 cenários com a mensagem exibida. Só para features críticas: auth, pagamento, risco de perda de dados, segurança, operação longa ou irreversível.>

**Critérios de aceite:**
- **AC-F01-1** <frase verificável: passa ou não passa, sem ambiguidade>
- **AC-F01-2** <cubra sucesso e falha>

### F02. <Nome da feature>

<…mesma estrutura…>

### Integração entre features

- **AC-F03-9** <para cada "Consome": o dado de F02 chega e é usado corretamente em F03. Numerado na feature que consome.>

## 7. Fora de escopo

- **<Categoria>:** <o que esta versão não faz>

## 8. Requisitos não funcionais

| Tema | Requisito | Meta |
| ---- | --------- | ---- |
| Performance | <ex.: p95 das APIs síncronas> | <ex.: < 150 ms [hipótese]> |
| Disponibilidade | <…> | <ex.: 99,5% [hipótese]> |
| Segurança | <autenticação, autorização por papel, auditoria> | <…> |
| Observabilidade | <logs estruturados, métricas de erro> | <…> |
| Acessibilidade | <…> | <ex.: WCAG 2.1 AA> |

### Dados sensíveis

<Só se o produto trata dado pessoal sensível ou regulado; senão, omita a subseção. Cada item é um requisito não funcional rastreável: a feature que o atende tem um critério `AC-Fxx-n` que cita o ID.>

| ID | Tema | Requisito | Meta |
| -- | ---- | --------- | ---- |
| `RNF-D01` | Classificação | <categoria de dado, base legal, quem acessa> | <…> |
| `RNF-D02` | Retenção | <prazo por categoria e como descarta> | <…> |
| `RNF-D03` | Fornecedores | <quem recebe o dado e transferência internacional> | <…> |
| `RNF-D04` | Ameaças | <ameaça principal e mitigação> | <…> |

## 9. Riscos e hipóteses

### Riscos

| Risco | Probabilidade | Impacto | Mitigação | Contingência |
| ----- | ------------- | ------- | --------- | ------------ |
| <risco em uma frase> | baixa/média/alta | baixo/médio/alto | <ações> | <plano B> |

### Hipóteses

- [hipótese] <suposição ainda não validada e como validar>

## 10. Grafo de dependências

| #   | Feature | Prioridade | Depende de | Onda |
| --- | ------- | ---------- | ---------- | ---- |
| F01 | <nome>  | 1          | nenhuma    | 1    |
| F02 | <nome>  | 1          | F01        | 2    |
| F03 | <nome>  | 2          | F01        | 2    |

### Fundação

<Só quando houver. Features que montam a infraestrutura compartilhada (scaffold, layout, banco/ORM, auth). Num projeto novo rodam em sequência, mesmo dentro da mesma onda.>
- **F01 <nome>** — <o que monta>

### Ondas

Features da mesma onda podem ser feitas em paralelo. A onda só ordena: uma feature começa quando as dependências diretas dela estão prontas, mesmo que outra feature de uma onda anterior não esteja (`/sdd:loop prontas`).

- **Onda 1:** F01
- **Onda 2:** F02, F03

### Prioridade

- **1** essencial: o produto não funciona sem ela
- **2** importante: agrega valor relevante
- **3** desejável: melhoria incremental

```mermaid
graph TD
  F01[Auth] --> F02[Upload]
  F01 --> F03[Biblioteca]
```

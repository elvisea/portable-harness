---
name: prd
description: Cria ou atualiza o PRD do produto por entrevista (uma pergunta por vez, com opções quando a pessoa não sabe e hipóteses marcadas) e grava docs/PRD.md com plano de medição AARRR (fonte e painel por métrica), features F01..Fnn, critérios de aceite AC-Fxx-n e grafo de dependências em ondas, além de docs/features/progress.json. Oferece abrir uma issue por feature. Use quando for começar um produto ou um bloco grande de features, ou quando pedirem "escrever o PRD", "levantar requisitos", "quebrar o produto em features". NÃO use para uma feature isolada já descrita numa issue (use sdd:spec), para registrar uma decisão técnica (use sdd:adr) nem para bug ou chore (use /flow:ship).
argument-hint: "[descrição curta do produto | caminho de arquivo/pasta de contexto] [--update]"
disable-model-invocation: true
---

# PRD

Gera o documento de requisitos que alimenta todo o fluxo `sdd`: cada feature do PRD vira uma pasta em `docs/features/<id>-<slug>/` com spec, plano e contrato (`/sdd:spec`).

**Saídas:**
- `docs/PRD.md`, no formato de [references/PRD.md](references/PRD.md).
- `docs/features/progress.json`, no formato de [references/progress.json](references/progress.json).
- Opcional, com OK: uma issue por feature (`forge issue create`).

Tudo em pt-BR. IDs, slugs e nomes de arquivo em inglês ou sem acento (`upload-de-video`, `F03`).

## Workflow

### 1. Contexto

1. Leia `$ARGUMENTS`. Se veio um caminho, leia o arquivo ou a pasta como contexto.
2. Procure um PRD existente (`docs/PRD.md`, `PRD.md`, `docs/*prd*`). Se existir, este é um **modo atualização**: preserve IDs e números de critérios e mude só o que a pessoa pedir. PRD grande: peça ao agente `context-reader` só as seções necessárias, em vez de carregar o arquivo inteiro.
3. Explore o projeto (`AGENTS.md`, `README*`, `package.json`, `apps/*`, `docs/adr/`) e anote: stack, módulos existentes, perfis de usuário e regras de negócio já implementadas.
4. Resuma em 1 a 2 frases o que entendeu do produto e do projeto ("projeto novo" ou "projeto existente com X, Y"). Descrição com menos de ~20 palavras ou vaga demais: peça mais contexto antes de seguir.

### 2. Entrevista

Siga [references/interview.md](references/interview.md). Regras que não mudam:

- **Uma pergunta por vez**, e espere a resposta.
- Pessoa não sabe: ofereça 2 ou 3 opções plausíveis, a recomendada primeiro.
- Fim de cada etapa: resumo de 3 a 6 linhas e confirmação.
- Dúvida ou default: marque **[hipótese]**.
- Não pergunte o que o código ou um PRD anterior já respondem.

Ao fim, resuma o entendimento completo (features, dependências e fora de escopo) e peça confirmação para gerar.

### 3. Construção

Escreva o PRD inteiro de uma vez, no formato do template. Pontos que exigem cuidado:

- **Funcionalidades F01..Fnn**: cada uma com prioridade, dependências, capacidades com números concretos, experiência passo a passo e **critérios de aceite `AC-Fxx-n`** verificáveis (sucesso e falha). Erros só nas features críticas (auth, pagamento, perda de dados, segurança, operação longa).
- **Objetivos e métricas (§ 4)**: além dos objetivos, o **plano de medição** AARRR de [references/metrics.md](references/metrics.md), com fonte e painel por métrica. Métrica sem fonte não fica para depois: vira uma **feature de medição** no § 6 (captura de eventos com o padrão de privacidade da referência, consolidação, expurgo e telas do painel), com critérios de aceite e lugar no grafo como qualquer outra. Na primeira vez que o plano tiver um evento, sugira registrar a ferramenta num ADR (`sdd:adr`); só com métricas de tabela, não há ferramenta a decidir.
- **Requisitos não funcionais** com meta numérica, mesmo que como hipótese.
- **Grafo de dependências**: tabela em ordem topológica, Fundação (quando houver), **ondas** calculadas pela fórmula `onda(f) = max(onda(dependências)) + 1`, legenda de prioridade e mermaid com as mesmas arestas da tabela.

Rode a checagem de [references/interview.md](references/interview.md) § "Checagem antes de salvar". Corrija e cheque de novo, até 3 vezes.

### 4. Revisão e gravação

1. Mostre o PRD completo e peça OK. Ajuste o que for pedido.
2. Grave `docs/PRD.md` (crie `docs/` se faltar) e releia para confirmar.
3. Crie ou mescle `docs/features/progress.json` seguindo § "Regras do progress.json" do roteiro. Valide o JSON depois de gravar:
   ```bash
   node -e 'JSON.parse(require("fs").readFileSync("docs/features/progress.json","utf8"))'
   ```

### 5. Issues (opcional, com OK)

Pergunte uma vez: "Crio uma issue por feature sem issue (N features)?". Com OK, para cada feature com `issue: null`, na ordem das ondas:

```bash
forge issue create --title "feat(<F03>): <título da feature>" --body-file - <<'EOF'
## Contexto
<1–2 frases do PRD § F03: capacidades e experiência.>
PRD: `docs/PRD.md` § F03 · Onda <N> · Prioridade <P> · Depende de: <F01 (#12) | nenhuma>

## Escopo
Spec, plano e contrato em `docs/features/<F03>-<slug>/` (gerados por `/sdd:spec F03`).

## Aceite
- [ ] AC-F03-1 <texto literal>
- [ ] AC-F03-2 <texto literal>
EOF
```

- Grave em `progress.json` o número **devolvido** pelo `forge`. Nunca invente um número.
- Feature que já tem `issue`: pule. Não crie duplicata.
- Falha do `forge` (rede, token): não aborte. Liste as features sem issue e o comando para rodar depois.

### 6. Relatório

```
PRD: docs/PRD.md (N features, M critérios de aceite, K hipóteses)
Progresso: docs/features/progress.json
Ondas: 1 → F01 · 2 → F02, F03 · 3 → F04
Issues: F01 #12, F02 #13 (ou "não criadas")
Próximo passo: /sdd:spec F01 (ou /sdd:spec onda 1)
```

## Regras

- Não escreva spec, plano nem código aqui. O PRD descreve o quê e por quê, não o como.
- Não crie issue sem OK explícito.
- Não apague entradas do `progress.json` nem reaproveite IDs ou números de critério.
- Nada de segredo, credencial ou dado pessoal no PRD ou nas issues.

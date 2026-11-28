# 0012. Design system mensurável no fluxo de agentes, com o pacote compartilhado depois

- **Status:** aceita
- **Data:** 2026-11-28
- **Relacionada a:** épico #311 (sub-issues #312 a #316 e #305); `stack:nextjs` → [references/design-system.md](../../plugins/stack/skills/nextjs/references/design-system.md); modelo [`plugins/stack/templates/next/globals.css`](../../plugins/stack/templates/next/globals.css); chave `ui.designSystem` em [`templates/harness/config.schema.json`](../../templates/harness/config.schema.json)

## Contexto

Uma feature de design system passou em gates, reviews e contrato (10/10) e foi rejeitada pelo dono ao ver os prints: controles pequenos e visual fora do padrão. Nada no harness descrevia o padrão visual de forma mensurável:

- os primitivos do shadcn base-nova vêm com `h-8` (32 px) e não há token de altura de controle;
- o tema neutro padrão do shadcn falha a WCAG 1.4.11: `--input` sobre o fundo 1,26:1 e o anel `ring/50` 1,54:1 no claro (calculado sobre os valores da doc de theming);
- o base-nova põe `md:text-sm` nos campos, e o iPad (≥ 768 px) dá zoom ao focar um campo de 14 px;
- o contrato não tinha critério de alvo, fonte ou contraste, e ninguém olhava a tela antes do PR.

Auditorias de código de dois projetos que seguem o mesmo padrão acharam as mesmas falhas nos dois: 44 px aplicado à mão em cada uso (de 80 a 150 ocorrências), borda de campo e foco abaixo de 3:1, erro e sucesso abaixo de 4,5:1, reduced motion parcial, portais `z-50` abaixo do header, textos fixos e nenhum teste de contraste, axe ou visual.

Pesaram:
- **O visual já escolhido:** shadcn base-nova sobre Base UI, Tailwind v4 e Geist. O Material 3 foi comparado lado a lado com o base-nova.
- **`components/ui` como o CLI gerou** (architecture.md §5): corrigir o primitivo à mão quebra o `shadcn add --diff` e exige ADR em cada projeto.
- **Núcleo agnóstico** (ADR 0002): nada de nome de projeto ou org nos plugins.
- **Sem dependência npm** (ADR 0001): o verificador de contraste do harness tem de ser Node puro.

## Opções consideradas

1. **Adotar o visual do Material 3** (componentes e aparência). Descartada: o dono comparou lado a lado e manteve o base-nova; trocaria todos os primitivos dos projetos.
2. **Pacote de tema e registry compartilhados agora**, antes das regras. Descartada: só um projeto migraria de início, a API do pacote congelaria sem um segundo uso, e as regras continuariam sem estar escritas no harness.
3. **Só regras em texto**, sem modelo de tema. Descartada: cada projeto recriaria os tokens e o bloco de base, com as mesmas falhas das auditorias.
4. **Regras mensuráveis no harness, mais um modelo de tema para copiar; o pacote compartilhado fica para depois**, referenciado por uma chave opcional da config.

## Decisão

Opção **4**, decidida pelo dono em 28/11/2026 (ajuste de escopo do épico #311):

- **Fundação:** a **estrutura** do Material 3 (tokens em camadas, pares superfície/conteúdo, `--input` ≠ `--border`, papéis tipográficos, densidade com piso de toque, poucos níveis de elevação), com as regras da **WCAG 2.2 AA**. O visual continua o do base-nova.
- **Regras mensuráveis** em `stack:nextjs` → `references/design-system.md`: alvo de 44 px com `pointer: coarse`, 36–40 px com mouse e piso de 24 px; campo com ≥ 16 px em qualquer largura; texto ≥ 4,5:1; `--input` e foco ≥ 3:1 com a opacidade aplicada; foco visível e não encoberto; reduced motion global; safe areas; reflow a 320 px.
- **Ordem de resolução:** `components/ui` → item do design system (com `ui.designSystem.registry`) → wrapper ou molécula do projeto → componente novo.
- **Os 44 px no tema, não em cada uso:** CSS por `data-slot` no `globals.css` (`min-height`/`min-width` pelo token que muda no `pointer: coarse`, fora de `@layer` onde há briga com a utility). O caminho foi validado com as classes do JSON publicado do base-nova, compiladas pelo Tailwind 4.3.5 e medidas no Chrome com mouse e com toque emulado. Wrapper por componente e fork do `cva` ficam como alternativas (o fork, só com ADR do projeto).
- **Modelo de tema** em `plugins/stack/templates/next/globals.css`: tokens, paleta neutra de exemplo que passa em todos os pares calculados e o bloco de base. O projeto copia e troca **só o bloco de marca** (6 a 10 variáveis em `:root` e `.dark`).
- **Pacote depois, pela regra de dois consumidores:** o pacote de tema e o registry shadcn são extraídos para uma biblioteca compartilhada fora do harness só quando **dois projetos** tiverem convergido no modelo. Até lá, o modelo copiado é a fonte. A chave `ui.designSystem` (`theme`, `registry`, `version`, `references`) é **opcional** e só aponta para o pacote quando ele existir; o harness não cita a biblioteca por nome.
- **Checagens nas sub-issues seguintes do épico:** gate de contraste com verificador embutido em Node puro (#313), itens no `/flow:review` (#314), critérios no contrato e no evaluator (#315) e aprovação visual dos prints em 360 px e desktop antes do PR de feature com tela (#316).

## Consequências

- **Melhora:** "pequeno" e "fora do padrão" viram números que um agente confere (altura, fonte, razão de contraste); a correção da altura e da fonte sai de cada uso para um lugar só, que sobrevive ao `shadcn add --overwrite`; o tema padrão do shadcn deixa de ser copiado com `--input` e `ring` reprovados.
- **Piora:** o bloco por `data-slot` depende dos nomes de slot do base-nova; um slot renomeado no upstream deixa o controle pequeno sem erro. A lista de slots tem de ser conferida quando o shadcn mudar o estilo. O `--ring` do claro fica quase preto, porque a 50 % uma cor de marca média não chega a 3:1.
- **Passa a exigir:** conferir o contraste ao trocar a marca (a referência lista os pares; o gate da #313 automatiza); usar `min-h-control` e os tokens no lugar de `h-11`, `z-[100]` e hex.
- **Migração:** projeto existente compara o `globals.css` com o modelo, adota o bloco de base, corrige `--input` e `--ring` e remove o `h-11` aplicado à mão (passos em "Adoção em projeto existente" na referência e no CHANGELOG). Código existente não é migrado à força.

## Evidência

No harness:

```bash
grep -n "## 4. Os 44 px no componente" plugins/stack/skills/nextjs/references/design-system.md
grep -n "MARCA" plugins/stack/templates/next/globals.css
grep -n "design-system.md" plugins/stack/skills/nextjs/SKILL.md plugins/stack/skills/nextjs/references/architecture.md
node --test --test-name-pattern "ui.designSystem" tests/harness.test.mjs
claude plugin eval plugins/stack --tag nextjs --ablation none --no-publish
```

Resultado em 2026-11-28: a referência traz as regras, a ordem de resolução e o caminho dos 44 px; o modelo marca o bloco de marca; o `SKILL.md` e o §5 da arquitetura apontam para a referência; o teste do schema passa (chave opcional, só as quatro propriedades). Os contrastes da paleta modelo estão na tabela da seção 9 da referência.

Num projeto consumidor:

```bash
diff <(grep -o -- '--[a-z-]*:' app/globals.css | sort -u) <(grep -o -- '--[a-z-]*:' <harness>/plugins/stack/templates/next/globals.css | sort -u)
```

Mostra os tokens do modelo que o projeto ainda não tem (ajuste o caminho do `globals.css` ao `tailwindCssFile` do `components.json`).

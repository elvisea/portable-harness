# Design system mensurável (Next.js + shadcn)

Vale para projeto com `components.json` (shadcn/ui), salvo ADR. Complementa o [architecture.md](architecture.md) §5, que define onde cada componente mora e como o shadcn entra; aqui ficam o padrão visual **mensurável** (alvo, fonte, contraste, foco, movimento) e os tokens que o sustentam. O modelo de tema é o [`templates/next/globals.css`](../../../templates/next/globals.css) do plugin.

## 1. Fundação

- **Visual:** o do shadcn **base-nova** (Base UI, Tailwind v4, Geist). O padrão não troca a aparência do base-nova; corrige só o que ele deixa abaixo das regras da seção 3.
- **Estrutura (Material 3):** só a organização, não a aparência.
  - **Tokens em camadas:** marca (primitivo) → papel (`--primary`, `--muted-foreground`) → componente (`--control-*`, `--z-*`, `--elevation-*`). Componente usa papel ou token de componente, nunca valor fixo.
  - **Pares superfície/conteúdo:** todo fundo tem o seu `-foreground`.
  - **`--input` ≠ `--border`:** `--input` é a borda de controle (campo, checkbox) e precisa de 3:1; `--border` é decorativo (divisor, contorno de card) e não precisa.
  - **Papéis tipográficos:** display, headline, title, body e label, no lugar de tamanhos soltos.
  - **Densidade com piso de toque:** o controle pode ser compacto com mouse, mas nunca abaixo do piso, e cresce no toque.
  - **Poucos níveis de elevação:** no escuro, a superfície mais alta é mais clara (card, popover), e a sombra é secundária.
- **Regras (WCAG 2.2 AA):** contraste de texto (1.4.3), contraste de não texto (1.4.11), reflow (1.4.10), foco visível (2.4.7), foco não encoberto (2.4.11) e alvo mínimo (2.5.8). O alvo de 44 px no toque vem do 2.5.5 (AAA), adotado como padrão.

## 2. Ordem de resolução

Antes de escrever um componente, nesta ordem:

1. **`components/ui`:** o primitivo do shadcn, já instalado ou adicionado pelo CLI (`shadcn search` e `shadcn docs` antes de concluir que não existe; architecture.md §5, "CLI do shadcn").
2. **Item do design system:** com `ui.designSystem.registry` no `.harness/config.json`, procure no registry dele (`shadcn search @<ns> -q <termo>`, `shadcn view @<ns>/<item>`; com `owner/repo`, confira no `shadcn --help` da versão como buscar) e adicione de lá. Reimplementar item que o design system tem é proibido.
3. **Wrapper ou molécula do projeto:** `components/atoms` (variante fixada de um primitivo) ou `components/molecules` (campo com rótulo, dica e erro).
4. **Componente novo:** só quando nenhum dos anteriores serve. Ele segue os tokens e as regras da seção 3 desde o primeiro commit.

## 3. Regras mensuráveis

| Regra | Valor | Critério | Como o modelo de tema cobre |
| --- | --- | --- | --- |
| Alvo de toque | **44 × 44 px** com `pointer: coarse` | 2.5.5 (AAA, adotado) | `--control-height-md` e `--control-target` sobem para 2,75rem no toque; CSS por `data-slot` (seção 4) |
| Alvo com mouse | **36–40 px** nos controles | padrão do harness | `--control-height-md` = 2,25rem; `-lg` = 2,5rem |
| Piso de alvo | **24 × 24 px** em tudo, ou espaçamento que dê o círculo de 24 px | 2.5.8 | `--control-target` = 1,5rem nos itens de menu e lista |
| Fonte de campo | `input`, `select`, `textarea` e o `SelectTrigger` com **≥ 16 px em qualquer largura** | evita o zoom do iOS/iPadOS ao focar | regra fora de camada que vence `text-sm` e `md:text-sm` |
| Texto | **≥ 4,5:1** (texto grande ≥ 3:1) | 1.4.3 | paleta modelo conferida (seção 9) |
| Borda de controle e foco | `--input` e o anel de foco **≥ 3:1** sobre `background` e `card`, **com a opacidade aplicada** (`ring/50` é o anel a 50 %) | 1.4.11 | `--input` e `--ring` da paleta modelo |
| Foco visível | todo controle focável mostra o anel; `outline-none` só com anel substituto | 2.4.7 | `outline-ring` sólido no base, no lugar do `outline-ring/50` |
| Foco não encoberto | o elemento focado não some atrás de header ou tab bar fixos | 2.4.11 | `scroll-padding-top: var(--header-height)` e `scroll-padding-bottom` com a tab bar |
| Movimento reduzido | `prefers-reduced-motion: reduce` desliga animação, transição e scroll suave **no projeto todo** | 2.3.3 (AAA, adotado) | bloco global com `!important` e `--duration-*` zerados |
| Safe areas | conteúdo fixo longe do notch e da barra de gestos | padrão do harness | `pt-safe`, `pb-safe`, `px-safe`, `bottom-above-tab-bar` e `viewportFit: "cover"` |
| Reflow | sem rolagem horizontal a **320 px** de largura | 1.4.10 | sem largura fixa em px; `min-w-0` em item flex com texto; tabela larga rola dentro do próprio contêiner |

Inativo (desabilitado) fica fora do 1.4.11. Estado de erro não depende só da cor: a mensagem em texto (seção 5) é o que comunica.

## 4. Os 44 px no componente, não em cada uso

Os primitivos do base-nova vêm com `h-8` (32 px) no `cva` (`button`, `input`, `select-trigger`, `toggle`, `tabs-list`) e não há token de altura de controle. Pôr `className="h-11"` em cada uso espalha o número pelo código e falha no primeiro uso esquecido. Três caminhos que a doc permite:

| Caminho | Como | Custo |
| --- | --- | --- |
| **CSS por `data-slot`** (recomendado) | no `globals.css`, `min-height`/`min-width` pelos `data-slot` dos primitivos, com o valor do token que muda no `pointer: coarse` | um lugar só; sobrevive a `shadcn add --overwrite`; cobre o primitivo usado dentro de outro (paginação, calendário) |
| Wrapper ou variante em `components/atoms` | `AppButton` que compõe `Button` com `cn("min-h-control", className)` | todo uso precisa importar o wrapper, e o primitivo cru continua pequeno |
| Fork do componente | editar o `cva` em `components/ui` | exige ADR do projeto e atualização só por `add --diff` (architecture.md §5) |

**Recomendado: CSS por `data-slot`.** A doc do shadcn diz que todo primitivo tem `data-slot` "para estilo". O modelo usa estes, conferidos no JSON publicado (`ui.shadcn.com/r/styles/base-nova/<componente>.json`): `button`, `toggle`, `select-trigger`, `input`, `input-group`, `input-group-control`, `tabs-list`, `select-item`, `combobox-item`, `command-item` e os `dropdown-menu-*-item`.

Por que funciona:
- `min-height` prevalece sobre `height`: o `h-8` continua no componente e o `min-height` de 2,75rem ganha no toque. Não há briga de cascata pela mesma propriedade.
- Onde há briga (o `min-w-8` do `toggle`, o `md:text-sm` do `input`), a regra fica **fora de `@layer`**: no CSS, declaração sem camada vence qualquer camada, inclusive a `utilities` do Tailwind.
- Casos compostos: dentro do `InputGroup` quem tem a altura é o grupo (o botão interno fica com o piso); a `tabs-list` leva 7 px a mais, porque a aba tem `h-[calc(100%-1px)]` dentro de `p-[3px]`.

**Validado em 28/11/2026** com as classes do JSON do base-nova compiladas pelo Tailwind 4.3.5 e medidas no Chrome. Com mouse a 1280 px: botão, ícone, input, select, input group e toggle com 36 px, e a aba com 36 px. No toque emulado a 820 px (iPad): todos com 44 px, o botão de ícone com 44 × 44, os campos e o `SelectTrigger` com 16 px apesar do `md:text-sm`, e a aba com 44 px. Não foram medidos: os itens de menu dentro de portal e o comportamento no Safari real. Reconfira a lista de slots quando o shadcn mudar o estilo.

Checkbox, radio e switch têm 16 px visuais com área de clique ampliada por `after:-inset-*` no base-nova. Use sempre com `FieldLabel` clicável e, no toque, a linha do `Field` com `min-h-target`.

Quando o design system tiver registry (`ui.designSystem.registry`), os primitivos divergentes vêm de lá com a altura por token. Aí o bloco por `data-slot` sai do projeto.

## 5. Moléculas de formulário

O campo do projeto é uma molécula em `components/molecules/form/` que compõe `Field` + `FieldLabel` + controle + `FieldDescription` + `FieldError` (architecture.md §5). Regras:

- **A mensagem fica ligada ao campo** por `aria-describedby` (a dica e o erro, juntos, quando há os dois) e `aria-invalid` no controle.
- **Sem `role="alert"` na mensagem do campo.** O `FieldError` do base-nova renderiza `role="alert"` antes do spread das props. A molécula passa `role={undefined}` para tirar. Com vários campos inválidos, o leitor de tela anunciaria todos de uma vez. O alerta é **um só na tela** (um `Alert` no topo do formulário, focado no envio).
- **A dica não some quando há erro.**
- **ids gerados** (`useId`), nunca fixos: duas instâncias na mesma tela colidem.
- **`cn("min-h-control", className)`**, nunca `className ?? "h-11"`. Com o `??`, qualquer `className` passado apaga a altura.
- **Os `aria-*` depois do spread** (`{...props}` primeiro): quem chama não desliga a ligação sem querer.

```tsx
"use client";
import { useId } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type TextFieldProps = React.ComponentProps<typeof Input> & { label: string; hint?: string; error?: string };

export function TextField({ id, label, hint, error, className, ...props }: TextFieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
      <Input
        {...props}
        id={fieldId}
        className={cn("min-h-control", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
      />
      {hint && <FieldDescription id={hintId}>{hint}</FieldDescription>}
      {error && <FieldError id={errorId} role={undefined}>{error}</FieldError>}
    </Field>
  );
}
```

Os imports seguem os aliases do `components.json` (`shadcn info --json`).

## 6. Textos

- **Nenhum texto fixo em componente**, nem em pt-BR nem em inglês. Rótulo, dica, erro, `aria-label` e texto de leitor de tela entram por prop (ou pelo dicionário de i18n do projeto, passado pela view).
- **Os rótulos em inglês dos primitivos gerados são sobrescritos por prop:** `text` em `PaginationPrevious` e `PaginationNext`. Onde o gerado não aceita prop (o "Close" do `DialogContent`, o "More pages" da reticência, o "Previous slide" do carrossel), use a saída que ele dá (`showCloseButton={false}` + `DialogClose` próprio com o rótulo) ou componha a parte no wrapper. Edição em `components/ui` só com ADR.

## 7. Tokens

O modelo de tema já traz todos. O projeto ajusta os valores, não cria escala paralela.

- **Papéis do shadcn** (`background`, `foreground`, `card`, `popover`, `primary`, `secondary`, `muted`, `accent`, `destructive`, `border`, `input`, `ring`), mais **`heading`, `surface`, `highlight`, `success`, `warning` e `info`**, cada um com `-foreground`.
- **`accent` é fundo sutil** (hover, item ativo de menu), como no shadcn. Nunca cor de marca: a cor de destaque da marca é `highlight`.
- **Controle:** `--control-height-sm|md|lg` e `--control-target`, expostos como `h-control`, `h-control-sm`, `h-control-lg`, `min-h-target` e `min-w-target` (namespace `--spacing-*`).
- **z-index:** `--z-header`, `--z-overlay`, `--z-popover`, `--z-toast` e `--z-skip`, usados como `z-(--z-header)`. O Tailwind v4 não tem namespace de tema para z-index; o `z-(<variável>)` é o caminho da doc.
- **Sombra e duração:** `shadow-raised`, `shadow-overlay`, `shadow-modal` (`--shadow-*`); `duration-(--duration-fast|normal|slow)`, zeradas no movimento reduzido.
- **Papéis tipográficos** no namespace `--text-*`: `text-display`, `text-headline`, `text-title`, `text-body`, `text-body-sm` e `text-label`, cada um com `--line-height`, `--letter-spacing` e `--font-weight` quando precisa.
- **Tamanho, fonte, raio e cor só por token.** Nada de `h-[44px]`, `text-[13px]`, `rounded-[6px]` ou hex no componente. O gate `architecture` já acusa a cor da paleta do Tailwind (`cor-crua`).
- **Marca isolada** num bloco de 6 a 10 variáveis (`--primary`, `--primary-foreground`, `--highlight`, `--highlight-foreground`, `--ring` e `--radius`, em `:root` e `.dark`), marcado no modelo. A fonte da marca entra pelo `next/font` (`--font-geist-sans` ou a variável que o projeto usar). Token exclusivo de um produto (cor de um parceiro, de uma rede social) fica no tema dele, fora do núcleo.

## 8. Armadilhas reais

- **O tema neutro padrão do shadcn falha a 1.4.11.** Calculado sobre os valores da doc de theming (WCAG 2.x, composição em sRGB):

  | Par (padrão do shadcn) | Claro | Escuro | Mínimo |
  | --- | --- | --- | --- |
  | `--input` (= `--border`) sobre `background` | 1,26:1 | 1,47:1 | 3:1 |
  | `--ring` sobre `background` | 2,59:1 | 4,18:1 | 3:1 |
  | `ring/50` (o anel do componente) sobre `background` | 1,54:1 | 1,87:1 | 3:1 |
  | `muted-foreground` sobre `muted` | 4,34:1 | 5,83:1 | 4,5:1 |
  | `destructive` sobre `destructive/10` (botão destrutivo) | 3,99:1 | 5,30:1 (`/20`) | 4,5:1 |

  Corrija `--input` e `--ring` no tema, sem mexer no componente. O anel do base-nova é `ring-ring/50`: o `--ring` precisa passar **já a 50 %**.
- **Portais `z-50` abaixo do header.** `Select`, `DropdownMenu`, `Dialog` e `Popover` do base-nova abrem em portal com `z-50`. Header fixo com `z-[100]` cobre o menu aberto. Use `z-(--z-header)` (40), abaixo dos portais.
- **`.tabular-nums` não troca a família da fonte.** A utility do Tailwind só liga `font-variant-numeric`. Redefinir `.tabular-nums` com `font-family: var(--font-mono)` troca a fonte de todo número alinhado. Número em mono é utility própria (`@utility nums-mono`).
- **`scroll-smooth` global ignora o movimento reduzido.** `<html className="scroll-smooth">` rola animado para todos. Use `motion-safe:scroll-smooth` (e o `data-scroll-behavior="smooth"` de [gotchas.md](gotchas.md) § Scroll suave). O bloco global de movimento reduzido do modelo também zera o `scroll-behavior`.
- **`md:text-sm` no campo.** O base-nova põe `text-base md:text-sm` no `Input` e no `Textarea`, e `text-sm` no `SelectTrigger`. O iPad tem 768 px ou mais, e o campo de 14 px dá zoom ao focar. O modelo corrige fora de camada.
- **`hover:bg-primary/80` com marca clara.** O hover do botão primário é o `primary` a 80 % sobre o fundo. Com marca de luminância média, o `primary-foreground` cai abaixo de 4,5:1 só no hover. Confira o par composto.

## 9. Modelo de tema

[`templates/next/globals.css`](../../../templates/next/globals.css): `@import "tailwindcss"`, `@custom-variant dark`, `@theme inline` (papéis, raio, fonte, controle, sombra), `@theme` (papéis tipográficos, larguras, easing), `:root` e `.dark` com a paleta neutra de exemplo, o bloco de base e os pisos fora de camada. A paleta passa em todos os pares abaixo, calculados com composição em sRGB:

| Par | Claro | Escuro | Mínimo |
| --- | --- | --- | --- |
| `foreground` / `background` | 19,79 | 18,96 | 4,5 |
| `muted-foreground` / `background` · `muted` · `card` | 6,00 · 5,34 · 6,00 | 7,98 · 6,09 · 7,22 | 4,5 |
| `primary-foreground` / `primary` · `primary/80` (hover) | 17,16 · 9,12 | 14,22 · 9,15 | 4,5 |
| `highlight-foreground` / `highlight` | 6,16 | 7,78 | 4,5 |
| `destructive` / `background` · tinta do botão (`/10` claro, `/20` escuro) | 6,66 · 5,56 | 7,40 · 5,61 | 4,5 |
| `success` · `warning` · `info` / `background` | 6,45 · 6,18 · 6,49 | 9,10 · 10,45 · 8,63 | 4,5 |
| `-foreground` / `success` · `warning` · `info` | 6,18 · 5,92 · 6,21 | 9,10 · 10,45 · 8,63 | 4,5 |
| `muted-foreground` / `input/30` (placeholder no escuro) | — | 5,86 | 4,5 |
| `input` / `background` · `card` | 3,95 · 3,95 | 4,08 · 3,69 | 3 |
| `ring/50` / `background` · `card` | 3,18 · 3,18 | 3,76 · 3,74 | 3 |

O projeto troca **só os blocos "MARCA"**. Ao trocar, refaça a conta dos pares que envolvem `primary`, `highlight` e `ring`. O `--ring` claro fica escuro de propósito: a 50 %, cor de marca média não chega a 3:1.

**Adoção em projeto existente:**
1. Abra o `globals.css` do projeto (o `tailwindCssFile` do `components.json`) ao lado do modelo e compare bloco a bloco. Mantenha os `@import` que o `shadcn init` gerou e a marca atual.
2. Acrescente os papéis que faltam (`surface`, `heading`, `highlight`, `success`, `warning`, `info` e os `-foreground`) no `@theme inline`, no `:root` e no `.dark`. Onde o projeto usava `accent` como cor de marca, troque o uso para `highlight`, e o `accent` volta a ser o fundo sutil.
3. **Corrija `--input` e `--ring`** nos dois temas até passarem a 3:1 (o `ring` com a opacidade de 50 % aplicada), e troque o `outline-ring/50` do `@layer base` por `outline-ring`.
4. Traga o bloco de base inteiro: `scroll-padding`, foco sólido, os pisos fora de camada (fonte de campo e alvo por `data-slot`), movimento reduzido e safe areas. Ponha `viewportFit: "cover"` no `viewport` do layout raiz.
5. Procure e remova o que o bloco tornou redundante: `h-11`/`min-h-11` aplicados à mão em cada uso, `z-[100]` no header, `scroll-smooth` sem `motion-safe:` e redefinições de `.tabular-nums`.
6. Abra as telas em 360 px com toque emulado e em desktop, e confira os alvos e o foco com o teclado.

## 10. Config `ui.designSystem` (opcional)

Só quando houver pacote de tema ou registry compartilhado. Sem a chave, vale o modelo de tema copiado.

```json
{
  "ui": {
    "designSystem": {
      "theme": "<pacote do tema>",
      "registry": "<namespace do registry (@meu-ds) ou owner/repo>",
      "version": "<versão do pacote>",
      "references": ["docs/design/referencia-360.png", "https://exemplo.com/print-desktop.png"]
    }
  }
}
```

- `theme`: o pacote CSS importado no `globals.css` no lugar dos blocos do modelo (a marca continua no projeto).
- `registry`: de onde vêm os itens da ordem de resolução (seção 2, passo 2).
- `version`: a versão do pacote em uso, para o review conferir com o `package.json`.
- `references`: caminhos no repo ou URLs de prints de referência visual, para a aprovação visual comparar.

## 11. Dependências do shadcn e modo escuro

O anel de cada pacote que o shadcn instala, gera ou documenta (Tailwind, Base UI, CLI, ícones, fonte, `cva`, `cn`, `tw-animate-css`, `next-themes`) está em [packages.md](packages.md), com a data da avaliação. Os que ficam fora de Adotar (`cva`, `cn` e `tw-animate-css` em Avaliar; `next-themes` e `clsx` em Evitar) entram pelo ADR modelo [adr-shadcn-deps.md](adr-shadcn-deps.md): o projeto copia para `docs/adr/` com o `sdd:adr` antes do primeiro `shadcn init` (ou na adoção, se o shadcn já está instalado), refazendo a consulta ao registro. Sem esse ADR, o `/flow:review` acusa os pacotes.

- `cva` só em `components/ui`; `cn` só em `components/ui` e no `lib/utils.ts` (o código do projeto importa do alias `utils`); `tw-animate-css` só no `@import` do `globals.css`.
- `lib/utils.ts` antigo (`twMerge(clsx(...))`): `clsx` está em Evitar. Issue de migração e `shadcn migrate cn`.

**Modo escuro sem pacote.** O `next-themes`, que a doc do shadcn indica, está em Evitar (abandonado). Pela ordem de decisão, vale a doc oficial do Next (guia "Preventing flash before hydration", `docs/01-app/02-guides/preventing-flash-before-hydration.mdx`, conferido em 28/11/2026): um script inline no `<head>` do layout raiz aplica o tema salvo antes da pintura, e o `<html>` leva `suppressHydrationWarning`. Adaptado à classe `.dark` do modelo de tema (`@custom-variant dark (&:is(.dark *))`) e à preferência do sistema:

```tsx
// app/layout.tsx (server component)
const themeScript = `(function(){try{var t=localStorage.getItem("theme");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.style.colorScheme=d?"dark":"light"}catch(e){}})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
```

```ts
// lib/theme.ts: chamado pelo toggle (client component)
export type Theme = "light" | "dark" | "system";

export function setTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", theme);
  } catch {}
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}
```

- O script fica no layout raiz, que é server component: não renderize `<script>` dentro de client component (é o aviso do React 19 que o `next-themes` dispara).
- O toggle lê o tema atual num efeito (`localStorage` e a classe do `<html>`), nunca no render: o servidor não sabe o tema, e ler no render dá erro de hidratação ([gotchas.md](gotchas.md)).
- Com o tema em `"system"`, a troca do sistema com a página aberta só vale no próximo carregamento. Se o projeto precisar, o toggle escuta `matchMedia("(prefers-color-scheme: dark)")` com `addEventListener("change", ...)`.
- Com cookie no lugar do `localStorage` (o guia do Next mostra as duas), o script lê o cookie; ler `cookies()` no layout raiz tira a página do pré-render estático.

Não foi medido no navegador: o esboço segue o guia do Next e precisa da conferência do projeto (claro, escuro e sistema, sem flash no primeiro carregamento).

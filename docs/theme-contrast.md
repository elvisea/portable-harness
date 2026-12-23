# Contraste do tema e regras de design system

O gate `architecture`, com `architecture.next` ligado, mede o contraste do tema e acusa os desvios mais comuns do design system no código do front. O padrão visual está em `stack:nextjs` → `references/design-system.md`. Este documento descreve o que cada regra checa e como configurá-la.

| Regra | Nível | O que acusa |
| --- | --- | --- |
| `contraste-tema` | erro (segue o `mode`) | par de cores do tema abaixo do mínimo da WCAG 2.2, no tema claro ou no escuro |
| `valor-arbitrario` | aviso (sinal) | tamanho, fonte, raio ou cor em `[]` fora de `components/ui` |
| `input-fonte-pequena` | aviso (sinal) | campo com fonte abaixo de 16 px |

As três seguem `architecture.next.mode` e `rules`, como as outras regras do Next ([/flow:gates](../plugins/flow/commands/gates.md)). `valor-arbitrario` e `input-fonte-pequena` são sinais: com `mode: "error"`, ficam em aviso, salvo se `rules` disser outra coisa. Para ligar só o contraste, use `{ "architecture": { "next": { "rules": { "contraste-tema": "error" } } } }`.

## `contraste-tema`

### Onde está o CSS

Sem configuração, o gate procura cada `app/globals.css` e `src/app/globals.css` dentro das `roots` do Next. Num monorepo com `roots: ["apps"]`, encontra um arquivo por app e mede cada um separadamente. `node_modules`, `.next` e `dist` ficam de fora. O `@import` relativo (`@import "./brand.css"`) é lido no lugar, no gate e na CLI. O de pacote (`@import "tailwindcss"`) não é lido. Se faltar uma variável e houver import não lido, a mensagem do par diz `import não resolvido: <spec>`.

Com outro caminho, declare `ui.contrast.css`, relativo ao `packageDir`. Cada arquivo é um tema medido sozinho. Se um caminho declarado não existir, isso é achado. Se nenhum CSS for encontrado sem configuração, o gate mostra um aviso. O mesmo vale para o CSS que existe mas não define `--background` nem `--foreground` (nem `--color-background`/`--color-foreground` no `@theme`): o projeto ainda não tem tema, o contraste não é medido e o gate avisa. Só esse par conta: um CSS com `--primary` ou `--card` e sem ele também cai no aviso. Se o tema existe e falta um token dele, ou se um `@import` relativo do tema não existe, isso é achado.

### Verificador

- **Embutido** (`plugins/flow/scripts/lib/contrast.mjs`): Node puro, sem dependência. A interface é `checkContrast({ css: string[], themes?, pairs? }) → { ok, results, failures }`.
- **Do pacote de tema:** com `ui.designSystem.theme` (o nome do pacote) apontando para um pacote instalado no projeto que exporta `<pacote>/test` com `checkContrast`, o gate usa o verificador dele. O `exports` é resolvido como no `import()` do Node (condições `import`, `node` e `default`), a partir do `packageDir`. Se o pacote exportar `<pacote>/theme.css`, esse arquivo entra antes do CSS do projeto. Os pares padrão vêm de `defaultPairs` ou de `DEFAULT_PAIRS` do pacote.
  - Pacote não instalado ou sem `./test`: vale o embutido, sem aviso.
  - Pacote que existe mas não carrega (erro de sintaxe, dependência faltando, sem `checkContrast`): aviso com a mensagem, e a medição segue com o embutido.

### Temas

- **Claro:** `:root`, sobrescrito por `.light`, `html.light`, `:root.light` ou `.light:root`, se houver.
- **Escuro:** `:root` sobrescrito por `.dark`, `html.dark`, `:root.dark` ou `.dark:root`. Outro seletor (`[data-theme="dark"]`) fica para a CLI, com `--theme`.

Se nenhum seletor do escuro aparecer no CSS e o projeto usar `dark:` nas classes, tiver o script de tema do `stack:nextjs` (`themeScript` ou `classList.toggle("dark"` num `.ts`/`.tsx`) ou tiver `next-themes` no `package.json` (projeto que ainda não migrou), o gate avisa que o tema escuro não foi medido. Sem esse aviso, o escuro repetiria o claro e passaria por omissão.

Os seletores são separados por vírgula fora de parênteses, colchetes e aspas (`:is(.a, .b)`, `[data-x="a,b"]`), e `\"` dentro de string não fecha a string. As variáveis de `@theme` e `@theme inline` (Tailwind v4) entram como base dos dois temas. Os `var()` são resolvidos em cada tema, então `--color-primary: var(--primary)` muda com o `.dark`. Variável dentro de `@media` ou `@supports` não conta como tema base. A de `@layer` conta.

### Cores aceitas

- hex com 3, 4, 6 ou 8 dígitos;
- `rgb()`, `rgba()`, `hsl()` e `hsla()`, com vírgulas ou com a sintaxe moderna;
- `oklch()` e `oklab()`;
- `color-mix(in oklab | srgb | srgb-linear, …)`;
- `transparent`, `white` e `black`.

Qualquer outra cor (outro nome de cor, `currentColor`, outro espaço no `color-mix`) e variável ausente viram erro do par. O par não passa por omissão.

### Fórmulas

- **Contraste:** luminância relativa e razão `(L1 + 0,05) / (L2 + 0,05)` da WCAG 2.x, com o limiar de 0,04045 na linearização do sRGB. A comparação usa o valor exato (4,499 não atinge 4,5). A exibição arredonda para duas casas, mas trunca quando o arredondamento alcançaria o mínimo de um par que reprovou.
- **OKLCH e OKLab:** a conversão para sRGB passa por OKLab, LMS, XYZ (D65) e sRGB linear, com as matrizes do `conversions.js` da CSS Color 4. A cor fora do gamut é cortada por canal, que é o que os navegadores fazem na prática. A CSS Color 4 pede mapeamento de gamut, mas os tons neutros e as paletas usuais não chegam a esse caso.
- **`color-mix()`:** segue a CSS Color 5, com alpha pré-multiplicado. O `/50` do Tailwind v4 compila para `color-mix(in oklab, <cor> 50%, transparent)`, que dá a mesma cor com alpha 0,5.
- **Alpha:** a cor translúcida (`--input: oklch(1 0 0 / 15%)`, `ring/50`, `bg-destructive/10`) é composta sobre a superfície em sRGB codificado, como o navegador faz. A superfície translúcida é composta sobre `under` (padrão: `background`), e o `under` é composto sobre o branco.

### Pares padrão

O gate gera os pares só para os papéis que o tema define.

| Conteúdo | Superfície | Mínimo |
| --- | --- | --- |
| `foreground` | `background` | 4,5:1 |
| `X-foreground`, para cada papel `X` com par (`primary`, `secondary`, `accent`, `card`, `popover`, `sidebar-*`…) | `X` | 4,5:1 |
| `foreground` e `muted-foreground` | `background`, `card`, `muted` e `popover` | 4,5:1 |
| `destructive`, `success`, `warning` e `info` como texto | `background` e `card` | 4,5:1 |
| `input` (borda do campo) e `ring` (foco) | `background` e `card` | 3:1 (WCAG 1.4.11) |
| `ring` na opacidade usada (`ring-ring/50`, `outline-ring/50`) | `background` e `card` | 3:1 |

O par do `ring` com opacidade só entra quando o projeto usa a classe. O gate procura `ring-ring/N` e `outline-ring/N` nos `.tsx` das `roots` e no próprio CSS do tema. O CSS padrão do shadcn traz `outline-ring/50` no `@layer base`. `--border` é decorativo (divisor, contorno de card) e não entra: a borda do campo é `--input`.

O tema neutro padrão do shadcn reprova estes pares, entre outros:

| Tema | Par | Razão |
| --- | --- | --- |
| claro | `input` sobre `background` | 1,26:1 |
| claro | `ring/50` sobre `background` | 1,54:1 |
| claro | `muted-foreground` sobre `muted` | 4,34:1 |
| escuro | `input` (15% de alpha) sobre `card` | 1,57:1 |

### Pares do projeto e dispensas

```json
{
  "ui": {
    "contrast": {
      "css": ["apps/web/app/globals.css"],
      "pairs": [
        { "fg": "success", "bg": "background", "reason": "texto de confirmação" },
        { "fg": "destructive", "bg": "destructive", "bgOpacity": 0.1, "reason": "alerta com tint (bg-destructive/10)" },
        { "fg": "chart-1", "bg": "card", "min": 3, "kind": "ui", "reason": "série do gráfico" }
      ],
      "skip": [
        { "fg": "ring", "bg": "card", "theme": "dark", "fgOpacity": 0.5, "reason": "anel em duas camadas: o ring/50 fica sobre um outline sólido de 3:1" }
      ]
    }
  }
}
```

O achado aponta a linha da declaração do `fg` no bloco do tema que reprovou (`.dark` no escuro, `:root` no claro). Se a declaração estiver num arquivo importado, aponta a linha 1.

- **`pairs`:** soma pares aos padrão. Campos: `fg`, `bg` e `reason` obrigatórios; `min` (padrão 4,5 para `text` e 3 para `ui`), `kind`, `fgOpacity`, `bgOpacity` e `under` opcionais. Os nomes vão sem o `--`. Se só existir `--color-x` no `@theme`, ele é usado.
- **`skip`:** dispensa um par padrão, só para exceção real, sempre com `reason`. Sem `theme`, vale nos dois temas. Com `fgOpacity` ou `bgOpacity`, vale só para o par nessa opacidade. Dispensa sem motivo é achado.

### CLI

```bash
theme-contrast app/globals.css                              # 0 passa, 1 algum par reprova, 2 uso incorreto
theme-contrast --ring-opacity 0.5 --json app/globals.css
theme-contrast --pairs contraste.json app/globals.css       # { "pairs": [...], "skip": [...] }, o formato de ui.contrast
```

`harness install-bin` instala o `theme-contrast`. Ele mede os arquivos dados, na ordem de cascata, com os `@import` relativos lidos no lugar. O `--pairs` segue as regras do `ui.contrast`: `min` padrão 4,5 para `text` e 3 para `ui`, `kind` deduzido do `min`, e `skip` sem `reason` sai com 2. O `--theme` separa no primeiro `=`, então `--theme 'dark=:root,[data-theme="dark"]'` funciona. A CLI não procura `ring-ring/50` no código: passe a opacidade com `--ring-opacity`.

## `valor-arbitrario`

O gate acusa, em `.tsx` fora de `components/ui`, teste e story:

- **tamanho, espaço, posição, fonte e raio com unidade absoluta (`px`, `rem`, `em`, `pt`):** `w-`, `h-`, `size-`, `min-w-`, `min-h-`, `max-h-`, `p-*`, `m-*` (inclusive negativo, `-mt-[3px]`), `gap-*`, `space-x-`/`space-y-`, `inset-*`, `top-`, `right-`, `bottom-`, `left-`, `start-`, `end-`, `text-`, `leading-` e `rounded-*`. Exemplos: `h-[44px]`, `p-[13px]`, `text-[13px]`, `rounded-[10px]`;
- **cor literal (hex, `rgb()`, `hsl()`, `oklch()` e afins)** em `bg-`, `text-`, `border-*`, `ring-`, `outline-`, `fill-`, `stroke-`, `from-`, `via-`, `to-`, `decoration-`, `accent-`, `caret-` e `divide-`. Exemplo: `bg-[#fff]`.

Para não gerar falso positivo, o gate **não acusa**:

- **token e valor do ambiente:** `[var(--x)]`, `[env(safe-area-inset-bottom)]`, `[--spacing(4)]`, `theme()` e `calc()` que contém algum deles (`w-[calc(100%-var(--sidebar-width))]`);
- **unidade relativa:** `%`, `ch`, `vh`, `dvh`, `vw` e `fr`, também num `calc()` que a mistura com literal (`w-[calc(100vw-2rem)]`, `h-[calc(100%-44px)]`);
- **texto para gente:** o valor de `placeholder`, `alt`, `title`, `aria-label`, `aria-description` e `aria-placeholder`;
- **número sem unidade** (`z-[60]`);
- **largura de borda e anel** (`border-[3px]`, `ring-[3px]`);
- **valor que não é cor nem medida:** `bg-[url(…)]` e `shadow-[0_1px_2px_rgba(…)]`;
- **grid:** `grid-cols-[…]` e `grid-template-*`;
- **variante com colchete:** `data-[state=open]:`, `[&>svg]:`, `min-[400px]:`.

`max-w-[…]` fica com `layout-fora-do-template`. Um `calc()` só com literais absolutos (`h-[calc(2rem+4px)]`) é acusado.

## `input-fonte-pequena`

Com o campo abaixo de 16 px, o Safari do iOS dá zoom no foco.

- **No uso:** `text-sm` ou `text-xs`, com qualquer variante (`md:text-sm`), no `className` de `<Input`, `<Textarea` ou `<SelectTrigger` (também com genérico, `<Input<Form>`), em `.tsx` fora de `components/ui`, teste e story. O texto de `placeholder` não conta. O achado sai sempre: quem usa o campo não reduz a fonte.
- **No primitivo gerado:** o shadcn gera `components/ui/input.tsx` com `text-base md:text-sm`, e o mesmo vale para `textarea.tsx` e para o `SelectTrigger` de `select.tsx`. A referência manda sobrescrever num wrapper ou no CSS, sem editar o arquivo gerado. Por isso o gate só acusa o gerado quando nenhum destes overrides existe:
  - **no CSS do tema do mesmo app:** um bloco cujo seletor mira o elemento `input`, `textarea` ou `select` (inclusive dentro de `:is()`, como no modelo `plugins/stack/templates/next/globals.css`), com `font-size` de 16 px, `1rem` ou `max(16px, …)`, ou com `@apply text-base`. `.input-group`, `.select-none` e `[data-slot="input"]` não contam;
  - **num wrapper do mesmo app:** uma molécula em `components/molecules/` que importa o primitivo (`@/components/ui/input`, `@/ui/input` ou relativo) e aplica `text-base` no `className` do próprio `<Input>`. Um `text-base` em outro elemento da molécula não conta.

## Convenção do doctor `next-ui-via-molecules`

O `harness doctor` avisa quando uma view (`features/<f>/…/view/`) ou um organismo (`components/organisms/`, do app ou da feature) importa um campo de formulário direto de `components/ui`: `input`, `textarea`, `select` (de onde vem o `SelectTrigger`) ou `input-group`. O campo vai pela molécula, que traz o rótulo, a mensagem ligada por `aria-describedby` e a fonte de 16 px (`stack:nextjs` → `references/design-system.md` § 5). O `Button` não é acusado desde a flow 0.51.0: os 44 px no toque vêm do tema por `data-slot` (§ 4), e o primitivo pode ser usado direto. O import pode vir por `@/components/ui/…`, `@/ui/…` ou caminho relativo. Molécula, átomo e template podem importar o primitivo. Import só de tipo (`import type`, `import { type X }`), teste e story não contam. Se a regra não se aplica ao projeto, use `conventions.ignore`.

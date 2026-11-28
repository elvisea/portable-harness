---
paths:
  - "components/**/*.tsx"
  - "src/components/**/*.tsx"
  - "**/app/globals.css"
  - "**/src/app/globals.css"
---

# UI e design system (Next.js)

Padrão completo: `stack:nextjs` → `references/design-system.md`. Em conflito, vale o ADR do projeto.

- **Alvo de toque:** 44 px no toque e 36–40 px com mouse, pelo tema (`data-slot` no `globals.css`, § 4). Nada de `h-11` ou altura à mão em cada uso.
- **Campo** (`input`, `textarea`, `select`) com ≥ 16 px em qualquer largura: sem `text-sm` nem `md:text-sm` no uso.
- **Formulário por molécula** de `components/molecules/form/` (rótulo, dica e erro por `aria-describedby`, § 5). `Input`, `Textarea`, `SelectTrigger` e `InputGroup` crus não entram em view nem organismo. O `Button` pode ser usado direto.
- **Textos por prop:** nenhum rótulo, dica, erro ou `aria-label` fixo no componente (§ 6).
- **Só token** para cor, tamanho, fonte, raio e z-index: sem `h-[44px]`, `text-[13px]`, hex nem `z-50` (§ 7).
- **Foco visível** em todo controle: `outline-none` só com anel substituto.
- **`components/ui` como o CLI gerou:** ajuste por tema, wrapper ou molécula. Edição no gerado só com ADR.

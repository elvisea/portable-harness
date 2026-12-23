# ADR modelo: dependências do shadcn fora de Adotar

Modelo para o projeto com `components.json` (shadcn/ui) copiar para `docs/adr/` com o `sdd:adr`. Cobre os pacotes que o CLI do shadcn gera ou documenta e que a régua de maturidade (`qa:deps-update` → `references/adoption.md`) deixa fora de Adotar. Os anéis e os dados vêm da tabela [packages.md](packages.md) (avaliação de 28/11/2026).

**Como usar:**
1. Rode `/sdd:adr` com o título abaixo. O número, a data e o "Relacionada a" são do projeto.
2. Antes de copiar, **refaça a consulta** da seção "Evidência" e troque as versões e datas do exemplo pelas do dia. Pacote que mudou de anel na tabela muda o ADR.
3. Tire do ADR o que o projeto não usa (sem animação do `tw-animate-css`, sem modo escuro) e o bloco "Legado" se o `lib/utils.ts` já é o do `cn`.
4. O `Status` só vira `aceita` com o OK do dono do projeto: Avaliar em produção é exceção dele.

Projeto que já tem um ADR próprio para isso confere se ele cobre os pontos do modelo: pacotes com versão e anel, uso isolado, motivo, gatilhos de reavaliação e evidência.

---

# NNNN. Aceitar cva, cn e tw-animate-css do shadcn por exceção e fazer o modo escuro sem next-themes

- **Status:** proposta
- **Data:** AAAA-MM-DD
- **Relacionada a:** <issue, spec ou PR do projeto>; régua de maturidade do harness (`qa:deps-update` → `references/adoption.md`); tabela `stack:nextjs` → `references/packages.md`

## Contexto

A interface do projeto é 100% shadcn/ui. O CLI do shadcn (`shadcn init` e `shadcn add`) gera código em `components/ui` e `lib/utils.ts` que importa pacotes fora de Adotar, e a doc dele indica um pacote para o modo escuro no Next. Pela régua, com os dados do registro npm em <data da consulta> (valores de exemplo de 28/11/2026):

| Pacote | Versão (exemplo) | Anel | Por quê | Onde o shadcn usa |
| --- | --- | --- | --- | --- |
| `class-variance-authority` (cva) | `0.7.1` | Avaliar | 0.x; um mantenedor só; última release em 26/11/2024. Repositório com commits em 2026. | variantes dos componentes gerados em `components/ui` |
| `cn` | `0.5.2` | Avaliar | 0.x; primeira release do pacote atual em 01/09/2026; um mantenedor só | `lib/utils.ts` gerado (`export { cn } from "cn"`) e os imports dos componentes gerados |
| `tw-animate-css` | `1.4.0` | Avaliar | um mantenedor só; última release estável em 24/09/2025 (canary não conta); não abandonado: última resposta do mantenedor a issue em 02/02/2026 | `@import "tw-animate-css"` no `globals.css` |
| `next-themes` | `0.4.6` | Evitar | sem release desde 11/03/2025, último commit em 31/05/2025, issues sem resposta dos mantenedores | provedor de tema da doc de modo escuro do shadcn |
| `clsx` (legado) | `2.1.1` | Evitar | sem release nem commit desde 23/04/2024, issues sem resposta; substituído pelo `cn` no shadcn | `lib/utils.ts` antigo (`twMerge(clsx(...))`) |
| `tailwind-merge` (legado) | `3.7.1` | Avaliar | um mantenedor só | `lib/utils.ts` antigo |

Nenhum deles tinha advisory aberto nem estava deprecated. A herança de anel da régua não os cobre: ela exige pacote oficial em Adotar e release nos últimos 6 meses. Sem este ADR, todo componente do shadcn seria achado de review.

## Opções consideradas

1. **Exceção do dono para cva, cn e tw-animate-css, com uso isolado no código gerado.** Mantém o shadcn como o CLI gera, sem fork. Contra: três pacotes de um mantenedor só no caminho de toda tela.
2. **Fork dos componentes sem cva e sem cn** (variantes por mapa de classes próprio). Sai da régua, mas edita `components/ui` à mão, perde o `shadcn add --overwrite` e reimplementa o que bibliotecas pequenas e estáveis já resolvem.
3. **`next-themes` com exceção do dono.** Descartada: Evitar não admite exceção na régua, e a doc oficial do Next (guia "How to prevent flash before hydration", `nextjs.org/docs/app/guides/preventing-flash-before-hydration`) resolve o modo escuro sem pacote.
4. **Outro pacote de tema** (forks recentes do `next-themes`). Pacotes novos de um mantenedor só: cairiam em Avaliar sem ganho sobre a doc do Next.

## Decisão

Opção **1** para cva, cn e tw-animate-css, e o guia oficial do Next para o modo escuro (opção 3 descartada), aprovadas pelo dono do projeto em <data>.

**Motivo:** são bibliotecas pequenas e estáveis, sem advisory, que o próprio shadcn gera e atualiza. O risco de cada uma fica contido pelo uso isolado: trocar qualquer uma muda `components/ui`, `lib/utils.ts` ou uma linha do `globals.css`, não o código das features.

**Uso isolado** (conferido na evidência):
- `class-variance-authority`: só em `components/ui/**`. Variante do projeto é wrapper em `components/atoms` que compõe o primitivo, nunca `cva` novo fora de `components/ui`.
- `cn`: só em `components/ui/**` (o gerado importa de `cn`) e em `lib/utils.ts` (o reexport). O código do projeto importa `cn` do alias `utils` do `components.json` (`@/lib/utils`), nunca do pacote.
- `tw-animate-css`: só o `@import` do `globals.css`.
- `next-themes`: não instalado. O tema segue o guia do Next (`stack:nextjs` → `references/design-system.md` § 11), com o script e as funções em `lib/theme.ts` e o componente de tema num lugar só:
  - script inline e síncrono no `<head>` do layout raiz, por `dangerouslySetInnerHTML` (não o `next/script`), com `suppressHydrationWarning` e o claro como padrão no `<html>`;
  - a classe `.dark` do shadcn no `<html>`, no lugar do `data-theme` do guia, a mesma do `@custom-variant dark` e do `globals.css`;
  - tema salvo no `localStorage`; com cookie, lido dentro do script, nunca por `cookies()` no layout, que tira o prerender estático;
  - sem preferência salva, o tema do sistema (`prefers-color-scheme`), e a troca ao vivo com a escolha "sistema" (extensão do projeto, o guia não cobre);
  - um `ThemeSync` sem UI, montado uma vez no layout raiz, com o `useLayoutEffect` que reaplica a classe depois da remontagem do Strict Mode em dev (ressalva do guia) e a troca ao vivo; o toggle só chama o `setTheme`;
  - a meta `theme-color` acompanhando o tema escolhido: uma meta só no layout, trocada pelo script e pelo `applyTheme`, sem `viewport.themeColor`; o `THEME_COLOR` copia o `--background` do bloco "MARCA" e muda junto com ele;
  - `dark` nunca no `className` do `<html>`, e esse `className` nunca dinâmico.

**Versão exata** dos 0.x no `package.json` (`"class-variance-authority": "0.7.1"`, `"cn": "0.5.2"`), sem `^` nem `~`, e a minor fora do grupo do bot (`.harness/config.json` → `deps.ignoreMajors` com `updateTypes: ["major", "minor"]` para os dois, depois `harness deps --yes`): em 0.x a minor pode quebrar a API do código gerado. A atualização é à mão, com `shadcn add --diff`.

**Legado** (projeto com o `lib/utils.ts` antigo): `clsx` está em Evitar. Abra a issue de migração e rode `shadcn migrate cn`, que troca `twMerge(clsx(...))` pelo `cn` e remove `clsx` e `tailwind-merge` quando nada mais os usa. Até a migração, os dois ficam só em `lib/utils.ts`. Projeto que já usa `next-themes`: issue de migração para o guia do Next; até lá, ele fica só no provedor de tema.

## Consequências

- **Melhora:** o shadcn fica como o CLI gera, sem fork; o modo escuro sai do pacote abandonado; a exceção fica datada e com números.
- **Piora:** três pacotes de um mantenedor só no caminho de toda tela; o modo escuro passa a ser código do projeto (o script, o `applyTheme`, o `ThemeSync` e o `useTheme`); o script inline exige nonce se o projeto tiver CSP estrita.
- **Passa a exigir:** reavaliar este ADR em cada gatilho abaixo; atualizar cva e cn à mão.

**Gatilhos de reavaliação** (qualquer um reabre o ADR):
- advisory alto ou crítico aberto em qualquer dos pacotes;
- pacote deprecated ou repositório arquivado;
- troca no próprio shadcn: o `shadcn init` ou o registry do estilo deixam de instalar o pacote ou passam a usar outro (como o `cn` substituiu `clsx` + `tailwind-merge` em setembro de 2026);
- pacote que sobe de anel na tabela do `stack:nextjs` (a exceção deixa de ser necessária) ou cai para Evitar (o `tw-animate-css` cai se seguir sem release estável e sem resposta a issues até 02/02/2027);
- a doc de modo escuro do shadcn passa a indicar outra solução, ou o guia do Next muda a técnica.

## Evidência

Dados do registro (só leitura, sem instalar), para repetir na reavaliação:

```bash
pm view class-variance-authority version time.modified maintainers
pm view cn version time.modified maintainers
pm view tw-animate-css version time maintainers --json
pm view next-themes version time.modified maintainers
```

`time.modified` muda com qualquer metadado: a data da última release é a da versão mais recente em `time`. Advisory sem instalar: `https://github.com/advisories?query=<pacote>`; com os pacotes instalados, `pm audit --all`.

Uso isolado e modo escuro (cada comando sai vazio):

```bash
grep -rln "class-variance-authority" --include=*.ts --include=*.tsx . | grep -v node_modules | grep -v "components/ui/"
grep -rlnE "from ['\"]cn['\"]" --include=*.ts --include=*.tsx . | grep -v node_modules | grep -vE "components/ui/|lib/utils\.ts"
grep -n '"next-themes"' package.json
grep -rn "next/script" app src 2>/dev/null   # o que aparecer não pode ser o tema (script externo pode)
grep -nE '"(class-variance-authority|cn)": "[~^]' package.json
```

`harness doctor`: nenhum dos pacotes está em Experimentar, então a convenção `experimental-deps-guarded` não os confere, e o doctor não lê este ADR. O `ignore` de minor dos 0.x se confere no bot: `grep -n "semver-minor" .github/dependabot.yml`.

<Resultado observado na data do ADR.>

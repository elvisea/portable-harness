# Arquitetura de feature Next.js (App Router)

Padrão do harness para fronts Next.js com App Router: MVVM por feature, dados no servidor e rota fina. Vale para todo projeto com o perfil `next`, salvo ADR do projeto (`docs/adr/`, via `/sdd:adr`) que registre outra decisão. Onde o projeto tem feature de referência (`stack.reference.next-feature` em `.harness/config.json`), ela mostra a forma concreta; esta página diz as regras.

## 1. Camadas e direção

```
app/<rota>/page.tsx → <fluxo>/view → <fluxo>/view-model → repository → lib/ (client HTTP, conteúdo, e-mail)
                          ↓
                     components/
```

- **Direção das dependências:** `app/` → `features/` → `components/` → `lib/`, nunca ao contrário.
- **Rota fina:** `page.tsx` declara a metadata, faz `await` do view-model e renderiza `<XView model={model} />`. Sem busca de dados, regra ou formatação.
- **View:** só renderiza o `model` recebido por prop. Não busca dado, não conhece o client HTTP nem o repository.
- **View-model:** monta tudo o que a tela mostra (textos, números formatados, links, estado de erro ou vazio). Único chamador do repository; pode montar o client (`createApiClient(env)`) e injetá-lo, mas quem faz a chamada é o repository.
- **Repository:** único lugar que fala com a fonte de dados: API, conteúdo em arquivo, storage, e-mail. Sem JSX, sem estado de tela.
- **`lib/`:** utilitários transversais (client da API, formatação, log). Nunca importa `app/`, `features/` nem `components/`.

## 2. Layout

```
app/<rota>/page.tsx                 # fina: metadata + await view-model + <View model />
features/<feature>/
  routes.ts                         # opcional: caminhos e links da feature
  repository/                       # acesso a dados; `import "server-only"` quando usa segredo, cookie ou rede
  domain/                           # opcional: tipos e funções puras que outras features reaproveitam
  components/{atoms,molecules,organisms}/   # componentes só desta feature, por nível (§5)
  <fluxo>/
    validations.ts                  # schema zod de formulário ou filtro
    view-model/
      get-<fluxo>-view-model.ts     # função pura/async do servidor → model completo
      use-<fluxo>-view-model.ts     # hook de cliente para estado interativo
    view/<fluxo>-view.tsx           # renderiza o model
components/
  ui/                               # primitivos do shadcn, tratados como átomos: como o CLI gerou, não se edita à mão
  atoms/ molecules/ organisms/      # compartilhados entre features, por nível (§5)
  templates/                        # estrutura de página sem dados: PageTemplate, ReadingTemplate, AppShell
lib/api/                            # client HTTP do servidor
```

`<fluxo>` é a tela ou caso de uso dentro da feature (`list`, `detail`, `form`, `compare`). Feature com um fluxo só pode omitir o nível.

## 3. Repository

- Uma função ou um objeto por fonte, com a dependência **injetável** (client, `fetch`, env, fonte de conteúdo), para o teste não depender de rede:
  ```ts
  export function fetchOrders(client: ApiClient, query: OrdersQuery): Promise<OrderPage> {
    return client.get(`/orders?${toSearch(query)}`, orderPageSchema, { next: { revalidate: ORDERS_REVALIDATE_SECONDS } });
  }
  ```
- Valida a resposta externa com zod na borda; devolve o tipo validado.
- Repository que devolve resultado em vez de lançar usa um helper do `lib/api` (try/catch → `{ ok, value | errorCode }`); cada repository não define o seu. O view-model converte esse resultado em `status` (§4).
- Decide cache e revalidação da chamada (`revalidate`, `no-store`, `force-static` na rota quando é tudo estático).
- `import "server-only"` em todo repository e client que usa segredo, cookie de sessão ou rede no servidor.
- **Server Action** de mutação mora aqui, fina: lê a entrada, valida (zod), confere autorização e delega a uma função pura que recebe as dependências por parâmetro. Depois de mutar, `revalidatePath`/`revalidateTag` do que mudou.

## 4. View-model

- **Tela server-side:** `get-<fluxo>-view-model.ts`, função pura (ou async quando chama o repository) que recebe `params`/`searchParams` já resolvidos e as dependências com default:
  ```ts
  export async function getOrdersViewModel(searchParams: SearchParams, deps = defaultDeps): Promise<OrdersViewModel> {
    const query = ordersQuerySchema.safeParse(searchParams);
    if (!query.success) return { result: { status: "invalid" }, ...labels };
    try {
      const page = await fetchOrders(deps.client, query.data);
      return page.items.length ? { result: { status: "ok", rows: page.items.map(toOrderRow) }, ...labels } : { result: { status: "empty" }, ...labels };
    } catch (error) {
      deps.log.error(error);
      return { result: { status: "error" }, ...labels };
    }
  }
  ```
  - Separe a transformação pura (`toOrdersViewModel(dados)`) da orquestração async: a pura ganha teste com números conhecidos.
  - Erro esperado vira estado de tela (`status: "ok" | "empty" | "error" | "invalid"`), não exceção. Recurso inexistente: devolve `null` e a página chama `notFound()`.
- **Estado interativo:** `use-<fluxo>-view-model.ts`, hook `"use client"` chamado pela view, que passa props aos componentes. Organismo pode chamar o hook da interação que é dele (§5). Mutação pelo hook: `useActionState(action)` com a Server Action do repository, e a ação injetável para teste.
- Textos de interface entram pelo view-model (ou pelo módulo de conteúdo do projeto), não fixos na view.

## 5. View e componentes

- A view recebe `model` (e, se preciso, callbacks do hook) e compõe componentes. Sem `fetch`, sem client HTTP, sem import de valor de `repository/` (import de **tipo** é permitido).
- `"use client"` o mais perto da folha: hook e componente interativo. View e `page.tsx` ficam no servidor sempre que possível.
- Componente da feature em `features/<f>/components/`; compartilhado entre features em `components/`. Componente não importa view. Só organismo importa view-model, e só o hook `use-*` da interação que é dele, nunca `get-*`.
- **Responsabilidade única (limiares de alerta, não gate):** view com mais de cerca de 250 linhas, ou componente com mais de um estado interativo independente, está fazendo demais. Ao passar, extraia um organismo da feature. O review cobra o motivo de quem fica acima. Por função, o limite é do lint (§10).
- **Regra de três:** na terceira repetição, extraia. O lugar segue o que se repete: regra em `features/<f>/domain`, helper do client HTTP em `lib/`, padrão visual em `components/`. Constante com significado é exceção e sobe no segundo uso ([constants.md](../../../references/constants.md) §2).

### Design atômico e layout

| Nível | O que é | Onde fica |
| --- | --- | --- |
| Átomo | elemento indivisível (botão, input, ícone, marca) | `components/ui` (primitivos do shadcn, mesmo os compostos como `Dialog`, tratados como átomos); átomo próprio em `components/atoms` ou `features/<f>/components/atoms` |
| Molécula | poucos átomos com uma função (campo com label e erro, cabeçalho de página, item de lista) | `components/molecules` ou `features/<f>/components/molecules` |
| Organismo | bloco de tela com sentido próprio (tabela de pedidos, formulário, header do site) | `components/organisms` ou `features/<f>/components/organisms` |
| Template | estrutura da página **sem dados**: largura, cabeçalho, colunas, sumário e o `<main>` da página | `components/templates` (só compartilhado) |
| Página | a view com o `model`, montando template e organismos, mais o `page.tsx` | `features/<f>/<fluxo>/view` + `app/<rota>/page.tsx` |

- **Dependência só para baixo:** átomo → nada acima; molécula → átomos; organismo → moléculas e átomos; template → moléculas e átomos. **Template não importa organismo:** recebe por `children` ou slots (`actions`, `aside`), e a view compõe os dois. `components/` nunca importa `features/`.
- **Pasta por nível**, não por área: a fronteira vira glob de lint (§10). Área entra como subpasta quando o nível cresce (`components/molecules/form/`).
- **Peça de uma tela só** (passo de wizard, card, seção, formulário da tela) mora em `features/<f>/components/<nível>/`, mesmo que uma tela só use: o nível vem do que ela é (§5), não de quem a usa. Em `<fluxo>/view/` fica só a `<fluxo>-view.tsx`.
- **Componente usado por mais de uma feature** sobe para `components/`. Padrão visual repetido em três lugares (regra de três) vira componente, na feature ou em `components/` se for entre features; nunca classe copiada.
- Átomo e molécula recebem tudo por props: sem view-model, sem conteúdo, sem dado.

**Templates.** Toda view monta a página por um template; a view não escreve `<main>`, container nem `h1` de página.

- `PageTemplate`: cabeçalho (título, descrição, ações), `width` nomeado e o espaçamento da página. Cobre lista, detalhe, formulário e estado vazio ou de erro. **Abertura de landing** é a variante `hero`, que força `width="site"`: `PageHeader` em tamanho `hero` (h1 maior, subtítulo, CTAs) e o espaçamento maior entre seções. É variante do template, não um `LandingTemplate`, que duplicaria o container.
- `ReadingTemplate`: texto longo (artigo, documento legal, ajuda) com coluna limitada e sumário opcional ao lado.
- `AppShell` (ou o shell de cada grupo de rotas, como `SiteShell`): a moldura com os lugares de header, navegação e footer e o espaço que a navegação fixa ocupa, num lugar só. Como todo template, recebe esses organismos por slots: o `app/<grupo>/layout.tsx` compõe `<AppShell header={<SiteHeader />} footer={<SiteFooter />}>`. Feature não monta casco. O shell é um template em `components/templates`, e o `layout.tsx` só o compõe: o `app/` não aplica largura nem `<main>`. O shell renderiza `<header>` e `<footer>` e aplica neles o container (`mx-auto` + `max-w-site`); o organismo (`SiteHeader`, `SiteFooter`) recebe só o conteúdo e nunca aplica largura.
- **Um `<main>` por página, num template só.** Shell que persiste entre rotas e tem o link "Pular para o conteúdo" tem o `<main id="conteudo">`, e o `PageTemplate` usa `<div>` ou `<section>`. Sem shell, o `<main>` fica no `PageTemplate`. Os dois com `<main>` dão `<main>` duplo na página.
- **Navegação do shell** que junta rotas de várias features: a configuração fica em `app/<grupo>/navigation.ts`, que importa `features/<f>/routes.ts`. O `layout.tsx` filtra os itens por permissão, numa função pura com teste, e passa `items` por props à `Sidebar` em `components/organisms`, com o tipo `NavItem` ao lado dela; a `Sidebar` entra no shell por slot, como o header e o footer. A função de filtro e o teste dela ficam junto do `navigation.ts`. Nem `components/` nem `lib/` importam `features/`: quem junta é o `app/`.
- Variação nova (dashboard, wizard) vira template novo ou variante, não container solto na view. Cada template ganha teste de render.

**Larguras como tokens.** A escala de largura mora no tema, e só template e shell aplicam largura de container (`mx-auto` + `max-w-*`). View, organismo (inclusive header e footer do site) e `app/` não aplicam; o limite de um elemento interno em unidade relativa a ele (`max-w-[60ch]` num parágrafo, `max-w-[85%]` numa bolha ou imagem) continua permitido.

```css
/* Tailwind v4: o namespace --container-* gera as utilidades max-w-* (max-w-site, max-w-reading…) */
@theme {
  --container-site: 72rem;     /* casco, home, página larga */
  --container-content: 56rem;  /* lista */
  --container-reading: 48rem;  /* detalhe e leitura */
  --container-form: 42rem;     /* formulário */
  --container-narrow: 28rem;   /* estado vazio, erro, login */
  --container-mobile: 30rem;   /* front mobile-first: coluna de celular (link na bio, tela de chamada) */
}
```

```tsx
const widths = { site: "max-w-site", content: "max-w-content", reading: "max-w-reading", form: "max-w-form", narrow: "max-w-narrow", mobile: "max-w-mobile" } as const;
// O <main> está no shell (com o skip link); sem shell, troque o <div> por <main>.
export function PageTemplate({ title, description, actions, width = "content", hero = false, children }: PageTemplateProps) {
  return (
    <div className={cn("mx-auto w-full px-4 sm:px-6", hero ? "space-y-16 py-12" : "py-6", widths[hero ? "site" : width])}>
      <PageHeader title={title} description={description} actions={actions} size={hero ? "hero" : "page"} />
      {children}
    </div>
  );
}
```

A regra é o padrão; a escala é do projeto. Os nomes e os valores acima são sugestão: o projeto ajusta os valores (ex.: `site` 64rem e `reading` 36rem) e acrescenta níveis, como o `mobile` de um front mobile-first ou um `auth` estreito (~24rem). Tailwind v3: `theme.extend.maxWidth`. Valor arbitrário de largura fixa (`max-w-[1150px]`, `max-w-[40rem]`) vira token; em `%` ou `ch`, é limite de elemento e fica.

### UI: 100% shadcn/ui

Vale para projeto com `components.json` (shadcn/ui), salvo ADR.

- **Base única.** Toda view e todo componente novo ou alterado compõe os componentes de `components/ui`. Não traga outra biblioteca de UI nem reimplemente um átomo que o shadcn já tem.
- **Faltou um componente:** adicione pelo CLI (`shadcn add <componente>`, pelo runner de "CLI do shadcn" abaixo) com a configuração do `components.json`. Confira o catálogo na doc do shadcn (Context7) antes de concluir que não existe.
- **Nada de elemento nativo cru** quando há equivalente:

  | Em vez de                                     | Use                                                      |
  | --------------------------------------------- | -------------------------------------------------------- |
  | `<button>`                                     | `Button`                                                 |
  | `<a>`/`Link` com cara de botão                 | `Link` com `className={buttonVariants({ variant })}` ¹   |
  | `<input>`, `<textarea>`                        | `Input`, `Textarea`                                      |
  | `<label>` e mensagem de erro soltas            | `Label`, ou `Field` / `Form` conforme a versão instalada |
  | `<select>`                                     | `Select` (lista longa ou com busca: `Combobox`/`Command`)|
  | `<input type="date">`                          | `Calendar` dentro de `Popover` (date picker)             |
  | `<input type="time">`                          | `Select` com os horários permitidos                      |
  | `<input type="checkbox">`, `type="radio"`      | `Checkbox`, `Switch`, `RadioGroup`                       |
  | código de verificação em vários `<input>`      | `InputOTP`                                               |
  | `<table>`                                      | `Table`                                                  |
  | modal, gaveta, toast, tooltip próprios         | `Dialog`/`AlertDialog`, `Sheet`/`Drawer`, `Sonner`, `Tooltip` |

  ¹ Link continua link (navegação, `href`, abrir em nova aba). O `Button` com `asChild` (Radix) ou `render` (Base UI, estilo base-nova) pode deixar o `Link` com papel de botão; o `buttonVariants()` só empresta o estilo. Importe o `buttonVariants` do `components/ui/button.tsx` do projeto e confira a assinatura lá.

  Sem equivalente (ex.: `<input type="file">`), o nativo entra estilizado com os tokens do tema, e a exceção fica listada no `AGENTS.md` do app do front.
- **`components/ui` fica como o CLI gerou.** Variação de aparência vem de tokens do tema (CSS variables no `tailwindCssFile` do `components.json`) ou de um wrapper em `components/atoms` que compõe o átomo e fixa a variante. Editar o `cva` de um componente em `components/ui`, como a doc do shadcn sugere para design system próprio, só com ADR do projeto, e a atualização desse componente passa a ser por `add --diff` (abaixo), nunca `--overwrite`.
- **Padrão visual mensurável** (alvo de toque, fonte de campo, contraste, foco, movimento reduzido, os tokens e o modelo de tema): [design-system.md](design-system.md). Altura e fonte dos primitivos se corrigem lá, pelo tema, e não com `className` em cada uso.
- **Cor só por token do tema** (`bg-primary`, `text-muted-foreground`, `border-destructive`), nunca a paleta do Tailwind (`bg-blue-500`, `text-emerald-600`) nem `dark:` manual: o token já troca no modo escuro. Status sem token (sucesso, aviso) ganha um no tema (`--success`, `--warning` e a entrada no `@theme inline`) e entra por variante de `Badge` ou de um wrapper. O gate `architecture` acusa a paleta como `cor-crua`.
- **Lint contra código gerado.** Quando o código do shadcn viola uma regra do projeto, não reescreva o arquivo (o próximo `shadcn add --overwrite` desfaz) nem desligue a regra no projeto todo. Liste o que dispara (`pm exec biome lint components/ui` ou `pm exec eslint components/ui`) e desligue **só essas regras, só em `components/ui/**`**, com o motivo no ADR ou no `AGENTS.md` do app do front. A formatação continua ligada.

  Biome (num monorepo, prefixe o caminho do app, ex.: `apps/web/components/ui/**`; o override vem depois dos que casam os mesmos arquivos, veja `monorepo:biome`):
  ```json
  { "includes": ["components/ui/**"], "linter": { "rules": { "<grupo>": { "<regra que dispara>": "off" } } } }
  ```
  ESLint (flat config, bloco no fim):
  ```js
  { files: ["components/ui/**"], rules: { "<regra que dispara>": "off" } }
  ```

#### Composição e estilo

Regras da skill oficial do shadcn (`shadcn-ui/ui`, pasta `skills/shadcn`, licença MIT) que valem para todo projeto com `components.json`. Na dúvida sobre a API de um componente, a doc da versão instalada manda: `shadcn docs <componente>` dá as URLs, e o Context7 serve de alternativa.

- **Formulário:** `FieldGroup` > `Field` > `FieldLabel` + controle + `FieldDescription`/`FieldError`, e não `div` com `space-y-*` ou `grid gap-*`. Validação com `data-invalid` no `Field` e `aria-invalid` no controle (desabilitado: `data-disabled` e `disabled`). Checkboxes ou radios relacionados em `FieldSet` + `FieldLegend`. Botão ou ícone dentro do campo usa `InputGroup` + `InputGroupAddon`, com `InputGroupInput`/`InputGroupTextarea` (nunca `Input` cru dentro dele). De 2 a 7 opções, `ToggleGroup`, não `Button` em laço com estado ativo à mão. Versão instalada sem `Field`: vale o `Form` do react-hook-form (`FormField` > `FormItem` > `FormLabel` + `FormControl` + `FormMessage`), e o `space-y-*` do exemplo da doc dele não é achado.
- **Composição:** item dentro do seu grupo (`SelectItem` em `SelectGroup`, `DropdownMenuItem` em `DropdownMenuGroup`, `CommandItem` em `CommandGroup`), `TabsTrigger` dentro de `TabsList`, `Avatar` com `AvatarFallback`. `Dialog`, `Sheet` e `Drawer` sempre com título (`DialogTitle`, com `sr-only` se não aparecer). `Card` com `CardHeader`/`CardTitle`/`CardDescription`/`CardContent`/`CardFooter`, não tudo no `CardContent`. `Button` não tem `isLoading`: carregando é `Spinner` + `disabled`. Trigger próprio com `asChild` (Radix) ou `render` (Base UI), conforme o `base` do `components.json`.
- **Componente, não markup:** aviso é `Alert`, estado vazio é `Empty`, carregamento é `Skeleton` (sem `animate-pulse` à mão), rótulo de status é `Badge`, divisória é `Separator` (não `<hr>` nem `border-t`), e o toast segue o `base` do projeto.
- **Estilo:** `className` posiciona (margem, largura, grid) e não troca cor ou tipografia do componente; prefira a variante pronta (`variant="outline"`, `size="sm"`). `flex`/`grid` com `gap-*` no lugar de `space-x-*`/`space-y-*`, `size-*` quando largura e altura são iguais, `truncate` no lugar das três classes, `cn()` para classe condicional e nada de `z-index` em overlay.
- **Ícones:** biblioteca do `iconLibrary` do `components.json`, nunca `lucide-react` por suposição. Dentro de `Button`, `data-icon="inline-start"` ou `"inline-end"` e sem classe de tamanho; o componente dimensiona. Ícone passado como componente (`icon={CheckIcon}`), não por nome em string.

#### CLI do shadcn

Com o `shadcn` nas `devDependencies` (versão fixa, a mesma para todo agente): `pm exec shadcn …`. Sem ele, o dlx do gerenciador **com a versão fixada**, nunca `@latest` (`pnpm dlx shadcn@<versão>`, `npx shadcn@<versão>`, `bunx shadcn@<versão>`); o `pm` não tem `dlx`. Os comandos e flags abaixo são os do CLI atual: confira no `shadcn --help` da versão em uso.

- **Contexto antes de gerar:** `shadcn info --json` dá aliases, `base` (radix ou base), `iconLibrary`, `tailwindCssFile`, `resolvedPaths` e os componentes já instalados. Não importe componente que não foi adicionado nem adicione de novo um que já existe.
- **Componente novo:** `shadcn search` e `shadcn docs <componente>` antes de concluir que não existe ou de usar a API de memória. Registry de terceiros (`@magicui`, `owner/repo`) só quando o pedido disser qual; não escolha por conta própria.
- **Depois do `add`:** leia o que entrou. Corrija import com caminho fixo (`@/components/ui/...` que não bate com o alias), ícone de outra biblioteca e composição fora das regras acima.
- **Atualizar componente:** `add <c> --dry-run` e `add <c> --diff <arquivo>` primeiro. `--overwrite` só com aprovação explícita e só quando o arquivo não tem mudança local aprovada em ADR.

**Skill oficial no projeto.** Se o projeto instalou a skill do shadcn (`skills add`), ela cobre o CLI, presets, registries e tema em detalhe. Onde ela e este documento divergem, vale este documento: `components/ui` sem edição à mão (salvo ADR), wrapper em `components/atoms`, comandos pelo runner acima e sem `@latest`.

## 6. Entre features

Uma feature importa de outra só `repository/`, `domain/`, `routes.ts` e `components/`. Nunca `view/` nem `view-model/` de outra feature.

## 7. Autenticação (quando há)

- Sessão lida no servidor por um módulo único (`lib/session.ts`, com `cache()`), e guards (`requireUser`, `requireRole`) em `lib/guards.ts`.
- Middleware/proxy só filtra presença de sessão. **Toda página e Server Action protegida confere sessão e papel por conta própria**, no view-model ou na ação.

## 8. Rotas: erro, carregamento e não encontrado

- `notFound()` para recurso inexistente; `app/not-found.tsx` com a cara do app.
- `error.tsx` por grupo de rotas que busca dados em runtime (página estática não precisa).
- `loading.tsx` ou `<Suspense>` onde a busca é lenta; `useSearchParams` em página estática dentro de `<Suspense>`.

## 9. Testes

| Camada                | Teste                                                                    |
| --------------------- | ------------------------------------------------------------------------ |
| `validations.ts`, `domain/`, view-model puro | unitário com valores conhecidos                   |
| view-model async      | unitário com dependências injetadas (client/`fetch` falso), sem mock de módulo |
| repository            | unitário com client ou `fetch` falso; fixtures de resposta real           |
| hook `use-*`          | `renderHook` com a ação injetada                                         |
| view e componentes    | render com Testing Library, por papel e texto acessível, com o `model` montado |
| fluxo no navegador    | `qa:smoke` (plugin `qa`)                                                 |

Prefira injeção de dependência a `vi.mock`/`mock.module` de módulos do projeto. Mock global só para módulos do framework (`next/navigation`, `next/headers`, `server-only`).

## 10. Cobrança

- **Lint:** copie [`templates/eslint/next-layers.mjs`](../../../templates/eslint/next-layers.mjs) para o projeto e espalhe as regras no `eslint.config.mjs`. Ele cobre as camadas (§1, §6) e os níveis do design atômico (§5). Como o lint já é gate, a fronteira passa a ser determinística. Com Biome, veja `monorepo:biome` → `references/layers.md`.
- **Limites por função:** o `nextLimits()` do mesmo template liga `complexity`, `max-depth` e `max-lines-per-function` (15, 4 e 60). Em monorepo com Biome, o `biome.json` (`monorepo:biome`) tem limites aproximados: usa complexidade cognitiva, não ciclomática, e conta comentários nas linhas. Em projeto existente, entre com `warn` e suba para `error` quando zerar.
- **Cor:** o gate `architecture` (abaixo) tem a regra `cor-crua`, para a paleta do Tailwind fora de `components/ui`. É sinal: fica em aviso mesmo com `mode: "error"`, salvo `rules`.
- **Review:** o `/flow:review` tem os checklists "Next.js, camadas" e "Next.js, UI e design system". Largura e template não têm lint: ficam com o gate abaixo, ou com o review e os greps quando ele está desligado.
- **Gate:** com `architecture.next.mode` em `warn` ou `error` no `.harness/config.json`, o gate `architecture` do `gates` cobre os greps 1, 3 e 4 abaixo (o de `fetch` em `page.tsx` continua manual) e mais import de `view/` e `view-model/` entre features, `components/` sem pastas de nível, componente importando view-model fora do que a §5 permite e arquivo em `view/` que não é a view do fluxo. Regras e chaves em `/flow:gates`. Variante "pastas por área": `componentes-sem-niveis` em `off`.
- Conferência rápida:
  ```bash
  grep -rnE "from ['\"]@/features/[^/]+/repository/" features/*/*/view features/*/components components | grep -v "import type"   # vazio
  grep -rln "fetch(\|apiRequest\|apiGet" app --include=page.tsx                                                                     # vazio
  grep -rnE "<(button|select|textarea|table)[ >]|type=\"(date|time|datetime-local|checkbox|radio)\"" app features components --include='*.tsx' | grep -v components/ui/   # vazio, salvo exceção do AGENTS.md
  grep -rnE "max-w-(screen|xs|sm|md|lg|[0-9]?xl|\[)|<main[ >]" app features components --include='*.tsx' | grep -vE "components/(templates|ui)/" | grep -vE "max-w-\[[0-9.]+(%|ch)\]"   # vazio: container e <main> só em template; max-w-[85%] e max-w-[60ch] são limite de elemento (aproximado: o último filtro descarta a linha inteira; o gate architecture avalia cada ocorrência)
  ```
  Os caminhos são da raiz do front: ajuste para `src/…` ou `apps/web/…` conforme o projeto (pasta inexistente faz o grep passar vazio sem aviso).

## 11. Variantes por ADR

- **Mutação pelo cliente via proxy same-origin** (API com cookie de sessão, `/api/*` reescrito pelo proxy): o hook chama o client do browser e faz `router.refresh()`. Registre em ADR; o client do browser fica em `lib/` e só o hook o chama.
- **Dados no cliente** (SDK + TanStack Query, app atrás de login sem SSR útil): o view-model é hook (`useQuery` por wrapper do projeto) e o "repository" é o SDK por recurso. Registre em ADR; as fronteiras view → view-model → dados continuam.

- **Pastas por área** (`components/<área>`, nível só conceitual): registre em ADR. O `next-layers.mjs` continua valendo para camadas e para `components/` → `features/`; os blocos por nível não casam nada e podem sair. A regra de templates e larguras continua igual.

Migração de um front que busca dados no `page.tsx`: registre em ADR, migre uma feature de referência primeiro e depois uma feature por PR. Durante a migração, feature ainda não migrada não é achado de review.

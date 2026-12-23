---
description: Roda os gates determinísticos do projeto (format, lint, architecture, duplicação, typecheck, test, build e extras) — a definição de "pronto".
argument-hint: "[--fast | --only lint,test | --skip build | --list]"
---

# Gates

Os gates são a **única** definição de trabalho pronto. Rode antes de declarar uma tarefa concluída, antes do PR e depois de cada fase de implementação.

```bash
gates --list      # plano: quais scripts serão usados e o que está faltando
gates             # todos; para no primeiro que falhar
gates --fast      # só os rápidos (padrão: typecheck), o mesmo que o hook Stop roda
```

## Como os gates são escolhidos

Ordem: `security` → `format` → `lint` → `architecture` → `duplication` → `typecheck` → `test` → `build`, mais os `gates.extra` do `.harness/config.json` (ex.: `depcruise src`, `madge --circular src`, `knip`).

| Gate      | Scripts aceitos (em ordem)                                   | Sem script                 |
| --------- | ------------------------------------------------------------ | -------------------------- |
| security  | `security:check`, `audit:check`                              | pulado                     |
| format    | `format:check`, `prettier:check`, `fmt:check`, `check:format` | pulado                     |
| lint      | `lint:check`, `lint`                                          | pulado                     |
| typecheck | `typecheck`, `type-check`, `types`, `tsc`, `check:types`      | `tsc --noEmit` se houver `tsconfig.json` (em Next: `next typegen` antes) |
| test      | `test:unit`, `test:run`, `test:ci`, `test`                    | pulado                     |
| build     | `build`                                                       | pulado                     |
| architecture | embutido (`layers`), só com `architecture.dataLayer`, `.nest` ou `.next` em `error` ou `warn` | não aparece                |
| duplication | `dup:check`                                                 | não aparece                |

- Um script que **altera arquivos** (`--fix`, `--write`) não serve como gate. Por exemplo, o `lint` padrão do NestJS é `eslint ... --fix`. Crie um `lint:check` sem a flag.
- Com Biome, `lint:check` é `biome check --error-on-warnings .`: o `biome lint` não confere a ordem dos imports, que o `biome ci` da CI confere, e sem o flag aviso de lint não reprova. O `gates` avisa quando encontra `biome lint` no `lint:check`, ou o Biome sem `--error-on-warnings`. O aviso lê só o texto do script: Biome chamado por `turbo run` ou por um script de shell não é visto.
- Para trocar a lista inteira, use `gates.steps` no `.harness/config.json`.
- **Repo de infraestrutura** (sem `package.json`: Ansible, Compose, scripts de shell): a ordem vira `secrets` → `shell` → `compose` → `ansible` → `actions`, cada um só quando há o que checar. Rodam pelo `infra-check` do harness, só nos arquivos versionados; ferramenta ausente aparece em "sem:" e não reprova. O `--fast` (e o hook Stop) roda `shell`, `compose` e `ansible`. Em repo com `package.json`, entram só se listados em `gates.steps` (ex.: `"steps": ["compose", "lint", "test"]`).

  | Gate | Ferramenta | O que checa |
  | --- | --- | --- |
  | `secrets` | `gitleaks detect --no-git --redact` | segredo na árvore de trabalho (o histórico é do `qa:release-check`) |
  | `shell` | `shellcheck -x --severity=warning` | `*.sh` e arquivos sem extensão com shebang de shell |
  | `compose` | `docker compose config --quiet` | cada `docker-compose*.yml`/`compose*.yaml`; sem `.env`, usa o `.env.example` ao lado |
  | `ansible` | `ansible-lint` (se instalado), `ansible-playbook --syntax-check`, `ansible-inventory --list` | playbooks em `playbooks/` e inventários em `inventory/*/hosts.*`; `vault_password_file` ausente vira senha fictícia; instale as coleções antes (`ansible-galaxy collection install -r requirements.yml`) |
  | `actions` | `actionlint` | `.github/workflows/*.yml` |
- **`architecture`** checa as camadas de dados (`stack:nestjs` → `references/architecture.md`): client do banco (`PrismaService`, token do Drizzle) injetado fora de `repositories/` ou `*.repository.ts` falha em `mode: "error"`; imports de select/builder na direção errada são aviso. A infra autorizada vai em `allow`. Use `warn` durante uma migração declarada em ADR. Não entra no CI gerado pelo `harness ci` (roda o script do harness local):

  ```json
  { "architecture": { "dataLayer": { "mode": "error", "client": ["PrismaService"], "allow": ["src/prisma/**", "src/modules/health/**"] } } }
  ```
- **`architecture.nest` e `architecture.next`** checam a estrutura (`stack:nestjs` e `stack:nextjs` → `references/architecture.md` §10). `mode` dá o nível padrão e `rules` vence por regra, com `off`, `warn` ou `error`. Só `error` falha o gate. `rules` sem `mode` liga só as regras citadas. `allow` tira arquivos por glob; `roots` diz onde varrer (padrão `src` no Nest, `.` no Next; em monorepo, `apps/api/src` e `apps/web`).
  - Nest: `controller-um-handler`, `controller-sem-docs`, `service-metodo-publico`, `service-importa-camada-dados`, `repository-sem-builder`. Service de apoio entra em `supportServices`.
  - Next: `view-importa-repository`, `feature-importa-interno`, `elemento-nativo`, `layout-fora-do-template`, `cor-crua`, `componentes-sem-niveis`, `componente-importa-view-model`, `arquivo-solto-em-view`, `contraste-tema`, `valor-arbitrario`, `input-fonte-pequena`. Variante "pastas por área": `componentes-sem-niveis` em `off`.
  - `arquivo-solto-em-view`: em `features/<f>/<fluxo>/view/` (ou `features/<f>/view/` com um fluxo só) fica só a view (`*-view.tsx` direto na pasta, com o prefixo que o projeto usar); qualquer outro `.ts` ou `.tsx` ali, ou em subpasta, é achado, salvo teste, story, `__tests__/` e `test-utils`.
  - `cor-crua`: cor da paleta do Tailwind (`bg-blue-500`, `dark:text-emerald-400`) em `.tsx` fora de `components/ui` (só a paleta numerada, em qualquer string do arquivo, salvo teste e story; `bg-white`, `text-black` e `dark:` manual ficam com o review); vira token do tema (`stack:nextjs` → `references/architecture.md` §5).
  - `contraste-tema`: mede os pares do tema nos temas claro (`:root`, `.light`) e escuro (`.dark`, `html.dark`, `:root.dark`) pela WCAG 2.2, com 4,5:1 para texto e 3:1 para `--input` e `--ring`, inclusive o `ring-ring/50` quando o projeto usa. A cor com alpha é composta sobre a superfície. O CSS vem de cada `app/globals.css` ou `src/app/globals.css` nas `roots`, ou de `ui.contrast.css`. O verificador é o do pacote de `ui.designSystem.theme`, se estiver instalado; sem ele, vale o embutido, e pacote que não carrega vira aviso. Sem tema escuro no CSS num projeto com `dark:`, com o script de tema (`themeScript` ou `classList.toggle("dark"`) ou com `next-themes`, sai um aviso. Pares extras vão em `ui.contrast.pairs`. Exceção real vai em `ui.contrast.skip`, sempre com `reason`. Para medir um arquivo à mão: `theme-contrast app/globals.css`. Detalhes e pares padrão: `docs/theme-contrast.md` do harness.
  - `valor-arbitrario`: tamanho, espaço (`p-`, `m-`, `gap-`), posição (`inset-`, `top-`), fonte ou raio com `px`, `rem`, `em` ou `pt`, ou cor literal, entre `[]` em `.tsx` fora de `components/ui` (`h-[44px]`, `text-[13px]`, `rounded-[10px]`, `bg-[#fff]`). Vira token do tema (`stack:nextjs` → `references/design-system.md`). Não acusa `var()`, `env()`, `--spacing()`, `calc()` com token ou com unidade relativa, unidade relativa (`%`, `ch`, `dvh`), grid, variante (`data-[…]:`) nem texto de atributo (`placeholder`, `alt`, `title`, `aria-*`).
  - `input-fonte-pequena`: `text-sm` ou `text-xs`, com qualquer variante, no `className` de `<Input`, `<Textarea` ou `<SelectTrigger` fora de `components/ui`. No primitivo gerado (`components/ui/input.tsx`, `textarea.tsx`, `SelectTrigger`), o achado só sai quando o mesmo app não tem override: nem bloco de base com 16 px para o elemento `input`, `textarea` ou `select` no CSS do tema, nem molécula com `text-base` no próprio `<Input>`.
  - `service-metodo-publico`, `componentes-sem-niveis`, `componente-importa-view-model`, `arquivo-solto-em-view`, `cor-crua`, `valor-arbitrario` e `input-fonte-pequena` são sinal: com `mode: "error"`, ficam em `warn`, salvo se `rules` disser outra coisa. O `contraste-tema` não é sinal: em `mode: "error"`, par reprovado falha o gate.
  - `componente-importa-view-model` acusa átomo, molécula ou template que importa view-model e qualquer componente que importa algo além do hook `use-*`, inclusive barrel. Componente fora das pastas de nível só é cobrado por este segundo caso.
  - São regex, não análise de tipos: `import()` dinâmico, `require`, barrel, decorator na mesma linha do método e arquivos `.js` não são vistos. Projeto existente: entre com `warn`.
  - Em `warn`, o gate segue verde e mostra a contagem de achados na linha dele (`✓ architecture (77 aviso(s))`) e no `--json` (`notices`, com o fim da saída em `tail`). A lista completa sai rodando o `layers.mjs` direto, pelo caminho que a linha do gate mostra.

  ```json
  { "architecture": { "nest": { "mode": "warn", "roots": ["apps/api/src"], "supportServices": ["apps/api/src/**/token.service.ts"] }, "next": { "mode": "warn", "roots": ["apps/web"], "rules": { "elemento-nativo": "error" } } } }
  ```
- **`duplication`** roda o script `dup:check` do projeto; o `jscpd` é devDependency dele. `gates.duplication.mode` no `.harness/config.json` vale `warn` (padrão), `error` ou `off`. Em `warn`, exit 1 mostra `⚠` e a saída sem reprovar, e o gate não entra no CI gerado. Outro exit, como binário ausente ou flag errada, reprova: em aviso, o gate passaria sem medir nada. Em `error`, reprova e entra no CI depois de `harness ci`. Em `gates.steps`, use `"duplication"`: `"script:dup:check"` ignora o modo. Configuração: `monorepo:biome` → `references/config.md`.
- O comando é sempre o do gerenciador do projeto (`pm which`).

## Quando falhar

1. Leia a saída. O `gates` mostra as últimas 60 linhas e, antes delas, as últimas linhas de falha (`FAIL`, `✖`, `not ok`, `AssertionError`…) do trecho cortado, com o número da linha. Saída cortada: a completa fica no arquivo de `saída completa: <caminho>`, no git-dir do checkout (no `--json`, campos `log` e `failures`); leia o trecho em volta da linha indicada.
2. Corrija a causa no código.
3. Rode `gates --only <gate>` até passar, depois `gates` completo.

## Proibido

- Criar outro script ou comando "equivalente" para contornar um gate.
- Desligar regra de lint, adicionar `@ts-ignore`/`any`, ou pular ou enfraquecer teste para ficar verde, sem o OK explícito do usuário.

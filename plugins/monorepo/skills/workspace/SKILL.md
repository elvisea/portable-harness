---
name: workspace
description: Estrutura e operação de monorepo JS/TS com pnpm workspaces e Turborepo — onde fica cada coisa (apps/ × packages/), criar app ou pacote interno, ligar pacotes com workspace:*, alinhar versões com catálogo (catalog:), tarefas, cache e variáveis de ambiente do Turborepo, rodar só o afetado (--filter, --affected), fronteiras entre workspaces e o checador workspace-check. Use quando pedirem "cria um pacote novo no monorepo", "adiciona um app", "a api precisa usar o pacote X", "versões diferentes do zod entre os apps", "roda só o web", "o turbo não está cacheando", "o build do shared não roda antes", "variável de ambiente sumiu no build", "onde coloco o formatador de preço", "a mesma função está nos dois apps", ou ao mexer em pnpm-workspace.yaml, turbo.json ou no package.json de um workspace. NÃO use para contratos Zod entre API e front (use monorepo:contracts), para gerar uma feature (use monorepo:scaffold), para lint e formatação (use monorepo:biome) para Docker e deploy (use monorepo:deploy) nem para triagem de PR do Dependabot ou do Renovate (use qa:deps-update).
argument-hint: "[tópico: layout | new | deps | catalog | turbo | check]"
---

# Monorepo: workspaces

Regras do projeto (`AGENTS.md`, ADRs em `docs/adr/`) vencem as gerais abaixo. Antes de usar uma opção do Turborepo ou do pnpm, confira a versão instalada (`pm exec turbo --version`, `pm which`) e a doc dela: as duas ferramentas mudam de comportamento entre majors.

## 1. Layout e fronteiras

```
apps/<app>/        # o que vai para produção (api, web, worker): folhas do grafo
packages/<pkg>/    # código compartilhado (contratos, ui, config): nunca depende de app
```

- **Direção:** app → pacote, pacote → pacote. Nunca pacote → app, nunca app → app. Código que dois apps precisam vira pacote.
- **Import só pelo nome do pacote** (`@escopo/shared`), pelo que o `exports` dele expõe. Nada de `../../packages/…` nem de `@escopo/x/src/…`.
- **Toda dependência que o código importa está no `package.json` do próprio workspace.** O pnpm isola o `node_modules`; o que funciona por acaso na máquina (hoisting) quebra no Docker e no CI.
- **Um escopo** para os pacotes internos (`@<projeto>/…`), registrado no `AGENTS.md` da raiz (vale para o monorepo todo).
- Sem ciclo entre pacotes. Ciclo é sinal de fronteira errada: extraia a parte comum.

Detalhes, formatos de `package.json` e a escolha entre pacote compilado e pacote-fonte: [references/layout.md](references/layout.md).

### O que entra no pacote compartilhado

Critério: duplicado entre os apps vai para o pacote; usado por um app só fica no app, mesmo com previsão de uso no outro. Fica em `packages/shared`, em subpastas por assunto (`money/`, `time/`), não em `utils/`.

**Entra** o código puro que os dois apps usam e que precisa dar o mesmo resultado nos dois:

- formatação de domínio: dinheiro, duração, datas no fuso do produto;
- constantes e limites de domínio (tamanho de arquivo, quantidade), em `src/<domínio>/`: junto do `<domínio>.schema.ts` quando são poucas e só o schema as define; em `<domínio>-rules.ts` quando crescem ou não são de schema. Unidades de tempo que os dois apps usam (`DAY_MS`) ficam em `src/time/`. Nada de `constants.ts` nem `constants/`. Regra completa: `stack:nestjs` → `../../references/constants.md`;
- derivação de estado (status calculado);
- validação pura (documento, telefone);
- catálogo de códigos de erro;
- modelos de texto do sistema, gerados pela API e iguais nos dois lados (e-mail, notificação);
- fábricas de teste dos contratos, no subpath `/testing` (`exports` em [references/layout.md](references/layout.md)), fora do bundle. Lib de teste que elas usem é `devDependency` ou `peerDependency`.

**Não entra:**

- texto de tela, rótulo e copy. A exceção é a mensagem de validação, que fica no schema (`monorepo:contracts` §2);
- componentes de UI;
- I/O: `fetch`, ORM, `process.env`;
- regra de autorização: o front só esconde o botão, quem decide é a API;
- o que só um app usa.

Schemas e tipos entre API e front: `monorepo:contracts`.

## 2. Checagem determinística: `workspace-check`

O plugin traz um checador sem dependências (só lê arquivos):

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/workspace-check.mjs" --graph
# ou `workspace-check --graph`, se o bin do plugin estiver no PATH
```

Se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use o caminho absoluto desta skill + `../../scripts/workspace-check.mjs`.

| Regra | Nível | O que pega |
| --- | --- | --- |
| `internal-protocol` | erro | pacote interno referenciado sem `workspace:` (só em pnpm, yarn ≥ 2 e bun; o npm não tem o protocolo) |
| `app-as-dependency` | erro | alguém depende de um app |
| `cycle` | erro | ciclo entre workspaces |
| `undeclared-import` | erro | código importa um workspace que o `package.json` não declara |
| `cross-workspace-relative` | erro | import relativo que sai do workspace |
| `catalog-missing` | erro | `catalog:` sem entrada no catálogo |
| `no-name`, `duplicate-name` | erro | `name` ausente ou repetido |
| `version-drift` | aviso | mesma dependência com versões diferentes entre workspaces |
| `app-not-private`, `no-entry` | aviso | app publicável por engano; pacote sem `exports` |
| `scan-limit` | aviso | workspace com mais de 5000 arquivos de código: imports conferidos só em parte |

Rode depois de mexer em qualquer `package.json`, no `pnpm-workspace.yaml` ou em imports entre workspaces, e antes de declarar pronto (junto com `gates`). Erro se corrige; aviso se corrige ou se justifica no resumo. `--apps <prefixo>` quando os apps não ficam em `apps/`; `--json` para ler o grafo.

## 3. Dependências

- **Interna:** no `package.json` de quem usa, `"@escopo/pkg": "workspace:*"`; depois `pm install` na raiz.
- **Externa usada por um workspace:** no `package.json` dele.
- **Externa usada por dois ou mais:** no **catálogo** do `pnpm-workspace.yaml` e `"zod": "catalog:"` em cada um. O `version-drift` aponta candidatos.
- **Ferramentas do repo** (turbo, biome, lefthook) só na raiz. A raiz não tem dependência de runtime.
- `pm install` sempre na raiz; um lockfile só, commitado em `chore(deps)` separado quando a mudança for só de dependência.
- **Política de supply chain do pnpm** (idade mínima de versão, `allowBuilds`): versão recém-publicada bloqueada → espere ou use a anterior. Não afrouxe a política nem aprove script de instalação sem pedir ao usuário.

Catálogos nomeados, protocolos, `allowBuilds`, hoisting e equivalências com npm, yarn e bun: [references/pnpm.md](references/pnpm.md).

## 4. Turborepo

- Tarefas em `turbo.json`. `build`, `typecheck` e `test` que consomem pacote compilado têm `"dependsOn": ["^build"]`; toda tarefa que gera arquivo declara `outputs`.
- **Variáveis de ambiente:** o Turbo 2 roda em modo estrito e **não repassa** variável que não está no `env` (ou `globalEnv`) da tarefa. Next tem inferência para `NEXT_PUBLIC_*`; Nest não tem nada. `DATABASE_URL` do e2e, `API_URL` validada no build: declare. Sintoma típico: funciona com o script direto, falha via turbo.
- **Só o necessário:** `pm exec turbo run build --filter=web...` (o web e o que ele usa); `--affected` compara com a `main` (no CI, `fetch-depth: 0`).
- Os scripts da raiz chamam o turbo (`"typecheck": "turbo run typecheck"`), então o `gates` cobre o monorepo inteiro com cache. No ciclo curto de um app, use `--filter`.

Filtros, cache, `prune` e diagnóstico (`--dry`, `--summarize`, `turbo ls`): [references/turbo.md](references/turbo.md).

## 5. Criar app ou pacote

Siga o checklist de [references/new-workspace.md](references/new-workspace.md). Ele cobre o que costuma ficar para trás: `tsconfig` estendendo a base, scripts com os nomes que o `gates` e o turbo esperam, override no `biome.json`, `paths` no workflow de CI, Dockerfile e compose (se for app), escopo novo no `.harness/scopes.md` e a seção do `AGENTS.md`.

## 6. Pronto

- `workspace-check` sem erro e `gates` verde.
- `pm install` (frozen) sem alterar o lockfile.
- Mudança de estrutura (app ou pacote novo, catálogo, tarefa nova no turbo) refletida no `AGENTS.md` da raiz. O que vale só dentro de um app ou pacote vai no `AGENTS.md` dele, com o `CLAUDE.md` irmão (`@AGENTS.md`) e a linha em "Instruções por pasta" na raiz. Decisão que diverge do padrão vira ADR (`/sdd:adr`).

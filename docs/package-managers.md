# Gerenciadores de pacotes

O harness não fixa gerenciador. O `pm` detecta qual usar e traduz os comandos. Agentes e commands usam **sempre** `pm …`, nunca `npm`/`pnpm`/`yarn`/`bun` direto, a não ser numa instrução específica do projeto.

## Detecção (`pm which`)

1. `packageManager` no `.harness/config.json` (override).
2. Campo `packageManager` do `package.json` (ex.: `npm@11.17.0`, `pnpm@10.2.0+sha512…`). É o recomendado, porque fixa até a versão.
3. Lockfile: `bun.lock`/`bun.lockb` → bun, `pnpm-lock.yaml` → pnpm, `yarn.lock` → yarn, `package-lock.json` → npm.
4. Sem lockfile: npm, com aviso para gerar e versionar um.

**Dois lockfiles** (ex.: `frontend_lawyers_and_clients` com npm e pnpm) geram aviso no `pm which`, no `harness doctor` e no início de sessão. Remova o que não é usado.

## Equivalências

| Ação | npm | pnpm | yarn 1 | yarn ≥ 2 (berry) | bun |
| --- | --- | --- | --- | --- | --- |
| Instalar (CI/frozen) | `npm ci` | `pnpm install --frozen-lockfile` | `yarn install --frozen-lockfile` | `yarn install --immutable` | `bun install --frozen-lockfile` |
| Instalar e atualizar lock | `npm install` | `pnpm install` | `yarn install` | `yarn install` | `bun install` |
| Adicionar dep (`pm add x`) | `npm i x` | `pnpm add x` (raiz do workspace: `-w`) | `yarn add x` (raiz do workspace: `-W`) | `yarn add x` | `bun add x` |
| Adicionar dev dep (`pm add -D x`; versão exata: `-E`) | `npm i -D x` | `pnpm add -D x` | `yarn add -D x` | `yarn add -D x` | `bun add -d x` |
| Rodar script | `npm run s -- args` | `pnpm run s args` | `yarn run s args` | `yarn run s args` | `bun --bun run s args` |
| Executar binário | `npx --no-install b` | `pnpm exec b` | `yarn run b` | `yarn exec b` | `bunx --bun b` |
| Binário avulso (sem instalar; `pm dlx`) | `npx -y b@v` | `pnpm dlx b@v` | `npx -y b@v` | `yarn dlx b@v` | `bunx b@v` |
| Metadados no registro (`pm view x campos [--json]`) | `npm view x campos` | `pnpm view x campos` | `yarn info x campo` (um campo; com mais, `npm view`) | `yarn npm info x --fields a,b` | `bun pm view x campos` (só em bun recente; a doc não diz a versão mínima, conferido no 1.4.2; sem ele, use `npm view` como alternativa) |
| Auditoria (produção; `pm audit`) | `npm audit --audit-level=high --omit=dev` | `pnpm audit --audit-level high --prod` | `yarn audit --level high --groups dependencies` ¹ | `yarn npm audit --all --recursive --severity high --environment production` | `bun audit --audit-level=high` (sem filtro) |
| Auditoria completa (`pm audit --all`) | `npm audit --audit-level=high` | `pnpm audit --audit-level high` | `yarn audit --level high` ¹ | `yarn npm audit --all --recursive --severity high` | `bun audit --audit-level=high` |
| Correção automática do audit ² | `npm audit fix`: só dentro dos ranges. **Nunca** `--force` | `pnpm audit --fix=update`: atualiza o lockfile. `pnpm audit --fix`: escreve `overrides` | não tem: `yarn upgrade` ou `resolutions` à mão | não tem: `yarn up -R` ou `resolutions` à mão | `bun audit fix`: dentro dos ranges. **Nunca** `--latest` |
| Atualizar dentro do range | `npm update` | `pnpm update` | `yarn upgrade` | `yarn up -R` | `bun update` |
| Ver desatualizados | `npm outdated` | `pnpm outdated` | `yarn outdated` | `yarn upgrade-interactive` | `bun outdated` |
| Workspaces | `-w <ws>` | `--filter <ws>` | `workspace <ws>` | `workspace <ws>` | `--filter <ws>` |

`pm install`, `pm run`, `pm exec`, `pm dlx`, `pm add`, `pm audit`, `pm view` e `pm cmd <verbo>` cobrem as linhas automatizáveis. O `pm dlx` baixa código de fora das dependências, então a autonomia do workspace sempre pede confirmação para ele. Em monorepo, `pm --filter <ws> run|exec …` traduz a linha "Workspaces" (o yarn aceita um workspace por vez; o `bunx` não tem filtro). Sem `--filter`, `pm run`, `pm exec`, `pm add` e `pm has` agem no `package.json` mais próximo da pasta atual, como o npm e o pnpm fazem (`pm --root run|exec|add …` força a raiz). Na raiz de um workspace, o `pm add` acrescenta sozinho o `-w` do pnpm e o `-W` do Yarn 1, que recusam o add ali sem a flag. O `--filter` não vale para o `pm add`: rode-o da pasta do pacote; `pm install` e `pm audit` agem na raiz. O `--omit=dev` do npm exige npm ≥ 7 (o Node 22 traz o 10). O `pm` assume um shell POSIX (`sh` no PATH): Linux, macOS ou WSL.

¹ No yarn 1, `--level` só filtra a tabela: a saída é a máscara de todas as severidades encontradas (1 info, 2 low, 4 moderate, 8 high, 16 critical). O `pm audit` e o CI gerado completam com `|| [ $(( $? & 24 )) -eq 0 ]`, que só falha com alta ou crítica. No yarn ≥ 2, sem `--all --recursive` o `yarn npm audit` cobre só as dependências diretas do workspace atual. Os outros comandos ficam na tabela para consulta.

² O que cada correção faz de fato (o `pm` não a automatiza; a ordem de uso está no playbook do `qa:deps-update`, § Ordem de correção):

- **npm:** `npm audit fix` aplica só o que cabe nos ranges do `package.json` (`--dry-run` mostra o plano; `--package-lock-only` não mexe no `node_modules`). Com `--force`, instala fora do range declarado, inclusive major, e a versão escolhida pode ser mais antiga que a atual. A própria documentação do npm desaconselha. O guard do `flow` bloqueia.
- **pnpm:** `pnpm audit --fix` acrescenta `overrides` no `pnpm-workspace.yaml` (nas versões antigas, `pnpm.overrides` no `package.json`), sem comentário, e com `minimumReleaseAge` ligado põe a versão corrigida no `minimumReleaseAgeExclude`. `pnpm audit --fix=update` atualiza os pacotes vulneráveis no lockfile, sem override. Permitido com revisão: cada override gerado ganha o comentário com GHSA, issue e regra de remoção antes do commit.
- **yarn 1 e berry:** o `yarn audit` e o `yarn npm audit` só reportam. A correção é `yarn upgrade`/`yarn up -R` dentro do range, bump da direta ou `resolutions` escritas à mão. O `yarn why <pkg>` mostra quem puxa o pacote.
- **bun:** `bun audit` só lê. `bun audit fix` sobe os vulneráveis para a menor versão segura que os ranges aceitam (só `bun.lock` e `node_modules`; reescreve pins exatos do próprio `package.json`). Com `--latest`, reescreve os ranges do `package.json`, dos catalogs e dos `overrides` para aceitar versões novas, inclusive major: o guard do `flow` bloqueia.

### Exceções do audit (`deps.auditIgnore`)

Alerta alto ou crítico **sem correção publicada** deixa o audit do CI vermelho em todo PR. Depois da triagem de alcance (playbook do `qa:deps-update`, § Triagem de alerta), a exceção entra versionada em `.harness/config.json`:

```json
{
  "deps": {
    "auditIgnore": [
      { "id": "GHSA-xxxx-xxxx-xxxx", "reason": "só roda no build, sem entrada de terceiros", "issue": "#123", "until": "2026-12-31" }
    ]
  }
}
```

- **Como o harness aplica:** com exceções, o `pm audit` roda o audit do gerenciador em JSON (`--json`; NDJSON no yarn), tira os GHSA das exceções vigentes e falha com a alta ou crítica que sobrar. O `harness ci` gera o passo Audit com o mesmo filtro embutido (o `pm` não existe no runner); mudou a lista, rode `harness ci --yes` de novo. Sem `deps.auditIgnore`, nada muda: o comando da tabela acima, como sempre.
- **Validade:** `until` (AAAA-MM-DD) vale até o fim do dia, em UTC. Vencida, a exceção **falha** o `pm audit`, o passo Audit do CI (com a data do runner, sem regenerar o workflow) e o `harness doctor`, até alguém revisá-la: saiu correção, atualize e remova; não saiu, refaça a triagem e renove a data.
- **Inválida** (sem GHSA, `reason`, `issue` ou `until`) falha o `pm audit`, o `harness ci` e o `harness doctor`. Sem issue, a exceção não entra.
- **Gate `security`:** sem script `security:check`/`audit:check`, com exceções ele vira o `pm audit`. Script próprio continua valendo, com aviso de que ele não lê as exceções.
- **Saída ilegível falha:** JSON inválido, erro do registry ou exit ≠ 0 sem nenhum advisory. Exceção que não aparece mais no relatório gera aviso para removê-la.

Ignore nativo de cada gerenciador, para referência (o harness não depende dele, porque nenhum tem validade nem exige issue):

| Gerenciador | Ignore nativo | Observação |
| --- | --- | --- |
| npm | não tem | `--audit-level` só muda o limiar do exit code ([npm audit](https://docs.npmjs.com/cli/v11/commands/npm-audit)) |
| pnpm | `audit.ignore` (lista de GHSA) no `pnpm-workspace.yaml`; `auditConfig.ignoreGhsas` é o nome antigo, ainda lido; `auditConfig.ignoreCves` não é mais reconhecido | `pnpm audit --ignore <GHSA>` **grava** a entrada no `pnpm-workspace.yaml`, então não serve como flag de CI ([pnpm audit](https://pnpm.io/cli/audit)) |
| yarn 1 | não tem | |
| yarn ≥ 2 | `--ignore` e `npmAuditIgnoreAdvisories` (`.yarnrc.yml`), padrões glob de ID | a documentação só mostra ID numérico ([yarn npm audit](https://yarnpkg.com/cli/npm/audit)) |
| bun | `bun audit --ignore <GHSA ou ID numérico>` | com `--json` a saída é a resposta crua do registry, sem filtro ([bun audit](https://bun.com/docs/install/audit)) |

## Pegadinhas

- **bun**:
  - Use `bun --bun run` para que scripts com shebang `node` rodem no runtime do Bun. O `pm run` já faz isso.
  - `bun test` é o runner do Bun, não o script `test`. O `pm run test` roda o script.
  - Imagem Alpine (`oven/bun:alpine`): dependência nativa precisa de variante musl.
- **npm com `packageManager`**: use exatamente a versão fixada (`npx -y npm@<versão> install`) para não reescrever o lockfile com outro formato. O Corepack (`corepack enable`) resolve isso para pnpm e yarn.
- **pnpm**:
  - O `node_modules` isolado (symlinks) às vezes quebra ferramentas que esperam a árvore achatada. Nesse caso use `public-hoist-pattern` no `.npmrc`, não `shamefully-hoist` global.
  - Monorepo: `pnpm-workspace.yaml` com `packageDir` apontando para o pacote certo no `.harness/config.json`.
- **yarn berry**: PnP por padrão. Para compatibilidade com Next e Nest, prefira `nodeLinker: node-modules` no `.yarnrc.yml`.
- **Script `lint` com `--fix`** (padrão do NestJS) não é gate: crie `lint:check`. O mesmo vale para `format` com `--write`.
- **Script `test` padrão do npm** (`echo "Error: no test specified"`) é ignorado pelo `gates`.
- **Lockfile** é sempre gerado pelo gerenciador do projeto. Commit separado: `chore(deps)`.

## CI

`harness ci` gera o workflow com o setup certo para cada gerenciador: `actions/setup-node` com cache, `pnpm/action-setup`, `corepack enable` (yarn) ou `oven-sh/setup-bun`. Ele usa os mesmos comandos do `gates` local, então "verde local = verde na CI". Com `.harness/config.json → ci`, o job `Gates` ganha a ordem security → gates → testes com `services`, num job só (ver [getting-started.md](getting-started.md#ci-harness-ci)).

## Bots de dependências

A estratégia é uma só para todos os projetos: a política está em `plugins/qa/skills/deps-update/references/policy.md` e a triagem é feita pela skill `qa:deps-update`. O arquivo de configuração do bot é **gerado**, nunca editado à mão:

```bash
harness deps            # plano: .github/dependabot.yml (ou renovate.json com --bot renovate)
harness deps --yes      # aplica
```

| Decisão (padrão) | Onde ajustar (`.harness/config.json` → `deps`) |
| --- | --- |
| Dependabot; `renovate` se o repo usa o app do Renovate | `bot` |
| Semanal, segunda | `day` |
| Espera de 7 dias após publicação (supply-chain) | `cooldownDays` |
| Patch e minor agrupados; prettier fora do grupo | `ownPr` |
| Major nunca pelo bot; `@types/node` ignorado | `ignoreMajors: [{ name, reason, issue }]` |
| Pacote 0.x em Experimentar: minor (e patch em 0.0.x) também fora do bot | `ignoreMajors: [{ name, reason, issue, updateTypes: ["major", "minor", "patch"] }]` (padrão `["major"]`; `qa:deps-update` → `references/adoption.md`) |
| Imagem base dos Dockerfiles (ecossistema `docker`), major de `node` e `oven/bun` ignorada | `docker`: `false` desliga; lista de pastas (`["/", "/apps/api"]`) fixa as do Dependabot |
| Limite de PRs abertos | `limits.packages`, `limits.actions`, `limits.docker` |

- Branch dos PRs do bot: com `branches.integration` definido, `target-branch` (Renovate: `baseBranches`) aponta para ela. Com `integration: null` (branch única), a chave fica de fora e o bot usa a branch padrão do repo. Assim, um projeto criado de template que depois troca a padrão para a `develop` já recebe os PRs nela, sem regenerar.
- Os `ignore` de um repo (majors em migração) vão em `deps.ignoreMajors`, cada um com motivo e issue. Se o arquivo atual tiver `ignore` que a config não tem, o `harness deps` avisa e **não aplica** sem `--force`.
- Com Dockerfile no projeto, o Dependabot ganha o ecossistema `docker` (mesmo `cooldown`, grupo `docker-patch-minor`, commit `chore(deps)`). As pastas são descobertas: a raiz, cada workspace (`pnpm-workspace.yaml` ou `workspaces` do `package.json`) e as pastas diretas de `apps/` e `packages/` que tenham `Dockerfile`, `Dockerfile.<x>` ou `<x>.Dockerfile`. Dockerfile fora disso entra pela lista em `deps.docker`. O `FROM` precisa da versão exata do Node para o bot ter o que atualizar (política, "Runtime e imagem base").
- **Renovate** exige o app do Renovate instalado no repo. Sem bot, use o modo manual do `qa:deps-update`.
- Organização com decisões próprias: coloque os valores no perfil do overlay (`config.deps`). Tudo o que for texto de política fica em `.harness/deps-policy.md`.


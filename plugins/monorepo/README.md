# monorepo

Monorepo JS/TS com **pnpm workspaces + Turborepo**, no cenário de primeira classe do harness: **NestJS (API) + Next.js (front) + pacote de contratos compartilhado**. Complementa o `stack`: as regras de camadas de cada app continuam lá; aqui fica o que só existe porque os apps moram juntos.

**Opcional.** Só recebe este plugin o projeto que o declara no `.claude/settings.json`. Projetos com um app por repo não mudam nada.

| Item | Tipo | Quando usar |
| --- | --- | --- |
| `monorepo:workspace` | skill | estrutura, criar app ou pacote, `workspace:*`, catálogo, Turborepo (tarefas, cache, variáveis, filtros) |
| `monorepo:contracts` | skill | schemas Zod no pacote compartilhado → DTO no Nest (`nestjs-zod`) → formulário, Server Action e repository no Next; evolução sem quebrar |
| `monorepo:scaffold` | skill | feature de ponta a ponta: contrato → módulo Nest → feature Next, a partir das referências do projeto |
| `monorepo:biome` | skill | Biome no monorepo: config única, pegadinhas do Nest, fronteiras de camadas, migração do ESLint |
| `monorepo:deploy` | skill | imagem por app, workflow por app, versão sem `latest`, VPS com compose, healthcheck e rollback |
| `workspace-check` | CLI | checagem determinística do grafo de workspaces (fronteiras, protocolo, catálogo, ciclos, imports) |
| `templates/` | modelos | `biome.json` com as fronteiras, `deploy.sh` com rollback, regras por caminho para `.claude/rules/` |

## Ativar num projeto

```bash
claude plugin install monorepo@agent-harness --scope project
# ou, dentro do Claude Code: /plugin install monorepo --marketplace elvisea/agent-harness
```

Isso grava no `.claude/settings.json` (junto com os plugins que o projeto já usa):

```json
{
  "enabledPlugins": {
    "flow@agent-harness": true,
    "stack@agent-harness": true,
    "monorepo@agent-harness": true
  }
}
```

E, para o `monorepo:scaffold`, as referências em `.harness/config.json` (chave existente, tipos livres):

```json
{
  "stack": {
    "reference": {
      "contract": "packages/shared/src/users",
      "nest-module": "apps/api/src/modules/users",
      "next-feature": "apps/web/features/users"
    }
  }
}
```

## `workspace-check`

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/workspace-check.mjs" --graph   # dentro do Claude Code
<clone do agent-harness>/plugins/monorepo/bin/workspace-check      # no terminal
```

| Opção | Efeito |
| --- | --- |
| `--root <dir>` | raiz do monorepo (padrão: pasta atual) |
| `--apps <prefixo>` | pastas de app, folhas do grafo (padrão `apps/`; repetível) |
| `--graph` | lista os workspaces e as dependências internas |
| `--json` | saída para máquina |
| `--no-imports` | só os `package.json`, sem varrer o código |
| `--strict` | aviso também falha |
| `--rules` | lista as regras |

Se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use o caminho absoluto do plugin. Lê `pnpm-workspace.yaml` (packages e catálogos) ou o campo `workspaces` do `package.json` (npm, yarn, bun), e detecta o gerenciador para saber se o protocolo `workspace:` existe. Comentários do código não contam como import. Só lê arquivos; sai com 1 quando há erro ou quando nenhum workspace é encontrado.

## Regras por caminho

Plugins não carregam `.claude/rules/`. Copie de `templates/rules/` para o projeto e ajuste os `paths:`:

| Modelo | `paths:` | Observação |
| --- | --- | --- |
| `contracts.md` | `packages/shared/src/**/*.ts` | pacote de contratos |
| `nest-dto-zod.md` | `apps/api/src/**/*.dto.ts`, `dtos/**` | **substitui** o `nest-dto.md` do `stack` |
| `workspace-manifests.md` | `package.json` dos workspaces, `pnpm-workspace.yaml`, `turbo.json` | |

As regras do `stack` (`nest-controllers`, `nest-services`, `nest-repositories`, `next-app-router`, `next-features`, `next-ui`, `prisma`) continuam servindo, com os `paths:` prefixados pelo app (`apps/api/src/**`, `apps/web/components/**/*.tsx`). Glob que já começa com `**/`, como o `**/app/globals.css` do `next-ui`, não precisa de prefixo.

## Relação com os outros plugins

- **`stack`**: arquitetura de cada app (camadas, mapper, repository, MVVM). O `monorepo:contracts` substitui só a seção de DTO com `class-validator` do `stack:nestjs`, e só no projeto que registrou a decisão em ADR.
- **`flow`**: o `gates` lê os scripts da raiz, que chamam o turbo, e cobre todos os workspaces. `harness ci` e `harness release` assumem um pacote e uma imagem: num monorepo, os workflows por app seguem o `monorepo:deploy` e ficam escritos à mão (o `harness ci` não sobrescreve `ci.yml` existente).
- **`infra`**: `/infra:review` revisa a pasta `deploy/` antes do primeiro deploy.

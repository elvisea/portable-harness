# pnpm workspaces

Confira a versão (`pm which`): desde o pnpm 10, as configurações moram no `pnpm-workspace.yaml` (antes, no `.npmrc`), e cada major endureceu a segurança da instalação.

## `pnpm-workspace.yaml`

```yaml
packages:
  - "apps/*"
  - "packages/*"

# Versões compartilhadas: workspaces usam "zod": "catalog:"
catalog:
  zod: ^4.0.0
  typescript: ^6.0.0

# Catálogos nomeados para migração gradual: "react": "catalog:react18"
catalogs:
  react18:
    react: ^18.3.0

# Só estes pacotes rodam script de instalação (postinstall nativo)
allowBuilds:
  "@swc/core": true
```

- **Catálogo** é o jeito de manter uma versão só de uma dependência usada por vários workspaces. Atualizar = mudar uma linha + `pm install`. O Dependabot e o Renovate entendem `catalog:`.
- **Idade mínima de versão:** versões recentes demais são recusadas (proteção contra pacote comprometido). O erro cita `minimumReleaseAge`. Não acrescente exceção (`minimumReleaseAgeExclude`) sem o OK do usuário; normalmente basta esperar ou usar a versão anterior.
- **Scripts de instalação** ficam bloqueados até entrarem em `allowBuilds` (nas versões anteriores, `onlyBuiltDependencies`). Aprovar é decisão do usuário: o script roda com as permissões dele.
- **Lockfile rejeitado pela política** ("lockfile entries failed verification"): não edite o lockfile à mão; regere a resolução com o comando que a mensagem indica e revise o diff.

## Protocolo `workspace:`

| Na dependência | Resolve para | Ao publicar vira |
| --- | --- | --- |
| `workspace:*` | o pacote local, qualquer versão | a versão exata |
| `workspace:^` | o local, exigindo range compatível | `^<versão>` |
| `workspace:~` | idem, patch | `~<versão>` |

Em monorepo de apps (nada é publicado), use `workspace:*`. Nunca uma versão do registry para pacote interno: o pnpm baixaria do npm um pacote homônimo (ou falharia).

## Isolamento e hoisting

- Cada workspace só enxerga o que declara. É a garantia de que o Docker de um app tem tudo de que ele precisa.
- Ferramenta que exige árvore achatada: `publicHoistPattern` restrito ao pacote, nunca `shamefullyHoist: true`.
- `peerDependencies` não resolvidas aparecem no fim do `pm install`; confira com `pnpm peers check` (pnpm ≥ 12) antes de ignorar.

## Imagem de um app: `pnpm deploy`

`pnpm --filter <app> deploy --prod <pasta>` copia o app com só as dependências de produção, trazendo os pacotes internos já compilados (rode o `build` deles antes). Verificado no pnpm 12.14: funciona sem configuração extra. No pnpm 10 exigia `injectWorkspacePackages: true` ou a flag `--legacy`; se a versão do projeto falhar com `ERR_PNPM_DEPLOY_NONINJECTED_WORKSPACE`, use um dos dois. Detalhes em `monorepo:deploy`.

## Equivalências (para documentar; no fluxo, use `pm` e o turbo)

| Ação | pnpm | npm | yarn ≥ 2 | bun |
| --- | --- | --- | --- | --- |
| Declarar workspaces | `pnpm-workspace.yaml` | `"workspaces"` no `package.json` | `"workspaces"` | `"workspaces"` |
| Dependência interna | `workspace:*` | `"*"` (sem protocolo) | `workspace:*` | `workspace:*` |
| Catálogo | `catalog:` | — | — | `catalog:` (em `workspaces.catalog`) |
| Script em um workspace | `pnpm --filter web run build` | `npm run build -w web` | `yarn workspace web run build` | `bun run --filter web build` |
| Em todos | `pnpm -r run build` | `npm run build --workspaces` | `yarn workspaces foreach -A run build` | `bun run --filter '*' build` |

O `pm` traduz a linha "Script em um workspace": `pm --filter web run build` e `pm --filter web exec shadcn add button`. De dentro da pasta do app, `pm run` e `pm exec` já agem nele.

O `workspace-check` lê `pnpm-workspace.yaml` ou o campo `workspaces` (inclusive catálogos do bun).

# `biome.json` de referência

O modelo completo está em [`templates/biome/biome.json`](../../../templates/biome/biome.json) (na raiz do plugin `monorepo`). Copie para a raiz do projeto e ajuste os caminhos `apps/api` e `apps/web` aos do projeto. Ele foi validado contra um monorepo Nest + Next: as fronteiras disparam onde devem e o código que segue as camadas passa.

## O que cada bloco faz

| Bloco | Efeito |
| --- | --- |
| `vcs.useIgnoreFile` | ignora o que o `.gitignore` ignora (`dist/`, `.next/`, `node_modules/`) |
| `files.includes` | exclui lockfile e arquivos gerados que o Biome reformataria |
| `formatter` + `javascript.formatter` | 2 espaços, 100 colunas, aspas duplas, ponto e vírgula, vírgula final. Mude aqui, num commit só de reformatação |
| `javascript.parser.unsafeParameterDecoratorsEnabled` | decorators em parâmetros (`@Body()`, `@Inject()`) |
| `linter.rules.preset: recommended` + domínio `test` | regras recomendadas em todo o repo |
| override `apps/api/**` | `useImportType` desligada (veja o `SKILL.md`, §2) |
| override `apps/api/src/**` menos `repositories/` | ninguém além do repository importa o `PrismaService` |
| override `apps/web/**` | domínios `react` e `next` só no front |
| overrides `apps/web/features/**`, view/components, `lib/` | fronteiras do MVVM do `stack:nextjs` ([layers.md](layers.md)) |
| override de testes | testes podem importar qualquer camada (mock, fixture) |

## `$schema`

`./node_modules/@biomejs/biome/configuration_schema.json` acompanha a versão instalada, sem URL para atualizar. Depois de subir a major do Biome: `pm exec biome migrate --write` e revisar o diff.

## Comentários

`biome.json` não aceita comentário (verificado). Para explicar uma regra desligada no próprio arquivo, use `biome.jsonc`; senão, registre no ADR ou no `AGENTS.md` da pasta que o override cobre (o da raiz só quando o override vale para o repo todo).

## Editor

`.vscode/extensions.json` recomendando `biomejs.biome`, e o Biome como formatador padrão. Com Prettier instalado globalmente no editor, desative-o para o workspace: os dois brigam pelo mesmo arquivo.

## CI

```yaml
- uses: biomejs/setup-biome@v2   # confira como detecta a versão, ou fixe `version:`
- run: biome ci .
```

Um job de qualidade por workflow de app pode limitar o caminho (`biome ci apps/web packages/shared`), já que o resto do repo tem o próprio workflow. O `biome ci` falha com formatação diferente, erro de lint ou imports fora de ordem, e não escreve nada.

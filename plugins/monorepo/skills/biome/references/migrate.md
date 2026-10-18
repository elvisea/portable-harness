# Migrar de ESLint + Prettier para Biome

Migração é decisão do projeto: registre um ADR (`/sdd:adr`) com o motivo e o que se perde.

## O que se perde (confira antes)

- Plugins de ESLint sem equivalente no Biome: regras específicas de framework fora de React e Next, `eslint-plugin-import` com resolução de caminhos complexa, regras próprias do projeto. Liste os plugins do `eslint.config.*` e procure cada regra na lista de regras do Biome da versão instalada.
- Formatação de arquivos que o Biome não formata (Markdown, YAML): continuam como estão ou ficam com outra ferramenta.
- `eslint-config-next`: o domínio `next` do Biome cobre parte. As regras que o projeto considera essenciais e não existem viram item do ADR.

## Passo a passo

1. Branch própria, sem outras mudanças.
2. Adicione `@biomejs/biome` às devDependencies da **raiz** (edite o `package.json` e rode `pm install`).
3. Comece pelo modelo de [config.md](config.md) ou gere a partir da config atual:
   ```bash
   pm exec biome migrate eslint --write
   pm exec biome migrate prettier --write
   ```
   Revise o `biome.json` gerado: ele traz as regras do ESLint traduzidas, inclusive as que o projeto tinha desligado.
4. Ajuste para o monorepo: overrides da API (§2 do `SKILL.md`) e fronteiras ([layers.md](layers.md)).
5. `pm exec biome check --write .` → **commit só de reformatação** (`style: formatação com Biome`). Coloque o hash dele em `.git-blame-ignore-revs` para o `git blame` pular.
6. Corrija os erros de lint que sobraram em commits separados, por regra. Erro que exige mudança grande: desligue a regra **com prazo** (issue) em vez de reescrever tudo no mesmo PR.
7. Troque os scripts (`format:check`, `lint:check`, `check`), o hook de pre-commit e o job de CI.
8. Remova `eslint*`, `prettier`, `eslint-config-*`, `eslint-plugin-*`, os arquivos de config e o `.prettierignore`. `pm install` e confira que nada mais os importa.
9. `gates` verde e PR com o antes e depois do tempo de lint no CI.

## Armadilhas

- Rodar `check --write` na API **antes** de desligar o `useImportType`: os DTOs viram `import type` e a validação para sem erro. Faça o passo 4 antes do 5.
- `.editorconfig` e configuração do editor com Prettier ativo reformatam ao salvar: avise no PR.
- Dependabot: a política do harness abre PR próprio para formatadores (`deps.ownPr`); acrescente `@biomejs/biome` à lista no `.harness/config.json`, porque um bump de Biome pode reformatar código.

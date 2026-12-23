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
| `linter.rules.complexity` | complexidade cognitiva até 15 e até 60 linhas por função (veja "Complexidade") |
| override de testes | testes podem importar qualquer camada (mock, fixture) e ficam fora dos limites de complexidade |
| override `apps/web/components/ui/**` | código do shadcn fica fora dos limites de complexidade |

## Complexidade

`noExcessiveCognitiveComplexity` e `noExcessiveLinesPerFunction` ficam fora do preset `recommended`, por isso estão explícitas. Elas transformam em lint o limiar por função da responsabilidade única (`stack:nestjs` e `stack:nextjs`). O limiar por arquivo e por dependências injetadas continua no review.

O template desliga as duas nos testes (`*.test.ts(x)`, `*.spec.ts(x)` e os e2e do Nest, `*.e2e-spec.ts`; o mesmo override desliga também o `noRestrictedImports`) e em `apps/web/components/ui/**`: ajuste o caminho se o layout do projeto for outro. Apoio de teste e seed não vêm no template: entram pela exceção por override abaixo.

- **Cognitiva e ciclomática:** a ciclomática conta caminhos independentes. A cognitiva mede a dificuldade de leitura: pesa aninhamento e não pune um `switch` plano. Por isso o Biome usa a cognitiva, e o ESLint, que só tem a ciclomática (`complexity`), pede também `max-depth`.
- **Contagem de linhas:** `skipBlankLines` ignora linhas em branco. O Biome não tem opção para ignorar comentários, então eles contam.
- **Exceção no código de produção:** em código de produção, só `// biome-ignore lint/complexity/<regra>: <motivo>` pontual, na função. Nunca desligue por arquivo nem por override.
- **Exceção por override:** só para código que não roda em produção e passa do limite pela própria forma: apoio de teste (fakes e fábricas de dependências, `**/testing/**`) e seed ou fixture de dev. É decisão do usuário: o agente propõe e só aplica com o OK dele, como qualquer regra de lint desligada (`/flow:gates`). O motivo fica num ADR do projeto (`sdd:adr`) com cada caminho do override e a medição: o número de diagnósticos que `pm exec biome lint <pasta>` dá em cada caminho sem o override. Caminho que não está no ADR volta ao `biome-ignore` pontual. Exemplo (troque `<pasta-do-seed>` pelo caminho do projeto e restrinja `**/testing/**` ao app que tem apoio de teste, se só um tiver):

  ```json
  {
    "includes": ["**/testing/**", "<pasta-do-seed>/**"],
    "linter": { "rules": { "complexity": { "noExcessiveCognitiveComplexity": "off", "noExcessiveLinesPerFunction": "off" } } }
  }
  ```

- **Projeto existente:** entre com as duas regras em `warn`, corrija aos poucos e suba para `error` quando zerar. Mudar para `error` de uma vez trava todo PR.

## Duplicação

O Biome não mede código duplicado. Esse sinal vem do `jscpd`, devDependency do projeto (`pm add -D jscpd`), no script `dup:check`, que o `gates` roda como gate `duplication` (`/flow:gates`).

```json
{
  "scripts": {
    "dup:check": "jscpd . --min-tokens 60 --format typescript,tsx --baseline .jscpd-baseline.json --fail-on-new-clones --ignore \"**/node_modules/**,**/dist/**,**/.next/**,**/*.test.*,**/*.spec.*,**/*.e2e-spec.*,**/generated/**,**/seeds/**,**/components/ui/**,**/.claude/**,**/.opencode/**,**/.harness/**\"",
    "dup:baseline": "jscpd . --min-tokens 60 --format typescript,tsx --baseline .jscpd-baseline.json --update-baseline --ignore \"**/node_modules/**,**/dist/**,**/.next/**,**/*.test.*,**/*.spec.*,**/*.e2e-spec.*,**/generated/**,**/seeds/**,**/components/ui/**,**/.claude/**,**/.opencode/**,**/.harness/**\""
  }
}
```

- **Clones novos:** rode `dup:baseline` uma vez e versione `.jscpd-baseline.json`. O `dup:check` passa a acusar só o que não está nela, marcado com `[NEW]`. Para conferir, depois do `dup:baseline`, copie uma função inteira (do tamanho do `--min-tokens` ou maior) entre dois arquivos que o `--ignore` não exclui: o `dup:check` deve listar o clone com `[NEW]`. Desfaça a cópia depois. O `jscpd` 5 ignora trecho com chaves desbalanceadas, por isso a função inteira. As duas linhas usam as mesmas opções: baseline gerada com outras opções acusa clone que já existia.
- **Limiar:** para limitar o total, troque `--baseline` e `--fail-on-new-clones` por `--threshold <n>`, a porcentagem máxima de linhas duplicadas. Comece pelo valor atual do projeto.
- **Modo:** comece em `warn`, o padrão, que lista os clones sem reprovar: só exit 1 vira aviso. Quando a lista zerar, use `"gates": { "duplication": { "mode": "error" } }` e regenere o CI com `harness ci`.
- **Pegadinha:** o caminho vem antes das flags. Em `jscpd --fail-on-new-clones .`, o `.` é lido como valor da flag e o comando sai com exit 2, que reprova o gate mesmo em `warn`.
- **Ajuste:** adapte `--ignore` ao layout do projeto. Testes, código gerado, seeds e `components/ui` ficam de fora porque a repetição ali é esperada. Os e2e do Nest (`*.e2e-spec.ts`) precisam do padrão próprio: `**/*.spec.*` exige `.spec.` no nome, e eles têm `-spec.`. Seed fora de uma pasta `seeds/` (ex.: `src/cli/seed-dev-*.ts`) também precisa do caminho próprio no `--ignore`.
- **`gates.steps`:** com a lista no `.harness/config.json`, o gate só roda se ela tiver `"duplication"` (depois de `architecture`). `"script:dup:check"` também roda, mas ignora o `mode`. Sem a lista, o `gates` acha o `dup:check` sozinho.
- **Doctor:** o `harness doctor` avisa (`dup-check`) quando um projeto com Next, Nest ou Biome não tem o `dup:check` na raiz, ou quando o `gates.steps` não lista o gate. Projeto que mede duplicação de outro jeito usa `gates.duplication.mode: "off"`.
- **Formato:** `--format typescript,tsx` mede só o código. Sem ele, o `jscpd` mede todo formato que reconhece, e configuração (`biome.json`, `turbo.json`, workflows em YAML) vira clone. Com outra linguagem no projeto, acrescente o nome do formato no `jscpd` (ex.: `javascript,jsx`) nas duas linhas.

## `$schema`

`./node_modules/@biomejs/biome/configuration_schema.json` acompanha a versão instalada, sem URL para atualizar. Depois de subir a major do Biome: `pm exec biome migrate --write` e revisar o diff.

## Comentários

`biome.json` não aceita comentário (verificado). Para explicar uma regra desligada no próprio arquivo, use `biome.jsonc`; senão, registre no ADR ou no `AGENTS.md` da pasta que o override cobre (o da raiz só quando o override vale para o repo todo).

## Editor

`.vscode/extensions.json` recomendando `biomejs.biome`, e o Biome como formatador padrão. Com Prettier instalado globalmente no editor, desative-o para o workspace: os dois brigam pelo mesmo arquivo.

## CI

```yaml
- run: pnpm install --frozen-lockfile
- run: pnpm exec biome ci --error-on-warnings apps/web packages/shared   # Biome do lockfile
```

O passo fica no job `verify` do workflow do app, logo depois do install e antes do audit e do turbo (`monorepo:deploy` → `references/ci.md`), e pode limitar o caminho ao app e aos pacotes que ele usa, já que o resto do repo tem o próprio workflow. Sem install no job, a alternativa é a action `biomejs/setup-biome` (confira como ela detecta a versão, ou fixe `version:`). O `biome ci` falha com formatação diferente, erro de lint ou imports fora de ordem, e não escreve nada.

**Aviso reprova.** O Biome só reprova em erro: `biome check` e `biome ci` saem com 0 mesmo com avisos, que se acumulam sem ninguém ver. Com `--error-on-warnings`, aviso reprova o gate e a CI. Achado de nível `info` continua sem reprovar (conferido no Biome 2.6.4; confira na versão do projeto com `pm exec biome --version`): fica como sugestão. Regra que deve barrar, suba para `warn` ou `error`. Projeto existente: zere os avisos e só depois ligue o flag.

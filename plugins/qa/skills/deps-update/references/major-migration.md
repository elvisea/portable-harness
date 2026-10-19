# Migração de major

Um major (ex.: `next` 15 → 16, um pacote saindo de `0.x` para `1.x`) pode quebrar API, tipos, build ou comportamento. Por isso ele nunca entra pelo PR do bot: é **planejado e migrado à mão**.

## Ciclo de vida

```
bot abre PR de major
  → triagem: fecha o PR + `ignore` de major na config do bot + issue de migração
  → issue entra na fila de majors do repo (épico, se o projeto usa)
  → alguém pega a issue: branch própria, migra, CI verde, valida em staging
  → o PR da migração remove a linha de `ignore` e fecha a issue
  → o bot volta a acompanhar o pacote a partir da versão nova
```

## A issue de migração

Título: `chore(deps): migrar <pacote> <atual> → <novo>`.

Conteúdo mínimo:

- **Changelog / guia de migração oficial** (link).
- **Onde o pacote é usado** (`git grep -l "<pacote>"`: arquivos e quantidade).
- **Acoplamentos:** pacotes que sobem junto (ex.: React arrasta `react-dom` e `@types/react*`) e dependência de outra migração (ex.: versão nova do ESLint que exige flat config).
- **Risco:** baixo (troca de versão, CI cobre), médio (ajustes de código) ou alto (framework, precisa de staging).
- **Como validar:** CI + o que olhar no staging.

Pacotes acoplados = **uma** issue e **um** PR. Separar gera PRs que não passam isoladamente.

## Major que exige subir o runtime

Antes de classificar, confira o que o major novo exige da plataforma: consulte o registry pelo gerenciador do projeto (o `pm` não tem esse verbo: `pnpm info`, `yarn info` ou `npm view`, conforme o gerenciador; no bun, a página do pacote) com `<pacote>@<major> engines peerDependencies type`.

Se ele pede outro Node (`engines.node`), outro TypeScript (peer `typescript`) ou muda o formato do módulo (`"type": "module"`, só ESM), é **migração de plataforma**, não troca de pacote. Exemplo: o NestJS 12 é só ESM; o Jest só carrega ESM por `require` no Node 24.9+, e o `@nestjs/cli` 12 exige TypeScript 6. A app sobe no Node 22, mas os testes quebram na CI.

Prove antes: um teste mínimo com o pacote novo no runtime atual, num worktree, mostra se quebra (`pm install` + `pm run test` numa spec só).

Migração de plataforma é **uma issue e um PR próprios**, com tudo que segue o runtime:

- `.nvmrc`/`engines` e o `node-version` da CI (`harness ci --yes` regera a partir do `.nvmrc`);
- `Dockerfile` e `Dockerfile.dev` (imagem base);
- `@types/node` (costuma ter `ignore` de major "segue o runtime": sai do ignore nesta issue);
- o lockfile gerado com a major do gerenciador que vem com o Node novo (o Node 24 traz o npm 11);
- os pacotes que motivaram a migração.

Os PRs do bot que dependem dela ficam fechados com `ignore` até ela entrar.

## Fila de majors

Se o projeto mantém um épico de majors (overlay em `.harness/deps-policy.md`), a issue entra como sub-issue. Ordem sugerida: primeiro o **baixo risco** (tipos, libs de teste, ícones), depois as **cadeias acopladas** na ordem das dependências, e o **framework** por último.

## Checklist do PR de migração

- [ ] Branch `chore/<nº-issue>` a partir da branch de integração (`/flow:start`)
- [ ] Pacote instalado com o gerenciador e a versão do `packageManager` (lockfile consistente)
- [ ] Código ajustado conforme o guia oficial (para Next.js e NestJS, veja as skills `stack:nextjs` e `stack:nestjs`)
- [ ] Linha(s) de `ignore` do pacote **removida(s)** da config do bot
- [ ] `gates` verde localmente e CI verde (todos os jobs executados, nenhum pulado)
- [ ] Validado em staging quando o risco for médio ou alto
- [ ] `Closes #<issue>` na descrição

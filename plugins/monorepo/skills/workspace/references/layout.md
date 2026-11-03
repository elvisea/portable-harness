# Layout de um monorepo de apps

## Árvore de referência

```
<repo>/
├─ apps/
│  ├─ api/                 # NestJS: Dockerfile, src/, test/
│  └─ web/                 # Next.js: Dockerfile, app/, features/
├─ packages/
│  ├─ shared/              # contratos e código puro comum aos apps — veja monorepo:contracts e o SKILL.md §1
│  └─ <outro>/             # ui, config, utilitários: só quando dois apps precisam
├─ deploy/                 # compose, proxy, scripts que rodam no servidor
├─ docs/adr/               # decisões do projeto
├─ .github/workflows/      # um workflow por app (veja monorepo:deploy)
├─ package.json            # private, packageManager, scripts que chamam o turbo, devDeps de ferramenta
├─ pnpm-workspace.yaml     # packages, catálogo, políticas do pnpm
├─ turbo.json
├─ tsconfig.base.json      # opções comuns; cada workspace estende
└─ biome.json              # um só, com overrides por app (veja monorepo:biome)
```

Pacote novo só quando há **dois consumidores reais** ou uma fronteira que precisa ser imposta (contratos). Um pacote por "camada técnica" (`utils`, `helpers`, `types`) vira depósito; prefira por assunto.

## `package.json` da raiz

```json
{
  "name": "<projeto>",
  "private": true,
  "packageManager": "pnpm@<versão exata>",
  "engines": { "node": ">=<major do .nvmrc>" },
  "scripts": {
    "dev": "turbo run dev",
    "build": "turbo run build",
    "typecheck": "turbo run typecheck",
    "test": "turbo run test",
    "format:check": "biome format .",
    "lint:check": "biome check --error-on-warnings .",
    "check": "biome check --write ."
  },
  "devDependencies": { "turbo": "…", "@biomejs/biome": "…" }
}
```

O `gates` (plugin `flow`) lê os scripts da **raiz**: com eles chamando o turbo, um `gates` cobre todos os workspaces. Script que altera arquivo (`--write`, `--fix`) não serve de gate: por isso `check` fica fora e `format:check`/`lint:check` só verificam. O `lint:check` usa `biome check --error-on-warnings .`, que confere a ordem dos imports como o `biome ci` da CI (o `biome lint` não confere) e reprova em aviso de lint.

## Pacote interno: compilado × fonte

| | Compilado (`tsc` → `dist/`) | Fonte (`exports` aponta para `.ts`) |
| --- | --- | --- |
| Consumidores | qualquer um, inclusive Node sem bundler (NestJS) | só quem transpila (Next com `transpilePackages`, Vite, Vitest) |
| Build | precisa de `build` antes (`dependsOn: ["^build"]`) | nenhum |
| Docker da API | `pnpm deploy` copia o `dist/` pronto | não roda no Node sem loader |
| Dev | `tsc --watch` no `dev` do pacote | instantâneo |

**Padrão:** compilado, quando algum consumidor é Node sem bundler (o caso da API Nest). Pacote usado só pelo front pode ser fonte.

Pacote compilado (CommonJS, que o Nest e o Next consomem sem configuração extra):

```json
{
  "name": "@<escopo>/shared",
  "version": "0.0.0",
  "private": true,
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": { ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" } },
  "files": ["dist"],
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "dev": "tsc -p tsconfig.json --watch --preserveWatchOutput",
    "typecheck": "tsc -p tsconfig.json --noEmit"
  }
}
```

- `types` **antes** de `default` em cada condição do `exports`.
- Subcaminho público (`@escopo/shared/users`) só se declarado no `exports`; o resto é privado. Fábricas de teste: `"./testing": { "types": "./dist/testing/index.d.ts", "default": "./dist/testing/index.js" }`, importadas só por testes.
- `tsconfig` do pacote: `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `declaration: true`, `rootDir: "src"`, `outDir: "dist"`. Sem `"type": "module"` no `package.json`, a saída é CommonJS.
- Pacote-fonte: `"exports": { ".": "./src/index.ts" }` e, no Next, `transpilePackages: ["@escopo/ui"]`.

## TypeScript

- `tsconfig.base.json` na raiz com o comum (`strict`, `target`, `skipLibCheck`). Cada workspace estende e define `module`, `moduleResolution`, `lib`, `jsx` e `types` próprios.
- `typecheck` por workspace (`tsc --noEmit`); no Next, `next typegen && tsc --noEmit` (tipos de rota gerados).
- Versão do TypeScript igual em todos (catálogo). Ferramenta que exige API do compilador (Nest CLI, ts-jest) pode travar a major: registre o motivo no `AGENTS.md` do workspace que trava.

## Erros comuns

| Sintoma | Causa |
| --- | --- |
| `Cannot find module '@escopo/x'` só no Docker ou no CI | dependência não declarada no workspace (funcionava por hoisting) → `workspace-check` (`undeclared-import`) |
| Tipos do pacote desatualizados no app | pacote compilado sem `build` antes; rode `pm exec turbo run build --filter=<app>...` ou use o `dev` em watch |
| `ERR_REQUIRE_ESM` / `ERR_PACKAGE_PATH_NOT_EXPORTED` | `exports` sem a condição certa ou subcaminho não exportado |
| Next: `Module parse failed` em `.ts` de pacote | pacote-fonte sem `transpilePackages` |
| Turbopack: `Symlink … points out of the filesystem root` | `node_modules` por symlink fora da raiz (worktree): instale as dependências de verdade |

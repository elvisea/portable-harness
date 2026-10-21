---
name: scaffold
description: Cria uma feature de ponta a ponta num monorepo — o contrato Zod no pacote compartilhado, o módulo na API NestJS e a feature no front Next.js —, cada parte replicando a referência do projeto (.harness/config.json → stack.reference) e as três ligadas pelo mesmo schema. Orquestra stack:scaffold e monorepo:contracts. Use quando o pedido envolver contrato, API e front juntos: "cria o CRUD de <x> de ponta a ponta", "feature nova <x> na API e no front", "scaffold full-stack de <x>", "módulo de <x> com tela". Um pedido de "scaffold" ou "módulo novo" sem menção ao outro lado é do stack:scaffold. NÃO use para só um dos lados (use stack:scaffold), para só o schema (use monorepo:contracts), para criar um app ou pacote novo (use monorepo:workspace) nem para implementar regra de negócio.
argument-hint: "<nome da feature> [campos do contrato]"
---

# Scaffold full-stack

Gera a **forma** das três partes de uma feature, na ordem em que uma depende da outra. Não inventa campo, regra nem texto: o que não foi informado vira `TODO`.

## Configuração

Tipos de referência em `.harness/config.json`, com caminhos a partir da raiz do monorepo:

```json
{
  "stack": {
    "reference": {
      "contract": "packages/shared/src/<domínio-exemplar>",
      "nest-module": "apps/api/src/modules/<módulo-exemplar>",
      "next-feature": "apps/web/features/<feature-exemplar>"
    }
  }
}
```

Sem alguma das três: pergunte qual pasta serve de referência e sugira gravar. Projeto sem nenhuma (o primeiro módulo): a forma vem de `monorepo:contracts`, `stack:nestjs` e `stack:nextjs` → `references/architecture.md`, e o resultado vira a referência.

## Workflow

1. **Entradas.** Confirme com o usuário:
   - nome (singular, plural, PascalCase, kebab-case) e rota da API;
   - **campos do contrato** (nome, tipo, obrigatório, limites). É a única etapa em que campo entra: sem lista, o schema sai com `// TODO: campos` e os passos seguintes seguem só com a forma;
   - operações (criar, listar, detalhe, editar, remover) e telas do front;
   - fonte de dados (model do ORM já existe? quem cria a migration?).
2. **Contrato** (`monorepo:contracts`): leia a referência `contract` e o `SKILL.md` do `monorepo:contracts`, e crie `<domínio>.schema.ts` com os schemas de entrada, query e resposta e os tipos; exporte no `index.ts`. Compile o pacote: `pm exec turbo run build --filter=<pacote>`.
3. **API** (`stack:scaffold`, tipo `nest-module`): abra o `SKILL.md` do `stack:scaffold` e siga-o com a referência `nest-module`, com uma diferença: **os DTOs são `createZodDto(<schema do contrato>)`**, não classes com `class-validator`. Respostas com `@ZodResponse`. Registro no módulo raiz como a referência faz.
4. **Front** (`stack:scaffold`, tipo `next-feature`): siga o `stack:scaffold` com a referência `next-feature`. O `validations.ts` reexporta ou estende o schema do contrato; o repository valida a resposta com o schema de resposta; tipos vêm do contrato.
5. **Instruções por pasta.** Este passo substitui o passo 5 do `stack:scaffold` nos passos 3 e 4. O módulo da API ganha o par `AGENTS.md` + `CLAUDE.md` daquele passo. A feature do front ganha só um `CLAUDE.md` que importa o `AGENTS.md` do módulo da API pelo caminho relativo real (ex.: de `apps/web/features/<feature>/`, `@../../../api/src/<módulo>/AGENTS.md`; com `apps/web/src/features/`, um `../` a mais). Assim, quem mexe só na tela também carrega as regras do módulo. O front só ganha o par quando tiver regra própria. Uma linha no índice da raiz cobre as duas pastas: ``| `apps/api/src/<módulo>/` | <o que tem lá> (tela em `apps/web/features/<feature>/`) |``.
6. **Dependências:** o `package.json` da API e do front declara o pacote (`workspace:*`) se ainda não declarava; `pm install` na raiz.
7. **Validar:**
   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/scripts/workspace-check.mjs"
   gates
   ```
   Se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use `workspace-check` do PATH ou o caminho absoluto desta skill + `../../scripts/workspace-check.mjs`. O esqueleto compila nos dois apps, passa no lint (inclusive as fronteiras de camadas) e nos testes que a referência tem.
8. **Resumo e commits:** arquivos por parte (com os `AGENTS.md`/`CLAUDE.md` da pasta), pontos de registro alterados, a linha no índice da raiz, TODOs. Commits pelo `/flow:commit`, que agrupa por escopo (contrato, API, front), ou um só se o projeto preferir feature inteira por commit (`.harness/scopes.md`).

## Regras

- **Ordem fixa:** contrato → API → front. A API e o front importam o contrato; gerar fora de ordem deixa tipos `any` provisórios que ficam para sempre.
- Nada de redeclarar no front ou na API um campo que existe no contrato.
- Não toque em schema do banco nem em migration: o model é pré-condição (passo 1) ou tarefa à parte.
- Divergência da referência que não seja nome ou TODO precisa de motivo no resumo.
- Pasta destino já existe em qualquer das três partes: pare e pergunte antes de gerar as outras.

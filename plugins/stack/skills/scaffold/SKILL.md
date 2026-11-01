---
name: scaffold
description: Gera o esqueleto de um módulo ou feature nova replicando um módulo de referência do próprio projeto (ex.: módulo NestJS, feature Next.js) — mesmos arquivos, camadas, testes e registro no módulo raiz ou nas rotas, além do AGENTS.md + CLAUDE.md da pasta e da linha no índice da raiz — lido de .harness/config.json → stack.reference. Usa o script de scaffold do projeto quando existir. Não inventa padrões nem lógica; no NestJS gera um controller, um service e um docs por caso de uso (stack:nestjs) e pergunta antes de copiar referência fora desse padrão sem ADR. Use quando pedirem "cria um módulo novo", "scaffold de <x>", "gera a estrutura da feature <y>" ou "novo CRUD a partir do model". NÃO use para implementar regra de negócio, alterar o schema do banco ou ajustar uma feature que já existe.
argument-hint: "<tipo de referência, ex.: nest-module | next-feature> <nome> [opções]"
---

# Scaffold a partir da referência

O padrão é **o do projeto**, materializado num módulo de referência. Esta skill copia a **forma** da referência para um novo nome; não copia conteúdo, não inventa camada e não implementa lógica.

## Configuração

`.harness/config.json`:

```json
{
  "stack": {
    "reference": {
      "nest-module": "src/modules/<modulo-exemplar>",
      "next-feature": "features/<feature-exemplar>"
    },
    "scaffold": {
      "nest-module": "node scripts/scaffold-module.mjs {Model} {plural} {singular} \"{Tag}\""
    }
  }
}
```

- `stack.reference.<tipo>`: pasta do módulo exemplar. Os tipos são livres; use os do projeto.
- `stack.scaffold.<tipo>` (opcional): comando do gerador próprio do projeto.
- Sem `stack.reference`: **pergunte** qual módulo serve de referência e sugira gravar no config. Não escolha sozinho um módulo "parecido".

## Workflow

1. **Entradas.** Confirme com o usuário: tipo, nome (e variações: singular, plural, PascalCase, kebab-case), rota ou tag de API, fonte de dados (model Prisma, arquivo de conteúdo). Pré-condições do projeto (model já existe e `prisma generate` rodou, pasta destino não existe) vêm do `AGENTS.md` ou do README da referência.
2. **Gerador do projeto primeiro.** Se houver `stack.scaffold.<tipo>`, ou um script óbvio (`scripts/scaffold*.{mjs,js,ts}`, `plop`, `hygen`, schematics do Nest próprios do projeto), use-o e pule para o passo 5: o par de instruções da pasta é feito mesmo quando o gerador criou o resto. Leia o script antes para saber o que ele já faz.
3. **Leia a referência inteira:** árvore (`find <ref> -type f | sort`), cada arquivo e os READMEs das subpastas. Anote:
   - convenções de nome de arquivo e de classe;
   - o que é estrutural (decorators, DI, imports de base, exports) e o que é conteúdo do domínio (campos, regras, textos);
   - testes ao lado de cada arquivo e o que eles cobrem;
   - onde a referência é **registrada** fora da própria pasta: módulo raiz (`app.module.ts`), rotas (`app/<rota>/page.tsx`, `routes.ts`), sitemap, menu, barrel `index.ts`, Swagger, permissões, DI tokens.
4. **Gere** na mesma estrutura, trocando só os nomes:
   - estrutura idêntica; o conteúdo de domínio vira `// TODO: <o que falta>`. **Nunca** infira campos de DTO, response ou formulário;
   - NestJS: um trio controller/service/docs **por caso de uso** pedido (um CRUD vira `create-`, `list-`, `get-`, `update-` e `delete-<recurso>`), cada um com `handle()`/`execute()`/`applyDecorators` e spec de controller e de service, como em `stack:nestjs` → `references/architecture.md` §2;
   - Next.js com `components.json`: a view e os componentes gerados usam os componentes do shadcn/ui (`stack:nextjs` → `references/architecture.md` §5), nunca `<button>`, `<select>` ou `<input>` crus;
   - Next.js: a view gerada monta a página pelo template do projeto (`components/templates`, ex.: `PageTemplate` com a largura do fluxo) e os componentes da feature vão para `features/<f>/components/{atoms,molecules,organisms}`; sem `<main>`, container ou `max-w-*` na view. Projeto sem template: avise e siga a referência, sem criar o template no scaffold;
   - teste para cada arquivo que a referência testa, com o mínimo que compila e falha de forma útil, ou o mesmo esqueleto da referência;
   - registre nos mesmos pontos em que a referência é registrada, mantendo a ordem usada no arquivo (ex.: alfabética);
   - não adicione dependência nova.
5. **Instruções da pasta.** Todo módulo ou feature nova nasce com o par de arquivos, mesmo que a referência não tenha (no `monorepo:scaffold`, vale o passo 5 dele):
   - `<pasta>/AGENTS.md` copiado de [templates/instructions/AGENTS.module.md](../../templates/instructions/AGENTS.module.md). Troque `{{title}}` pelo nome do módulo e o `- …` de "Arquitetura" por uma linha com o que ele faz e a referência de onde veio. "Gotchas conhecidos" fica com `- …` até aparecer o primeiro;
   - `<pasta>/CLAUDE.md` com a linha `@AGENTS.md` ([template](../../templates/instructions/CLAUDE.module.md)). Sem ele, o Claude Code não lê o `AGENTS.md` da pasta, porque a raiz já tem `CLAUDE.md`;
   - uma linha na tabela "Instruções por pasta" do `AGENTS.md` da raiz: ``| `<pasta>/` | <o que tem lá> |``. Se a raiz ainda não tiver a seção, crie-a antes de "Gotchas conhecidos" (ou antes do bloco do harness, sem esse título), com uma frase dizendo que cada pasta da tabela tem o seu `AGENTS.md` e a tabela `| Pasta | Conteúdo |`.
6. **Valide** com `gates` (plugin `flow`). O esqueleto tem que compilar e passar no lint, incluindo regras de fronteira entre camadas. Teste pendente: marque como `todo`/`skip` só se a referência fizer o mesmo; senão, o teste tem que passar.
7. **Resuma:** arquivos criados (com o `AGENTS.md` e o `CLAUDE.md` da pasta), pontos de registro alterados, a linha no índice da raiz e os TODOs deixados. Commit pelo fluxo do projeto (`/flow:commit`), por exemplo `chore(scaffold): módulo <nome>`.

## Regras

- Diferença entre o gerado e a referência que não seja nome ou TODO precisa de motivo explícito.
- Não toque em `prisma/schema.prisma`, migrations, nem em conteúdo publicado.
- Não preencha com texto de exemplo que possa ir para produção: dado real ou `TODO` explícito.
- Se a referência tiver um padrão que parece errado, siga-o e aponte no resumo; não "melhore" no scaffold. As exceções são as regras abaixo.
- Exceção: referência Nest com um controller e um service por módulo (fora do padrão do `stack:nestjs`) e sem ADR em `docs/adr/` que a autorize. Pare e pergunte se gera por caso de uso (o padrão) ou como a referência; se ficar a referência, sugira registrar o ADR (`sdd:adr`).
- Exceção: referência Next sem os níveis atômicos (`features/<f>/components/{atoms,molecules,organisms}`, `components/templates`) e sem ADR em `docs/adr/` que a autorize (variante "pastas por área", `stack:nextjs` → `references/architecture.md` §11). Pare e pergunte se gera por nível (o padrão) ou como a referência; se ficar a referência, sugira registrar o ADR (`sdd:adr`).
- Exceção: referência Next com `<main>` ou largura fora de `components/templates`. Pare e pergunte sempre, mesmo com aquele ADR: a regra de templates e larguras (§5) vale em qualquer variante.
- Projeto Next sem `components/templates`: crie o template conforme o §5 antes da view, ou pergunte.
- Pasta destino já existe: pare e pergunte.
- Regra ou gotcha que só vale para o módulo novo vai no `AGENTS.md` dele, nunca no da raiz.

## Exemplos de referência

- **NestJS:** módulo com `controllers/<acao>-<recurso>.controller.ts` (`handle()`), `services/<acao>-<recurso>.service.ts` (`execute()`), `docs/<acao>-<recurso>.docs.ts` (`applyDecorators`) + `docs/index.ts`, uma spec por controller e por service, `dtos/`, `repositories/` (`<entidade>.repository.interface.ts`, `<entidade>.repository.ts`, `<entidade>.select.ts` e `<entidade>-prisma.builder.ts` com spec quando há filtro, escopo, soft delete ou input com `connect`), `mappers/`, `testing/`, `utils/`, `README.md` por pasta (lista dos arquivos) e, quando há rota fixa e rota `/:id` no mesmo prefixo, `<domínio>.module.spec.ts` travando a ordem com `shadowedRoutes` (copie `templates/nest/route-order.ts` e a spec ao lado, sem o `.txt` que ela tem em modo sync, para `src/common/testing/` se o projeto ainda não tiver); registro no `app.module.ts`. Projeto sem nenhum módulo nesse padrão (o primeiro): a forma vem de `stack:nestjs` → `references/architecture.md`, e o módulo gerado vira a referência.
- **Next.js:** feature com `repository/`, `domain/` (se a referência tiver), `components/{atoms,molecules,organisms}`, `routes.ts` e, por fluxo, `validations.ts`, `view-model/get-*-view-model.ts` (ou `use-*`) e `view/` montada por um template de `components/templates`, com testes ao lado; rota fina em `app/<rota>/page.tsx`, entrada no `app/sitemap.ts`. Projeto sem feature nesse padrão (o primeiro): a forma vem de `stack:nextjs` → `references/architecture.md`, e a feature gerada vira a referência.

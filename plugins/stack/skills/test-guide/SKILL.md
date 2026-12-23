---
name: test-guide
description: Gera ou atualiza o .harness/testing.md do projeto, o guia de testes tirado do código real — runner e comandos, onde ficam e como se chamam os testes, o que testar em cada tipo de artefato (service, controller, repository, view-model, componente, rota, job), padrões de mock e fixture já usados, setup e limpeza, sistemas externos (banco, e-mail, storage, APIs) e armadilhas. Use quando pedirem "gera o guia de testes", "atualiza o testing.md", "documenta como testamos aqui", ao adotar o harness num projeto com testes, ou depois de mudar runner, setup ou padrão de mock. NÃO use para escrever os testes de uma feature (siga o .harness/testing.md no sdd:implement ou no /flow:ship), para rodar testes (use /flow:gates), para depurar teste que falha (use flow:debug), para as regras de teste por camada do framework (use stack:nestjs ou stack:nextjs), para revisar um diff (use /flow:review) nem para medir cobertura.
argument-hint: "[--atualizar] [pasta do pacote; padrão: a raiz ou o app do monorepo]"
---

# Guia de testes do projeto

Produz **um** arquivo, `.harness/testing.md`, que é do projeto: o `sdd:implement`, o `/flow:review` e quem escreve teste à mão leem dele o que testar, em que camada e como montar o teste **neste** código. Com o teste primeiro do `sdd:implement`, é ele que evita o agente inventar um padrão de mock que o projeto não usa.

**Só escreve `.harness/testing.md`.** Não cria, altera nem apaga teste e não instala nada. O arquivo vai num commit `docs(…)` pelo `/flow:commit`, com o OK do usuário.

## Regras

- **Tudo sai do código.** Cada padrão citado tem um exemplo real com caminho (`src/modules/orders/services/create-order.service.spec.ts`). Nada de padrão genérico que o projeto não usa. Recomendação nova vai marcada como **Proposta** e só entra com o OK do usuário.
- **Filtros, em ordem:** `AGENTS.md` e `.harness/review.md` do projeto; o padrão de testes do harness (`stack:nestjs` → `references/architecture.md` §8, `stack:nextjs` → `references/architecture.md` §9); os princípios de [references/fundamentals.md](references/fundamentals.md); em projeto com feature de IA (`ai`, `@ai-sdk/*`, `@nestjs/ai` ou SDK de provedor no `package.json`), [references/ai-testing.md](references/ai-testing.md). O guia registra o que o projeto faz; divergência do padrão do harness vira linha em "A decidir", não correção silenciosa. Contradição entre fontes vira pergunta ao usuário.
- **Versão importa:** leia as versões instaladas (`package.json` e `node_modules/<pacote>/package.json`) e não recomende API de versão mais nova.
- Em monorepo, um arquivo só, na raiz, com uma seção por app quando os runners ou os padrões diferem.

## Passos

1. **Contexto:** `package.json` (scripts `test*`, runner e versões), config do runner (`vitest.config.*`, `jest.config.*` ou `jest` no `package.json`, `playwright.config.*`), `tsconfig` (aliases), `AGENTS.md`, `.harness/review.md`, `.harness/config.json` (`gates`, `ci.services`), o workflow de CI (como roda os testes: banco, serviços, variáveis) e o `.harness/testing.md` atual. Com `--atualizar`, preserve o que continua certo e as decisões registradas pelo time.
2. **Inventário:** `git ls-files` filtrando `*.spec.ts`, `*.test.ts(x)`, `*.e2e-spec.ts`; conte por pasta e por tipo de artefato. Leia de 3 a 6 testes representativos por tipo (os mais recentes pelo `git log` e os mais completos), não pelo nome.
3. **Artefatos do código:** agrupe por convenção (NestJS: `*.controller.ts`, `*.service.ts`, `*.repository.ts`, `*-prisma.builder.ts`, `*.mapper.ts`, `*.guard.ts`, `*.processor.ts`; Next.js: `page.tsx`, `route.ts`, `view-model/`, `repository/`, `view/`, hooks `use-*.ts`). Para cada tipo: quantos existem, quantos têm teste, a camada dominante e as exceções.
4. **Padrões reais:** como os testes montam a unidade (`new` direto, `Test.createTestingModule`, `render` com providers), fábricas e fixtures (`testing/`, `__fixtures__`, builders), mocks (`vi.fn`, `jest.fn`, MSW, fake timers, repository mockado ou banco real), setup global, limpeza (`afterEach`, `app.close()`), helpers e a asserção de erro no padrão do projeto.
5. **Sistemas externos:** banco, e-mail, storage, filas, APIs de terceiros, provedor de IA, navegador. Para cada um, o que os testes fazem hoje (real em container, fake, mock) e como a CI provê.
6. **Armadilhas:** o que o histórico mostra (`git log --oneline -- '*.spec.ts' '*.test.ts*'` com `fix(` ou `test(`), `passWithNoTests`, fuso horário, dependência de ordem, `jsdom` × `node`, módulo que lê env no import.
7. **Perguntas** (só o que o código não responde), de uma vez: camadas que o time quer cobrir, estratégia para sistema externo sem padrão claro, convenções não escritas. Sem resposta, registre como "a decidir", sem inventar.
8. **Escreva** `.harness/testing.md` no formato de [references/template.md](references/template.md). "Não faça" e "Checklist ao implementar" saem dos padrões e armadilhas levantados nos passos 4 a 6; proposta aceita entra em "O que testar" ou "Montagem", e a pendente fica em "A decidir". Mostre o resumo e o diff e espere o OK antes de dar o arquivo como pronto.

## Saída no chat

Resumo curto: runner e comandos, contagem de testes por tipo, cobertura por tipo de artefato (com e sem teste), propostas, perguntas em aberto e o caminho do arquivo.

## Proibido

- Escrever ou mudar teste, config do runner ou `package.json`.
- Citar padrão sem caminho real, ou caminho que não existe.
- Ler ou citar `.env*`; variável de teste vem do `.env.example` ou da config da CI.

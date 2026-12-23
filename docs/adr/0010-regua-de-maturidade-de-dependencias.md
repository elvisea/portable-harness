# 0010. Régua de maturidade em quatro anéis para adotar dependência nova

- **Status:** aceita
- **Data:** 2026-11-27
- **Relacionada a:** #298 (épico #290); `qa:deps-update` → [references/adoption.md](../../plugins/qa/skills/deps-update/references/adoption.md) e [references/policy.md](../../plugins/qa/skills/deps-update/references/policy.md) (regra 3); `stack:nestjs` → [references/packages.md](../../plugins/stack/skills/nestjs/references/packages.md); checklist do [`/flow:review`](../../plugins/flow/commands/review.md); `sdd:spec` § 8

## Contexto

A política de dependências cobria só a **atualização** do que já está instalado. Não havia régua para **adotar** um pacote novo. A diretiva "framework primeiro" (#289) manda usar a solução oficial do NestJS, mas parte das soluções oficiais é recente e pré-1.0. Em 27/11/2026, no registro npm: `@nestjs/ai` 0.0.2 (primeira release em 05/11/2026), `@nestjs/resilience` 0.0.3 (25/09/2026), `@nestjs/workflows` 0.0.5 (01/10/2026) e `@nestjs/mcp` 0.0.5 (04/11/2026). Sem régua, cada agente escolhia sozinho entre o pacote oficial imaturo, uma biblioteca madura e o código próprio.

Pesaram:

- **Diretriz do dono:** limites conservadores; aderir sempre a implementações já bem testadas e recomendadas.
- **Semver 0.x:** antes da 1.0, qualquer release pode quebrar a API. O grupo `patch-minor` do bot mesclaria essa quebra na triagem.
- **Incidente de origem (#289, CSRF):** a solução foi escolhida sem ler a doc atual. O padrão do Nest ≥ 12.1 é o `app.enableCsrfProtection()` embutido; `csrf-csrf` e `@fastify/csrf-protection` são só a alternativa com token. A régua tem de partir da doc oficial e de dados do registro, não da memória.
- **Downloads** não separam bem: pacote oficial novo sempre começa com poucos.

## Opções consideradas

1. **Sem régua: "use a solução oficial".** Simples, mas põe em produção pacote 0.0.x com semanas de vida, e a minor do bot quebra a API sem aviso.
2. **Corte só por versão (≥ 1.0).** Fácil de conferir, mas deixa passar pacote ≥ 1.0 abandonado, de um mantenedor só ou recém-publicado.
3. **Corte por downloads.** Penaliza o pacote oficial novo e favorece o popular abandonado.
4. **Mantenedores como sinal, não como exigência** (como os downloads). Deixaria em Adotar uma biblioteca ≥ 1.0 mantida por uma pessoa só, que pode parar sem aviso. Descartada: a #298 já punha "um mantenedor só" em Avaliar, e a diretriz é de limites conservadores.
5. **Anéis com "oficial ou indicado pela doc" como critério de Adotar.** Empurra para a solução oficial, mas deixa toda biblioteca madura comum (validação, datas) fora de Adotar, e o review passaria a acusar quase toda dependência nova.
6. **Quatro anéis só de maturidade** (inspirados no radar de tecnologia da Thoughtworks, nos níveis de maturidade da CNCF, no OpenSSF Scorecard e no semver 0.x), com a tabela da stack datada e o detalhe de cada decisão no ADR do projeto.

## Decisão

Opção **6**, decidida pelo dono em 27/11/2026:

- **Na #298:** os quatro anéis; os limites conservadores (≥ 1.0, primeira release há ≥ 6 meses, release nos últimos 6 meses); a diretriz de preferir sempre o já bem testado e recomendado; Experimentar fora do padrão, com as salvaguardas; o `ignore` de minor para 0.x.
- **Na revisão do PR #300:** o anel mede só maturidade, e ser oficial pesa só na ordem de decisão (proposta da revisão, aceita pelo dono); e Adotar **exige** organização por trás ou mais de um mantenedor ativo, como exigência e não como sinal (decisão do dono a partir da recomendação do orquestrador, coerente com "um mantenedor só" em Avaliar na #298 e com os limites conservadores).
- **Na revisão do PR #301** (decidido pelo dono em 27/11/2026): dependência obrigatória de pacote oficial em Adotar herda o anel dele (regra abaixo). Motivo: o cache da doc do Nest (`@nestjs/cache-manager`, em Adotar) exige os peers `cache-manager` e `keyv`, que pela avaliação própria cairiam em Avaliar (um mantenedor só); sem a herança, a solução oficial de cache exigiria ADR em todo projeto.
- **Na revisão do PR da #294** (esclarecimento, no sentido conservador): os 6 meses de Adotar contam da primeira release **estável (≥ 1.0)**, não da primeira publicação, e sucessor publicado com outro nome conta do zero. Motivo: o SDK oficial do MCP v2 (`@modelcontextprotocol/server` e irmãos) foi publicado em alfa em 01/04/2026, mas a 2.0.0 estável só saiu em 27/07/2026; ele fica em Experimentar até 27/01/2027.

- **O anel mede só maturidade.** "Oficial ou indicado pela doc" não é critério de anel: pesa só na ordem de decisão. Assim uma biblioteca madura comum (validação, datas) cai em Adotar, e o review não acusa toda dependência que não é do framework. (A #298 punha "oficial" no critério de Adotar; mudou na revisão do PR #300.)
- **Adotar:** ≥ 1.0; primeira release estável (≥ 1.0) há ≥ 6 meses (esclarecido na revisão do PR da #294); release nos últimos 6 meses; peer deps compatíveis; nenhum advisory alto ou crítico aberto; organização por trás ou mais de um mantenedor ativo (exigência, não sinal). Código próprio no lugar dele exige ADR do projeto.
- **Experimentar** (não é padrão, mesmo oficial): mantido como em Adotar, mas 0.x ou com menos de 6 meses. O padrão é a alternativa madura. Usar exige ADR do projeto, versão exata, uso isolado num módulo e testes do comportamento usado, e só em feature nova.
- **Avaliar:** sem release estável, um mantenedor só, peer incompatível ou adoção irrisória. Só em teste numa branch; bloqueado em produção até subir de anel, salvo exceção explícita do dono do projeto registrada em ADR.
- **Evitar:** abandonado, advisory sem correção, deprecated ou substituído por sucessor mantido. Uso existente vira issue de migração.
- O anel mais baixo que o pacote atinge vence. Downloads são sinal, não corte. Recurso novo dentro de pacote em Adotar herda o anel do pacote.
- **Herança da dependência obrigatória** (PR #301): pacote que a doc oficial manda instalar junto com um pacote oficial em Adotar (peer ou dependência obrigatória) herda o anel dele, desde que tenha release nos últimos 6 meses e nenhum advisory alto ou crítico aberto; falhou numa das duas, vale a avaliação própria. Usado sozinho, fora do par, fica com o próprio anel.
- **Ordem de decisão:** doc oficial → solução oficial (do framework ou indicada pela doc) em Adotar → biblioteca madura em Adotar → código próprio com ADR. Camada própria nunca é o plano B quando há biblioteca madura.
- **Atualização de 0.x em Experimentar:** a minor (e, em 0.0.x, o patch) sai do grupo do bot com `ignore` (regra 7: com issue e dono) e sobe à mão, como uma major. Isso ajusta a regra 3 da política. Para isso, `deps.ignoreMajors` ganha o campo opcional `updateTypes` (`major`, `minor`, `patch`; padrão `["major"]`), que o `harness deps` leva ao Dependabot e ao Renovate. Campo opcional novo: a config existente continua válida. Valor inválido gera aviso no `harness deps` e é ignorado; entradas repetidas do mesmo pacote somam os tipos. Os tipos são os do semver estrito: tanto o Dependabot (`version-update:semver-minor`) quanto o Renovate classificam 0.3 → 0.4 como `minor` e 0.0.2 → 0.0.3 como `patch` (a doc do Renovate trata "pode quebrar" à parte, como `isBreaking`, sem mudar o `updateType`, e recomenda regra própria para 0.x). Por isso o `ignore` lista os tipos explicitamente, em vez de contar com o bot tratar 0.x como major.
- **Onde fica:** critérios em `qa:deps-update` → `references/adoption.md` (valem para qualquer stack); tabela do NestJS com anel e data em `stack:nestjs` → `references/packages.md`, reavaliada a cada release do plugin `stack`; decisão do projeto no ADR dele; `sdd:spec` § 8 registra o anel do pacote novo; o `/flow:review` dá **Aviso** para pacote fora de Adotar sem ADR, pacote em Experimentar sem versão exata ou sem `ignore` de minor, e camada própria onde há pacote em Adotar.
- **Convenção `experimental-deps-guarded`** no `harness doctor`: pacote da lista Experimentar sem versão exata (sem `^`, `~` nem range) ou sem o `ignore` de minor (e de patch em 0.0.x). Varre o `package.json` da raiz, de `apps/*`, de `packages/*` e dos workspaces declarados, só em `dependencies` e `devDependencies`: `peerDependencies` e `optionalDependencies` ficam fora da checagem. A lista (`EXPERIMENTAL_DEPS` em `cli/lib/conventions.mjs`) é conferida contra a tabela do `stack:nestjs` pelo `tests/repo.test.mjs`. O ADR do projeto não é conferido: achar e ler ADR não é checagem barata.
- **`pm view`** (plugin `flow`): metadados do registro pelo gerenciador do projeto (`npm view`, `pnpm view`, `yarn npm info` no yarn ≥ 2, `yarn info` no yarn 1, `bun pm view`), para a régua conferir um pacote sem chamar o gerenciador direto. O yarn 1 mostra um campo por vez; com mais de um, o `pm view` usa o `npm view`, com aviso.

Tabela inicial (27/11/2026): Adotar `@nestjs/config`, `@nestjs/throttler`, `@nestjs/schedule`, `app.enableCsrfProtection()` do `@nestjs/core` ≥ 12.1, `ai` (AI SDK) e `@fastify/csrf-protection`; Experimentar `@nestjs/ai`, `@nestjs/resilience`, `@nestjs/workflows` e `@nestjs/mcp`; Avaliar `csrf-csrf` (um mantenedor só). A proteção CSRF embutida cobre os navegadores atuais; token só para caso real de navegador antigo, por exceção do dono com ADR (no Fastify, com o `@fastify/csrf-protection`). Efeito em IA: enquanto o `@nestjs/ai` estiver em Experimentar, o padrão é o AI SDK `ai` direto.

## Consequências

- **Melhora:** a escolha entre oficial imaturo, biblioteca madura e código próprio deixa de depender do agente; a minor quebradiça de 0.x não entra mais pelo grupo do bot; a decisão fica datada e com números.
- **Piora:** a tabela envelhece. Um pacote pode chegar a Adotar e o harness ainda tratá-lo como Experimentar até a próxima release do `stack`. A lista da convenção tem de andar junto com a tabela (o teste do repo pega a divergência).
- **Biblioteca madura de um mantenedor só** (o caso do `csrf-csrf`) fica em Avaliar, por mais usada que seja, e só entra num projeto com ADR dele.
- **Herança da dependência obrigatória** (PR #301): a solução oficial completa entra sem ADR, mas o pacote herdado de um mantenedor só (`cache-manager`, `keyv`) passa a depender da saúde dele sem a exigência de organização; a reavaliação da tabela confere as duas condições (release em 6 meses, sem advisory) a cada release do `stack`.
- **Passa a exigir:** ADR do projeto para usar pacote em Experimentar, para levar pacote em Avaliar à produção ou para fazer à mão o que um pacote em Adotar resolve; `ignore` com `updateTypes` e atualização manual para 0.x em Experimentar.
- **Migração:** projeto que já usa pacote em Experimentar registra um ADR (ou abre a issue de migração para a alternativa madura), fixa a versão exata e põe o `ignore` de minor no bot. Código existente não é migrado à força.

## Evidência

No harness:

```bash
grep -n "## Os quatro anéis" plugins/qa/skills/deps-update/references/adoption.md
grep -n "Exceção: pacote 0.x no anel Experimentar" plugins/qa/skills/deps-update/references/policy.md
grep -n "avaliação de 27/11/2026" plugins/stack/skills/nestjs/references/packages.md
grep -n "anel de maturidade" plugins/flow/commands/review.md plugins/sdd/skills/spec/references/spec.md
node --test --test-name-pattern "#298" tests/harness.test.mjs tests/repo.test.mjs tests/flow.test.mjs
```

Resultado em 2026-11-27: as quatro referências trazem a régua, a exceção da regra 3, a tabela datada e os itens de review e spec; os testes do `updateTypes` (Dependabot, Renovate e aviso de valor inválido), da convenção `experimental-deps-guarded` (com `packages/*`, workspaces e entradas repetidas), da lista contra a tabela e do `pm view` passam. Os evals de disparo `deps-update-01-pos` e `deps-update-02-neg` deram 1,00 (3 execuções cada).

Dados do registro (só leitura) que sustentam a tabela, para repetir na reavaliação:

```bash
pm view @nestjs/ai version time peerDependencies maintainers --json
```

Num projeto consumidor:

```bash
harness doctor        # sem o aviso experimental-deps-guarded
grep -n "semver-minor" .github/dependabot.yml   # o ignore de minor dos pacotes 0.x em Experimentar
```

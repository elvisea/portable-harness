# Régua de maturidade para adotar dependência nova

A [política](policy.md) cuida do que já está instalado. Esta régua decide se um pacote **entra**. Vale para qualquer stack. A tabela com o anel de cada pacote de um framework fica na skill da stack (no NestJS: `stack:nestjs` → `references/packages.md`; na base de UI do Next com shadcn: `stack:nextjs` → `references/packages.md`, com o ADR modelo das dependências do shadcn fora de Adotar). A decisão de cada projeto fica num ADR dele (`docs/adr/`).

**Diretriz:** limites conservadores. O padrão é a implementação já bem testada e recomendada. Pacote novo, mesmo oficial, espera amadurecer.

Inspirada no radar de tecnologia da Thoughtworks, nos níveis de maturidade da CNCF, no OpenSSF Scorecard e no semver 0.x. Decisão e alternativas descartadas no ADR 0010 do harness.

## Os quatro anéis

| Anel | Critérios | O que permite |
| --- | --- | --- |
| **Adotar** | **Todos:** versão ≥ 1.0; primeira release **estável (≥ 1.0)** há **≥ 6 meses**; release nos **últimos 6 meses**; peer deps compatíveis com o projeto; nenhum advisory alto ou crítico aberto; organização por trás ou mais de um mantenedor ativo | Pode entrar. Fazer à mão o que ele resolve exige ADR do projeto. |
| **Experimentar** | Mantido como em Adotar (organização ou mais de um mantenedor, peer compatível, sem advisory), mas **0.x** ou com **menos de 6 meses** desde a primeira release estável (≥ 1.0) | **Não é padrão**, mesmo oficial. O padrão é a alternativa madura (anel Adotar). Usar este pacote exige as salvaguardas abaixo, e só em feature nova. |
| **Avaliar** | **Qualquer um:** sem release estável; um mantenedor só; peer incompatível com o projeto; adoção irrisória | Só em teste rápido numa branch. **Bloqueado em produção** até subir de anel, salvo exceção explícita do dono do projeto registrada em ADR. |
| **Evitar** | **Qualquer um:** abandonado (sem release há mais de 12 meses e issues sem resposta); advisory alto ou crítico sem correção; deprecated ou substituído por sucessor mantido | Não adotar. Uso existente vira issue de migração. |

- **O anel mede só maturidade.** Ser oficial ou indicado pela doc não muda o anel: entra na [ordem de decisão](#ordem-de-decisão), que escolhe entre pacotes do mesmo anel. Assim uma biblioteca madura comum (validação, datas) fica em Adotar sem ser oficial de nada.
- **O anel mais baixo vence.** Confira de baixo para cima: Evitar, Avaliar, Experimentar e só então Adotar. Um pacote ≥ 1.0 com um mantenedor só fica em Avaliar, mesmo citado pela doc oficial.
- **Um mantenedor só:** uma pessoa concentra a publicação no registro (`maintainers`) e quase todos os commits do repositório. Conta de organização ou de equipe (como a do framework) vale como organização por trás. É exigência de Adotar, não sinal como os downloads: biblioteca madura de um mantenedor só fica em Avaliar e só entra num projeto com ADR dele.
- **Downloads são sinal, não corte.** Pacote oficial novo sempre começa com poucos. "Adoção irrisória" é para pacote sem dono reconhecido, nunca o único critério contra um oficial.
- **Recurso novo dentro de pacote em Adotar** (uma API que entrou numa minor recente) herda o anel do pacote, porque o semver dele cobre a API. Registre a versão mínima ("`@nestjs/core` ≥ 12.1") e leia as limitações que a doc lista.
- **Dependência obrigatória de pacote oficial em Adotar** (peer ou dependência que a doc oficial manda instalar junto) herda o anel desse pacote, desde que tenha release nos últimos 6 meses e nenhum advisory alto ou crítico aberto; falhou numa das duas, vale a avaliação própria dela. É a mesma lógica do recurso novo acima. Usada sozinha, fora do par, fica com o próprio anel. Exemplo: `cache-manager` e `keyv` com o `@nestjs/cache-manager`.
- **Os 6 meses contam da primeira release estável (≥ 1.0)** do pacote, não da primeira publicação: alfa, beta e 0.x não contam. Exemplo: o `@modelcontextprotocol/server` foi publicado em alfa em 01/04/2026 e teve a 2.0.0 em 27/07/2026, então fica em Experimentar até 27/01/2027.
- **Major recente** de um pacote em Adotar não muda o anel; a migração segue o [major-migration.md](major-migration.md). Sucessor publicado com outro nome (o SDK dividido em pacotes novos) é pacote novo: conta os 6 meses da primeira release estável dele.

## Ordem de decisão

1. **Doc oficial do framework primeiro** (pelo Context7 quando disponível). Se a solução oficial (do framework ou indicada pela doc) está em Adotar, use-a.
2. Se a solução oficial está em Experimentar ou abaixo, ou não existe, use a **biblioteca madura** (anel Adotar) que resolve o mesmo problema. Exemplo: IA no NestJS com o AI SDK (`ai`) direto enquanto o `@nestjs/ai` está em Experimentar. Usar o pacote em Experimentar só com o ADR e as salvaguardas abaixo.
3. **Código próprio** só quando nada acima serve, com ADR do projeto. Uma camada própria **nunca** é o plano B quando existe biblioteca madura.

## Salvaguardas do anel Experimentar

Todas, antes do primeiro uso:

1. **ADR do projeto** dizendo por que a alternativa madura não serve, o que se ganha e o plano de saída (o que fazer se o pacote mudar a API ou parar).
2. **Versão exata** no `package.json` (`"0.0.5"`, sem `^` nem `~`).
3. **Uso isolado num módulo**: o resto do código fala com uma interface do projeto, não com o pacote.
4. **Testes do comportamento usado**, que quebram se uma atualização mudar a API.
5. **Só em feature nova.** Migrar código que funciona para um pacote em Experimentar não vale o risco.

## Atualização de pacote 0.x em Experimentar

Em 0.x, uma minor pode quebrar a API (em 0.0.x, até o patch). Ela não entra pelo grupo `patch-minor` do bot:

- `ignore` de minor (e de patch em 0.0.x) na config do bot, com motivo e issue (regra 7 da política). Com o agent-harness, entrada em `.harness/config.json → deps.ignoreMajors` com `updateTypes`: `["major", "minor"]` para 0.y.z, `["major", "minor", "patch"]` para 0.0.z. Depois, `harness deps --yes` ([playbook](playbook.md#entrada-de-ignore)).
- A atualização é feita à mão, lendo o changelog, como uma major ([major-migration.md](major-migration.md)).
- Quando o pacote chegar a Adotar (≥ 1.0 e 6 meses), o PR que o reavalia tira o `updateTypes` extra e a versão exata pode virar faixa.

O `harness doctor` avisa pacote em Experimentar sem versão exata ou sem o `ignore` (convenção `experimental-deps-guarded`). O ADR ele não confere.

## Como conferir um pacote

Consulta só ao registro, sem instalar nem tocar o lockfile; vale como evidência (grave a data). O `pm view` traduz para o gerenciador do projeto (`npm view`, `pnpm view`, `yarn npm info`, `yarn info`, `bun pm view`); `--json` vai por último.

```bash
pm view <pacote> version peerDependencies deprecated maintainers --json
pm view <pacote> time --json                 # data de cada versão: a primeira e a da versão atual
```

`time.modified` muda com qualquer alteração de metadado: a data da última release é a da versão mais recente em `time`. Advisory sem instalar: o GitHub Advisory Database (`https://github.com/advisories?query=<pacote>`); depois de instalar numa branch, `pm audit --all`. Downloads semanais (sinal): `https://api.npmjs.org/downloads/point/last-week/<pacote>`.

Registre no ADR ou na spec (§ 8): anel, data da avaliação, versão, primeira e última release, peer deps e advisories.

## Onde a régua aparece

- `stack:<stack>`: tabela de pacotes com anel e data da avaliação, reavaliada a cada release do plugin `stack`.
- `sdd:spec` § 8: pacote novo entra com o anel.
- `/flow:review`: **Aviso** para pacote novo fora de Adotar sem ADR do projeto, pacote em Experimentar sem versão exata ou sem `ignore` de minor (e de patch em 0.0.x), ou camada própria onde há pacote em Adotar.

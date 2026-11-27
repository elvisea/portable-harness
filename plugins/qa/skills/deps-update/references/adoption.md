# Régua de maturidade para adotar dependência nova

A [política](policy.md) cuida do que já está instalado. Esta régua decide se um pacote **entra**. Vale para qualquer stack. A tabela com o anel de cada pacote de um framework fica na skill da stack (no NestJS: `stack:nestjs` → `references/packages.md`). A decisão de cada projeto fica num ADR dele (`docs/adr/`).

**Diretriz:** limites conservadores. O padrão é a implementação já bem testada e recomendada. Pacote novo, mesmo oficial, espera amadurecer.

Inspirada no radar de tecnologia da Thoughtworks, nos níveis de maturidade da CNCF, no OpenSSF Scorecard e no semver 0.x. Decisão e alternativas descartadas no ADR 0010 do agent-harness (`docs/adr/0010-regua-de-maturidade-de-dependencias.md`).

## Os quatro anéis

| Anel | Critérios | O que permite |
| --- | --- | --- |
| **Adotar** | **Todos:** versão ≥ 1.0; oficial do framework ou indicado pela doc oficial; primeira release há **≥ 6 meses**; release nos **últimos 6 meses**; peer deps compatíveis com o projeto; nenhum advisory alto ou crítico aberto | **Padrão.** Fazer à mão o que ele resolve exige ADR do projeto. |
| **Experimentar** | Oficial ou indicado pela doc, mas **0.x** ou com **menos de 6 meses** de vida | **Não é padrão.** O padrão é a alternativa madura (anel Adotar). Usar este pacote exige as salvaguardas abaixo, e só em feature nova. |
| **Avaliar** | **Qualquer um:** sem release estável; um mantenedor só; peer incompatível com o projeto; adoção irrisória | Só em teste rápido numa branch, **nunca em produção**. |
| **Evitar** | **Qualquer um:** abandonado (sem release há mais de 12 meses e issues sem resposta); deprecated; advisory alto ou crítico sem correção; substituído pela solução oficial | Não adotar. Uso existente vira issue de migração. |

- **O anel mais baixo vence.** Confira de baixo para cima: Evitar, Avaliar, Experimentar e só então Adotar. Um pacote ≥ 1.0 com um mantenedor só fica em Avaliar, mesmo indicado pela doc.
- **Um mantenedor só:** uma pessoa concentra a publicação no registro (`maintainers`) e quase todos os commits do repositório. Conta de organização ou de equipe (como a do framework) não conta como uma pessoa.
- **Downloads são sinal, não corte.** Pacote oficial novo sempre começa com poucos. "Adoção irrisória" é para pacote sem dono reconhecido, nunca o único critério contra um oficial.
- **Recurso novo dentro de pacote em Adotar** (uma API que entrou numa minor recente) herda o anel do pacote, porque o semver dele cobre a API. Registre a versão mínima ("`@nestjs/core` ≥ 12.1") e leia as limitações que a doc lista.
- **Major recente** de um pacote em Adotar não muda o anel; a migração segue o [major-migration.md](major-migration.md).

## Ordem de decisão

1. **Doc oficial do framework primeiro** (pelo Context7 quando disponível). Se a solução oficial está em Adotar, use-a.
2. Se a solução oficial está em Experimentar ou abaixo, use a **biblioteca madura** (anel Adotar) que resolve o mesmo problema. Exemplo: IA no NestJS com o AI SDK (`ai`) direto enquanto o `@nestjs/ai` está em Experimentar. Usar o pacote em Experimentar só com o ADR e as salvaguardas abaixo.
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

- `ignore` na config do bot com motivo e issue (regra 7 da política). Com o agent-harness, entrada em `.harness/config.json → deps.ignoreMajors` com `updateTypes`: `["major", "minor"]` para 0.y.z, `["major", "minor", "patch"]` para 0.0.z. Depois, `harness deps --yes` ([playbook](playbook.md#entrada-de-ignore)).
- A atualização é feita à mão, lendo o changelog, como uma major ([major-migration.md](major-migration.md)).
- Quando o pacote chegar a Adotar (≥ 1.0 e 6 meses), o PR que o reavalia tira o `updateTypes` extra e a versão exata pode virar faixa.

O `harness doctor` avisa pacote em Experimentar sem versão exata ou sem o `ignore` (convenção `experimental-deps-guarded`). O ADR ele não confere.

## Como conferir um pacote

Consulta só ao registro, sem instalar nada; vale como evidência (grave a data). O `pm` não tem `view`, e a consulta ao registro não toca o lockfile, então o `npm view` (que vem com o Node) serve em projeto de qualquer gerenciador. Equivalentes: `pnpm view`, `yarn npm info` (yarn ≥ 2), `bun pm view`.

```bash
npm view <pacote> version peerDependencies deprecated maintainers --json
npm view <pacote> time --json                # data de cada versão: a primeira e a da versão atual
```

`time.modified` muda com qualquer alteração de metadado: a data da última release é a da versão mais recente em `time`. Advisory sem instalar: o GitHub Advisory Database (`https://github.com/advisories?query=<pacote>`); depois de instalar numa branch, `pm audit --all`. Downloads semanais (sinal): `https://api.npmjs.org/downloads/point/last-week/<pacote>`.

Registre no ADR ou na spec (§ 8): anel, data da avaliação, versão, primeira e última release, peer deps e advisories.

## Onde a régua aparece

- `stack:<stack>`: tabela de pacotes com anel e data da avaliação, reavaliada a cada release do plugin `stack`.
- `sdd:spec` § 8: pacote novo entra com o anel.
- `/flow:review`: **Aviso** para pacote novo fora de Adotar sem ADR, pacote em Experimentar sem versão exata, ou camada própria onde há pacote em Adotar.

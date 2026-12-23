# Política genérica de dependências

O **como fazer** está no [playbook](playbook.md). Este documento diz **o quê** e **por quê** para o que já está instalado. Para **adotar** um pacote novo, a régua de maturidade (anéis Adotar, Experimentar, Avaliar e Evitar) está em [adoption.md](adoption.md).

Um projeto pode sobrescrever qualquer item em `.harness/deps-policy.md` (ou `docs/dependencias/POLITICA.md`). Onde houver overlay, ele vence.

## As regras

1. **Nada entra sem CI verde.** Um PR só é mesclado quando todos os checks estão `success`. `failure` **ou** `skipped` (pulado por dependência de um job que falhou) bloqueia. Vale para PR de pessoa e de bot.
2. **Sem auto-merge.** O bot abre PRs; uma pessoa (ou agente com confirmação dela) decide. Ver "Por que não há auto-merge".
3. **Patch e minor** chegam **agrupados** num PR periódico (`patch-minor`). Com CI verde, são mesclados na triagem. **Exceção: pacote 0.x no anel Experimentar** ([adoption.md](adoption.md)). Em 0.x a minor pode quebrar a API (em 0.0.x, até o patch), então ela fica com `ignore` na config do bot (regra 7) e sobe à mão, lendo o changelog, como uma major ([major-migration.md](major-migration.md)).
4. **Major nunca é mesclado a partir do PR do bot.** Major é **migração**: o PR é fechado, o major ganha `ignore` na config do bot apontando para uma issue, e a migração é feita à mão em branch própria ([major-migration.md](major-migration.md)).
5. **Actions de CI** seguem a mesma lógica. Major de action é atualizado por PR manual `chore(ci)`, depois de ler o changelog; se vários repos compartilham as mesmas actions, atualize todos na mesma leva.
6. **O lockfile é gerado com o gerenciador e a versão do campo `packageManager`**, os mesmos do CI e do Dockerfile. Lockfile gerado com outra versão causa diferença falsa e derruba o CI.
7. **Todo `ignore` tem dono.** Cada entrada tem comentário com o motivo e o número da issue que vai removê-la. O PR da migração remove a própria linha.
8. **Ignorar pelo arquivo, não por comentário.** A entrada de `ignore` versionada é revisável; o comando `@dependabot ignore …` no PR fica invisível para o resto da equipe.
9. **Alerta sem correção vira exceção com dono e validade, não audit desligado.** Depois da [triagem de alerta](playbook.md#triagem-de-alerta) (não alcançável, ou mitigado), o alerta alto ou crítico sem versão corrigida entra em `.harness/config.json → deps.auditIgnore` com GHSA, motivo, issue e validade (`until`). Sem issue, não entra. Vencida a data, o audit falha até alguém revisar a exceção. Nunca desligar ou rebaixar o step de audit, nem criar `override` que não corrige só para o aviso sumir. Correção **só num major** que exige migração conta como "sem correção" enquanto a migração não sai (receita "Alerta sem correção" do playbook, caso major).

## Cadência sugerida

| O quê                               | Quando                               |
| ----------------------------------- | ------------------------------------ |
| Bot abre PRs                        | semanal, num dia fixo                |
| Triagem                             | até um dia útil depois               |
| Alerta de segurança (alta/crítica)  | conforme a triagem; mesmo dia se alcançável ou na KEV, em produção |
| Rebuild da imagem (base nova)       | mensal, mesmo sem mudança de código  |
| Revisão do backlog de majors        | mensal                               |

## Configuração recomendada do bot

**Dependabot** (`.github/dependabot.yml`):

- `schedule: weekly` num dia fixo e `cooldown` de alguns dias (defesa contra versão maliciosa ou quebrada logo após publicar);
- grupo `patch-minor` para o ecossistema de pacotes e `actions-patch-minor` para GitHub Actions;
- formatador (`prettier` e plugins de formatação) **fora** do grupo: versão nova reescreve código e precisa de PR próprio com o reformat;
- `ignore` de major de `@types/node` (os tipos acompanham a versão do Node do projeto);
- ecossistema `docker` em cada pasta com Dockerfile, com o mesmo `cooldown` e patch e minor agrupados, e `ignore` de major de `node` (ver "Runtime e imagem base");
- `target-branch` explícito igual a `branches.integration`;
- a config só vale na **branch padrão** do repo.

**Renovate** (`renovate.json`): o equivalente com `packageRules` (`matchUpdateTypes: ["minor","patch"]` agrupados; `major` com `dependencyDashboardApproval: true` ou desabilitado por pacote), `schedule`, `minimumReleaseAge` e `baseBranches`. O manager `dockerfile` vem no `config:recommended`: entra no grupo `patch-minor`, e a major de `node` fica desabilitada.

## Runtime e imagem base

O `pm audit` e os PRs de pacote não veem o Node da imagem nem a base (Alpine, Debian). Com `FROM node:24-alpine`, uma tag flutuante, o Node que roda em produção é o que estava no Docker Hub **no dia do último build**: uma app sem deploy há semanas segue com um Node vulnerável, mesmo com a auditoria verde. Por isso:

1. **Versão exata no `FROM`**: `node:<x.y.z>-<variante>` (ex.: `node:24.22.1-alpine3.24`), opcionalmente com `@sha256:…`. Só a major, `lts` ou sem tag é tag flutuante.
2. **Uma versão só**: `.nvmrc`, `engines.node`, o `FROM` de todos os estágios e o Node do CI andam juntos. Patch do Node chega num PR só com os quatro; divergência é bug.
3. **Patch de segurança do Node é o caso 7 do playbook**: o Node da imagem roda em produção, então CVE alcançável ou na KEV da CISA é mesmo dia ([triagem de alerta](playbook.md#triagem-de-alerta)), sem esperar a cadência. Com PR do bot (ecossistema `docker`), complete o `.nvmrc`/`engines` no próprio PR. Sem PR (o `cooldown` ainda segura o do bot), faça o bump manual `fix(deps)` dos quatro, como em § Alertas de segurança.
4. **Rebuild periódico** da imagem, mesmo sem mudança de código (ex.: mensal), para pegar as correções da base e das camadas de sistema.
5. **Major do Node é migração de plataforma** ([major-migration.md](major-migration.md)): o bot não a propõe (`ignore` de major de `node`).

**Adoção em projeto existente:** troque `FROM node:<major>-…` pela versão exata do `.nvmrc` em todos os Dockerfiles (e confira `engines` e o CI), rode `harness deps --yes` para ganhar o ecossistema `docker` e agende o rebuild periódico. O `harness doctor` avisa `FROM node:` sem versão exata (convenção `node-image-pinned`).

## Por que não há auto-merge

Em repositório sem branch protection com required checks (comum em repo privado em plano gratuito), o auto-merge **não espera** o CI: mescla na hora. Uma leva de dependências quebrada entra na integração e quebra todo PR seguinte.

Só reavalie quando **todos** valerem:

1. versão do gerenciador pinada e PRs do bot passando no CI sem intervenção por semanas seguidas;
2. o gate implementado no próprio workflow (disparado pelo sucesso do CI), não pelo `--auto`;
3. a decisão registrada numa issue e no overlay de política do projeto.

## Versão do gerenciador

O bot pode gerar o lockfile com uma versão do gerenciador diferente da do projeto. **O Dependabot usa o npm da imagem dele** (o `ARG NPM_VERSION` do [Dockerfile do dependabot-core](https://github.com/dependabot/dependabot-core/blob/main/npm_and_yarn/Dockerfile)), não o `packageManager` do projeto. Com outra versão no CI, cada PR do bot quebra a checagem de lockfile (campos como `libc` somem ou aparecem) ou o `npm ci` ("Missing: … from lock file"). Quem se alinha é o projeto:

- `package.json` com `"packageManager": "<pm>@<versão>"` (e `engines` coerente);
- CI e Dockerfile instalam essa versão (via `corepack` ou instalação explícita) antes da instalação congelada;
- devs: `corepack enable` ou instalação da mesma versão; `<pm> -v` tem que bater com o `packageManager`.
- npm 10 → 11: o `npm install -g npm@11…` feito pelo próprio npm 10 pode falhar no meio com `Cannot find module 'promise-retry'`. Contorno: `npx -y npm@<versão> install -g npm@<versão>`.

Quando o bot trocar de versão e os PRs dele voltarem a divergir no lockfile, um PR `chore(ci)` sobe o `packageManager` e regenera o lockfile.

## Alertas de segurança

- Alertas do forge ligados (Dependabot alerts; com Renovate, `vulnerabilityAlerts` ou auditoria no CI).
- A auditoria do CI (`pm audit`, nível alto, dependências de produção) barra o que for grave.
- Alerta **alto/crítico** passa pela [triagem de alerta](playbook.md#triagem-de-alerta) antes de qualquer ação. É ela que decide a urgência: código de produção alcançável por entrada de terceiros é "mesmo dia"; o que não é alcançável espera a triagem semanal, com nota; o que é só de dev ou build segue a cadência normal.
- **KEV da CISA ou exploração pública conhecida** em pacote de produção é sempre "mesmo dia", qualquer que seja a conclusão de alcance.
- "Mesmo dia" não espera o `cooldown` do bot: sem PR ainda, o bump manual `fix(deps)` sai na hora, com a versão corrigida que o advisory indica. Se o gerenciador também barra versão recente na instalação (`minimumReleaseAge` do pnpm), inclua só essa versão no `minimumReleaseAgeExclude`, com comentário (GHSA e issue), e remova a linha quando a janela passar.
- Sem correção publicada: mitigação e exceção com validade (regra 9; receita "Alerta sem correção" no playbook).
- A correção segue a [ordem do playbook](playbook.md#ordem-de-correção), do menos ao mais invasivo. **Nunca** `npm audit fix --force` ou equivalente: aplica major ou downgrade sem revisão.

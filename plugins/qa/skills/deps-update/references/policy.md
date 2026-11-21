# Política genérica de dependências

O **como fazer** está no [playbook](playbook.md). Este documento diz **o quê** e **por quê**.

Um projeto pode sobrescrever qualquer item em `.harness/deps-policy.md` (ou `docs/dependencias/POLITICA.md`). Onde houver overlay, ele vence.

## As regras

1. **Nada entra sem CI verde.** Um PR só é mesclado quando todos os checks estão `success`. `failure` **ou** `skipped` (pulado por dependência de um job que falhou) bloqueia. Vale para PR de pessoa e de bot.
2. **Sem auto-merge.** O bot abre PRs; uma pessoa (ou agente com confirmação dela) decide. Ver "Por que não há auto-merge".
3. **Patch e minor** chegam **agrupados** num PR periódico (`patch-minor`). Com CI verde, são mesclados na triagem.
4. **Major nunca é mesclado a partir do PR do bot.** Major é **migração**: o PR é fechado, o major ganha `ignore` na config do bot apontando para uma issue, e a migração é feita à mão em branch própria ([major-migration.md](major-migration.md)).
5. **Actions de CI** seguem a mesma lógica. Major de action é atualizado por PR manual `chore(ci)`, depois de ler o changelog; se vários repos compartilham as mesmas actions, atualize todos na mesma leva.
6. **O lockfile é gerado com o gerenciador e a versão do campo `packageManager`**, os mesmos do CI e do Dockerfile. Lockfile gerado com outra versão causa diferença falsa e derruba o CI.
7. **Todo `ignore` tem dono.** Cada entrada tem comentário com o motivo e o número da issue que vai removê-la. O PR da migração remove a própria linha.
8. **Ignorar pelo arquivo, não por comentário.** A entrada de `ignore` versionada é revisável; o comando `@dependabot ignore …` no PR fica invisível para o resto da equipe.

## Cadência sugerida

| O quê                               | Quando                               |
| ----------------------------------- | ------------------------------------ |
| Bot abre PRs                        | semanal, num dia fixo                |
| Triagem                             | até um dia útil depois               |
| Alerta de segurança (alta/crítica)  | conforme a triagem; mesmo dia se alcançável em produção |
| Revisão do backlog de majors        | mensal                               |

## Configuração recomendada do bot

**Dependabot** (`.github/dependabot.yml`):

- `schedule: weekly` num dia fixo e `cooldown` de alguns dias (defesa contra versão maliciosa ou quebrada logo após publicar);
- grupo `patch-minor` para o ecossistema de pacotes e `actions-patch-minor` para GitHub Actions;
- formatador (`prettier` e plugins de formatação) **fora** do grupo: versão nova reescreve código e precisa de PR próprio com o reformat;
- `ignore` de major de `@types/node` (os tipos acompanham a versão do Node do projeto);
- `target-branch` explícito igual a `branches.integration`;
- a config só vale na **branch padrão** do repo.

**Renovate** (`renovate.json`): o equivalente com `packageRules` (`matchUpdateTypes: ["minor","patch"]` agrupados; `major` com `dependencyDashboardApproval: true` ou desabilitado por pacote), `schedule`, `minimumReleaseAge` e `baseBranches`.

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
- A correção segue a [ordem do playbook](playbook.md#ordem-de-correção), do menos ao mais invasivo. **Nunca** `npm audit fix --force` ou equivalente: aplica major ou downgrade sem revisão.

# Fábrica: o agente que trabalha issues sozinho

`harness agent --yes` gera `.github/workflows/agent.yml`. Com ele, a label `agent` numa issue põe o Claude Code para trabalhar nela **sem interação**, num runner, com os plugins do harness do projeto. O agente segue o mesmo fluxo de uma sessão local (`/flow:start` → implementação → `gates` → `/flow:commit` → `/flow:pr`), abre o PR e **para**. Revisão e merge ficam com você.

É complementar à sessão interativa, não substituta: você continua no seu computador com o trabalho que pede conversa, e a fila de issues pequenas e bem escritas anda num runner à parte.

Protótipo validado em 19 e 20/11/2026 num projeto de laboratório (#270):

| Issue | Resultado | Tempo | Custo estimado |
|---|---|---|---|
| Módulo novo (registrar e listar) | ✅ no padrão do projeto, gates verdes | 1,8 min | US$ 0,37 |
| Regra de negócio (resumo do mês) | ✅ PR aberto sozinho, CI verde | 1,4 min | US$ 0,25 |
| Paginação "no padrão dos outros projetos" | ❌ seguiu um padrão que a issue não definia | 1,8 min | US$ 0,34 |
| A mesma, com o padrão escrito na issue | ✅ | 2,1 min | US$ 0,28 |
| Issue vaga ("melhorar os relatórios") | ✅ comentou o que falta, sem PR | 0,2 min | US$ 0,11 |

## Quando usar

Uma issue vai para o agente quando atende **a todos** os itens:

1. **Escopo pequeno:** cabe num PR (um endpoint, uma validação, um bug, um teste que falta, um refactor localizado, a adoção de um pacote).
2. **Critério de aceite verificável**, de preferência coberto por teste automatizado.
3. **Tudo dentro do repo ou da issue.** O agente não vê outros repositórios, conversas, prints nem decisões que só existem na sua cabeça. "No padrão do outro projeto" não serve: escreva o padrão na issue ou documente-o no repo.
4. **Nada fora do runner:** sem banco ou servidor de produção, VPS, credencial real de serviço externo, LAN, hardware ou ação manual.
5. **Não é épico, pesquisa nem lembrete.**
6. **Não é segurança sensível:** autenticação, pagamento, dados pessoais e segredos ficam com uma pessoa, mesmo quando a mudança é pequena.

Ficam na sessão interativa: exploração, decisão de produto ou de arquitetura, épicos (`/sdd` e `/flow:epic`) e tudo o que pede conversa. A qualidade da issue decide o resultado.

## Como funciona

```
label "agent" na issue (por quem escreve no repo)
  → runner: checkout, gerenciador, gh e Claude Code
  → clone só leitura do agent-harness → claude -p --plugin-dir <cada plugin do projeto>
  → /flow:start → implementa → gates → /flow:commit → /flow:pr para a integração
  → dispara a CI na branch (sem App) → comenta na issue: resultado, turnos, tempo, custo e PR
```

- **Sem perguntas:** `claude -p` roda um pedido do começo ao fim, sem terminal. O prompt manda comentar na issue e parar quando faltar informação.
- **Sem pedidos de permissão:** `--permission-mode bypassPermissions`. Os hooks do harness continuam ativos (guard de push em branch protegida, leitura de `.env`, `rm -rf` amplo, `--no-verify`), assim como os `gates` e a revisão do PR. Por isso o runner precisa ser **isolado** e o repo, **privado**.
- **Quem pode acionar:** só uma pessoa (não bot nem workflow) com permissão `write`, `maintain` ou `admin`. O papel `triage` consegue pôr label, mas não aciona o agente, porque o texto da issue vira instrução.
- **Workspace confiável:** o job marca a pasta como confiável no `~/.claude.json` do runner. Sem isso, o Claude Code ignora o `.claude/settings.json` do projeto.

## Ligar num projeto

Checklist para quem já fez uma vez. O detalhe de cada passo vem logo abaixo.

1. [ ] Repo **privado**, com o harness (`.harness/config.json` e plugins no `.claude/settings.json`).
2. [ ] Workflows de CI com `pull_request` **e** `workflow_dispatch`.
3. [ ] Pacotes privados (GitHub Packages): `.npmrc` com o escopo e o repo liberado em cada pacote.
4. [ ] Runner: o repo no runner self-hosted e a variável `CI_RUNNER` (ou `AGENT_RUNNER`).
5. [ ] Secrets `CLAUDE_CODE_OAUTH_TOKEN` e `HARNESS_TOKEN`.
6. [ ] Sem App: "Allow GitHub Actions to create and approve pull requests" ligado.
7. [ ] Label `agent` criada.
8. [ ] `harness agent --yes` num PR (issue + branch, como qualquer mudança) e merge.
9. [ ] Primeira issue rotulada e o relato conferido.

### 1. Repo privado

O agente roda com `bypassPermissions` e o texto da issue vira instrução. Em repo público, qualquer pessoa que abre issue chega perto do runner. Runner self-hosted nunca atende repo público.

### 2. CI que aceita `workflow_dispatch`

Sem GitHub App, o PR do agente sai pelo `GITHUB_TOKEN`, que não dispara `on: pull_request`. O job dispara por `workflow_dispatch`, na branch do agente, todo workflow que tem `pull_request` e `workflow_dispatch` (o `agent.yml` gerado lista os que achou). Workflow sem `workflow_dispatch` fica de fora e o PR aparece sem aquele check.

Confira antes de gerar: `grep -l workflow_dispatch .github/workflows/*.yml`.

### 3. Pacotes privados do GitHub Packages

Se o projeto consome pacotes de um escopo privado (ex.: `@elvisea/*`):

- `.npmrc` da raiz com `@escopo:registry=https://npm.pkg.github.com`, **sem token**. O `harness agent` lê esse arquivo e põe no workflow `packages: read` e `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}`. Nenhum PAT.
- Em **cada pacote** consumido: *Package settings* → **Manage Actions access** → **Add repository** → o repo, com **Read**. Sem isso a instalação na CI e no agente dá 403, mesmo com `packages: read`.
- A CI e os Dockerfiles do projeto precisam do mesmo encanamento (registry no `setup-node`, secret `npmrc` no build). Isso é do projeto, não do agente, mas o agente roda os `gates`, que instalam tudo.

### 4. Runner

- `runs-on` do job: `vars.AGENT_RUNNER`, senão `vars.CI_RUNNER`, senão `ubuntu-latest`. Com o runner self-hosted da CI já configurado (variável `CI_RUNNER` no repo), o agente usa o mesmo, sem nada a mais.
- O runner precisa de Docker se os `gates` sobem serviços (e2e com `compose.yaml`).
- Os runners do mesmo repo compartilham o cache do turbo: a CI do PR do agente reaproveita o que os `gates` dele já rodaram e pode terminar em menos de 1 minuto. Não é falha.
- Um job do agente ocupa um runner por até `timeoutMinutes`. Com um runner só, a CI do PR espera o agente terminar. Dois runners por repo evitam a fila.

No host de CI pessoal (repo `workstation`): `docs/ci.md` → "Incluir um repo no runner" (repo em `GH_RUNNER_REPOS`, token do runner com acesso ao repo, `gh variable set CI_RUNNER`).

### 5. Secrets

Página: `https://github.com/<dono>/<repo>/settings/secrets/actions/new`.

**`CLAUDE_CODE_OAUTH_TOKEN`:** rode `claude setup-token` no seu terminal (abre o navegador para autorizar) e copie o token que ele imprime (`sk-ant-oat01-...`). Usa o limite da sua assinatura: o custo no relato é estimativa, não cobrança (salvo uso extra ligado na conta). Com uma API key no lugar, cada execução é cobrada mais ou menos nesse valor.

**`HARNESS_TOKEN`:** o harness é privado, e o job o clona. Crie em `https://github.com/settings/personal-access-tokens/new`:

| Campo | Valor |
|---|---|
| Token name | `harness-read-<repo>` |
| Resource owner | o dono do repo do harness |
| Expiration | 90 dias (anote para renovar) |
| Repository access | **Only select repositories** → o repo do harness |
| Permissions → Repository → Contents | **Read-only** (Metadata: Read-only vem junto) |

O mesmo PAT pode servir a vários projetos. O GitHub não deixa ler o valor de um secret depois de gravado: guarde o token num cofre se quiser reaproveitar.

**Gravar sem expor o token**, pelo terminal (ou cole no formulário da página acima):

```bash
read -rs T && printf %s "$T" | gh secret set CLAUDE_CODE_OAUTH_TOKEN -R <dono>/<repo>; unset T
read -rs T && printf %s "$T" | gh secret set HARNESS_TOKEN -R <dono>/<repo>; unset T
```

O `read -rs` não mostra nada e parece travado: está esperando você colar o token e apertar Enter. Nunca cole token em chat, issue, PR ou log. Conferir sem ler o valor: `gh secret list -R <dono>/<repo>`.

### 6. Permissão para o Actions abrir PR (sem App)

```bash
gh api -X PUT repos/<dono>/<repo>/actions/permissions/workflow \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true
```

É o mesmo que *Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests"*. O padrão de permissão continua só leitura; o `agent.yml` pede o que precisa.

### 7. Label

```bash
gh label create agent -R <dono>/<repo> -c 5319E7 -d "Issue para o agente da fábrica"
```

Outro nome: `agent.label` no `.harness/config.json`, antes de gerar o workflow.

### 8. Gerar o workflow

Como qualquer mudança: issue, branch, `harness agent --yes`, commit `ci(agents): ...`, PR e merge. O workflow só passa a valer depois de estar na branch padrão do repo (é ela que responde a `issues: labeled`). O arquivo não costuma estar nos `paths` da CI dos apps, então o PR roda pouca coisa.

### 9. Primeira issue

Escolha uma issue mecânica e bem especificada, que os testes validam sozinhos: adotar um pacote só de testes, trocar imports, um refactor localizado. A primeira execução também valida o encanamento (registry, runner, secrets). Siga a execução em *Actions → agent* e confira o relato na issue (ver [Lendo o resultado](#lendo-o-resultado)).

### Referência rápida

| O quê | Onde | Para quê |
|---|---|---|
| Secret `CLAUDE_CODE_OAUTH_TOKEN` | `claude setup-token` | Autentica o Claude Code |
| Secret `HARNESS_TOKEN` | PAT fine-grained, **Contents: Read-only**, só no repo do harness | Clonar o harness privado |
| Label `agent` | `gh label create agent` | O gatilho |
| Runner | `vars.AGENT_RUNNER`, senão `vars.CI_RUNNER`, senão `ubuntu-latest` | Onde o agente roda |
| GitHub Packages | `.npmrc` + Manage Actions access em cada pacote | Instalar dependências privadas sem PAT |

## Com ou sem GitHub App

**Sem App (padrão):** o PR é aberto pelo `GITHUB_TOKEN`. Duas consequências:

- O repo precisa de **Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests"** (`gh api -X PUT repos/<repo>/actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true`).
- PR do `GITHUB_TOKEN` não dispara `on: pull_request`. O job dispara por `workflow_dispatch`, na branch do agente, os workflows que têm `pull_request` e `workflow_dispatch`, e os checks aparecem no PR. As execuções `pull_request` do PR ficam em `action_required`, o que é esperado.

**Com App:** crie um GitHub App da sua conta com *Contents*, *Pull requests* e *Issues* em read/write, e instale só nos repos da fábrica. Grave `vars.AGENT_APP_ID` e `secrets.AGENT_APP_PRIVATE_KEY`. O PR sai em nome do App, dispara a CI normalmente e dispensa a permissão acima.

Nos dois casos, quem pôs a label vira assignee do PR (o `forge` não consegue `@me` com token de workflow ou de App).

## Configuração

```jsonc
// .harness/config.json
"agent": {
  "label": "agent",       // label que aciona
  "maxTurns": 200,        // teto do claude -p
  "timeoutMinutes": 60,   // timeout do job
  "model": "..."          // opcional: --model
}
```

A chave fica fora de `ci` de propósito, porque `ci` muda o formato do `ci.yml`. Os plugins carregados são os do marketplace `agent-harness` habilitados no `.claude/settings.json`. O repo do harness vem do mesmo marketplace. A base do PR e as branches protegidas vêm de `branches`.

## Lendo o resultado

- **Comentário na issue:** ✅/❌, turnos, minutos, custo estimado e link do PR. Em erro, o trecho do erro (ex.: `401 OAuth access token is invalid` = token revogado ou colado errado).
- **Log do passo "Agente trabalha na issue":** a resposta final do agente, ou seja, o que fez, o que decidiu sozinho e o que não fez.
- **Issue sem PR e com comentário do agente:** ele parou por falta de informação. Complete a issue e ponha a label de novo.

## Problemas comuns

| Sintoma | Causa e saída |
|---|---|
| Relato `❌` com `401 OAuth access token is invalid` | `CLAUDE_CODE_OAUTH_TOKEN` revogado, vencido ou colado com espaço/quebra. Gere outro com `claude setup-token` e grave de novo. |
| Falha em "Baixa o agent-harness" | `HARNESS_TOKEN` ausente, vencido ou sem acesso ao repo do harness. |
| 401/403 ao instalar `@escopo/*` | Falta `packages: read` (gere o workflow de novo depois do `.npmrc`) ou o repo não foi liberado no **Manage Actions access** do pacote. |
| `GitHub Actions is not permitted to create or approve pull requests` | Passo 6. |
| A label foi posta e nada rodou | Workflow ainda não está na branch padrão, quem rotulou não tem `write`, ou a label tem outro nome. Execução que falhou deixa a label na issue: tire e ponha de novo para rodar outra vez. |
| Execuções `pull_request` do PR em `action_required` | Esperado sem App: os checks válidos são os do `workflow_dispatch`. |
| PR sem um dos checks | O workflow não tem `workflow_dispatch` (passo 2). |
| Job na fila por muito tempo | Runner ocupado (pelo agente ou por outra CI) ou parado. |
| Tempo e turnos baixos demais no relato | Em sessão longa, o `result.json` pode trazer números parciais (#270). O tempo real é o do passo "Agente trabalha na issue" no log. |
| Issue sem PR e com comentário do agente | Ele parou por falta de informação. Complete a issue e ponha a label de novo. |

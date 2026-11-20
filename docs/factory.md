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

## Pré-requisitos

| O quê | Onde | Para quê |
|---|---|---|
| Secret `CLAUDE_CODE_OAUTH_TOKEN` | `claude setup-token` → `gh secret set CLAUDE_CODE_OAUTH_TOKEN` | Autentica o Claude Code. Usa o limite da sua assinatura: o "custo" no relato é estimativa, não cobrança (salvo uso extra ligado na conta). Com uma API key, cada execução é cobrada mais ou menos nesse valor. |
| Secret `HARNESS_TOKEN` | PAT fine-grained, **Contents: Read-only**, só no repo do harness | Clonar o harness, que é privado. |
| Label `agent` | `gh label create agent` | O gatilho. Outro nome: `agent.label` no `.harness/config.json`. |
| Runner | `vars.AGENT_RUNNER`, senão `vars.CI_RUNNER`, senão `ubuntu-latest` | Self-hosted isolado (sem acesso à LAN) é o recomendado. Com `services:` ou e2e com Docker, o runner precisa de Docker. |
| Pacotes no GitHub Packages | `.npmrc` com `@escopo:registry=https://npm.pkg.github.com` | O workflow ganha `packages: read` e `NODE_AUTH_TOKEN` do próprio `GITHUB_TOKEN`, sem PAT. Cada pacote precisa liberar o repo em **Manage Actions access** (Read). |

### Com ou sem GitHub App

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

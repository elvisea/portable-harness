# Adotar o harness num projeto

## 1. Uma vez por máquina

```bash
git clone https://github.com/elvisea/agent-harness ~/projects/agent-harness
~/projects/agent-harness/bin/harness install-bin      # forge, pm, gates, wt, theme-contrast, contract-check, harness em ~/.local/bin
```

- O `install-bin` é opcional para o Claude Code: o hook de início de sessão já coloca os comandos no `PATH` do agente. Ele serve para o terminal, o Cursor e o Codex.
- GitHub: `gh auth login`. O harness só suporta repositórios no GitHub.

## 2. No projeto

```bash
cd ~/projects/<repo>
harness doctor                          # o que falta
harness init --profile next             # plano (perfis: default, next, nest, infra, ou caminho de um overlay)
harness init --profile next --yes       # aplica
harness ci                              # CI com os mesmos gates (audit, Trivy e services: .harness/config.json → ci); gera ci.harness.yml se já houver ci.yml
```

Depois:

1. **Preencha** `.harness/review.md` e `.harness/scopes.md` com o que já existia no `review.md` e no `commit.md` do projeto: checklists e escopos específicos.
2. **Remova** os commands, skills e agents locais que o harness substitui (tabela abaixo). Mantenha só os específicos do projeto.
3. **Ajuste** `.harness/config.json`:
   - portas de worktree;
   - `db.perWorktree`;
   - `stack.reference`;
   - `gates.extra`.
4. Rode `harness plugins --install` (o Claude Code não oferece a instalação se o marketplace já for conhecido na máquina), depois `harness doctor` até ficar verde e `gates` para conferir.
5. Commit `chore(agents): adota agent-harness` num PR (`/flow:ship`).

### O que remover do projeto

| Arquivo local | Substituto |
| --- | --- |
| `.claude/commands/{branch,commit,review,pr,merge,complete-flow,fluxo-completo,babysit-pr,worktree}.md` | plugin `flow` |
| `.claude/skills/{babysit-pr,pr-checks,code-review}/` | `flow:pr-watch`, `/flow:review` |
| `.claude/agents/code-reviewer.md` | agente `code-reviewer` do `flow` (+ `.harness/review.md`) |
| `.claude/agents/infra-reviewer.md`, `commands/{infra-review,security-audit}.md` | plugin `infra` |
| `.claude/skills/*{smoke-test,perf-audit,app-errors,page-errors,seo-audit,release-check,security-audit,dependabot}*` | plugin `qa` |
| `.claude/commands/{scaffold-module,scaffold-feature}.md` | `stack:scaffold` (+ `stack.reference`). Se houver script próprio, ele continua sendo usado |
| `.cursor/commands/*.md` que só apontam para `.claude/commands` | removidos (o Cursor lê o `AGENTS.md`) |

Antes de apagar, compare. Regra específica do projeto que estiver num desses arquivos vai para `.harness/review.md`, `.harness/scopes.md` ou o `AGENTS.md`.

### Repo de infraestrutura (Ansible, Compose, homelab, VPS)

Repos de infra costumam ter cópias locais, adaptadas do harness, dos commands, do `infra-reviewer`, do `security-audit` e de um guard próprio. A migração troca tudo isso pelos plugins `flow` e `infra`.

```bash
harness init --profile infra --create-develop          # plano: flow + infra, develop como integração
harness init --profile infra --create-develop --yes
harness ci                                             # CI com os gates de infra (secrets, shell, compose, ansible, actions)
gates --list                                           # o plano local; instale as ferramentas que aparecem em "sem:"
```

**Branches: `develop` como integração, como em todo projeto.** Nada de commit de operação direto na `main`: toda mudança vai por branch `{type}/{issue}` a partir de `origin/develop` e PR para a `develop`; a `main` recebe só o PR `develop → main`, e o apply em produção acontece depois desse merge. O `--create-develop` cria a `develop` a partir da `main` no remoto. Depois, proteja as duas no GitHub ([github-rulesets.md](github-rulesets.md)). Automação que commita direto na `main` (ex.: um deploy por CI que grava o bump de versão no repo do host) precisa mudar junto: ela passa a abrir PR, ou a commitar na `develop` e esperar a release. Registre a decisão num ADR do projeto.

| Arquivo local | Substituto |
| --- | --- |
| `.claude/commands/{commit,pr,merge}.md` | `/flow:commit`, `/flow:pr`, `/flow:merge` |
| `.claude/commands/infra-review.md`, `.claude/agents/infra-reviewer.md` | `/infra:review` e o agente `infra-reviewer` do plugin |
| `.claude/commands/security-audit.md`, `.claude/skills/security-audit/` | `infra:security-audit` |
| `.claude/hooks/guard.*` (guard próprio) | guard do `flow` + guard do `infra`, com o específico em `infra.guard` ([hooks.md](hooks.md)) |
| `.claude/skills/provision/`, `commands/provision.md` | `infra:provision` |
| skills de host (`checkup`, `incidente`, `atualizar-host`) | `infra:checkup`, `infra:incident`, `infra:host-update` |
| runbook de rotação de segredo como skill | `infra:rotate-secret` |
| `.cursor/commands/*.md` espelhados | removidos (o Cursor lê o `AGENTS.md`) |

Para onde vai o que é do ambiente:

- **`.harness/config.json` → `infra.guard`:** pastas de dados (`dataPaths`), arquivos que não se recuperam (header LUKS, keyfile: `irreplaceable`), `/etc` extra (`criticalEtc`), scripts que pedem confirmação (`confirmScripts`, ex.: `deploy.sh all`). Casos do teste do guard antigo que o novo não cobre: abra issue no harness.
- **`docs/SECURITY.md`:** threat model e checklist do alvo (o `infra-reviewer` e o `security-audit` leem).
- **`AGENTS.md`:** alvos e acesso SSH, montagens, volume LUKS, borda, checklist de reboot, matriz de autonomia (o que fazer sem perguntar). Os roteiros específicos de provisionamento e de rotação vão em `docs/` e o `AGENTS.md` aponta para eles.
- **`.claude/rules/`:** cópias dos modelos `ansible-roles`, `ansible-vault`, `compose`, `shell-scripts` do plugin `infra`, com os `paths:` do repo.
- **`.harness/review.md`:** o checklist de revisão que era do `infra-reviewer` local e não está no do plugin.

Ordem segura: adote o harness com as cópias locais ainda no lugar, rode `harness doctor` e `gates`, confira o guard novo contra os casos do antigo, e só então apague as cópias, num PR.

## 3. Manter

- `harness sync --yes` re-renderiza o bloco do `AGENTS.md`, a regra do Cursor e o merge do settings quando o harness muda.
- Os plugins atualizam pelo marketplace (`/plugin` → Marketplaces → update, ou auto-update).

Quando um plugin ganha uma regra canônica, o projeto antigo não fica sabendo sozinho. O `harness doctor` lista as regras com checagem barata que o projeto não adota, e o `harness sync` repete a lista no fim. É só aviso. Regra que não se aplica vai em `conventions.ignore` no `.harness/config.json`, com o motivo em ADR. O `CHANGELOG.md` traz os passos em "**Adoção em projeto existente:**".

A checagem é heurística e tem limites conhecidos: procura apps na raiz e em `apps/*`, então app em outra pasta de workspace não é visto; não segue `extends` do Biome; e `next-templates` espera `components/templates`, então app organizado de outro jeito usa `conventions.ignore`. O `sync` lista todas as regras não adotadas, não só as novas desde a versão anterior: o projeto não guarda essa versão, e o aviso se repete até a regra ser adotada ou ignorada.

### Mover ou renomear o projeto

A instalação dos plugins com escopo de projeto fica presa ao caminho da pasta (`projectPath` em `~/.claude/plugins/installed_plugins.json`). Quando a pasta muda de lugar, ou o repo é renomeado e clonado de novo, o `.claude/settings.json` continua certo, mas nenhum plugin carrega na pasta nova: não aparece `/flow:*` nem `/sdd:*`.

Na pasta nova, rode `harness plugins --install` e reinicie a sessão. O `harness sync` e o `harness doctor` avisam quando falta a instalação para a pasta atual.

## 4. AGENTS.md grande

O `AGENTS.md` da raiz entra inteiro no contexto de toda sessão, e o `@import` não economiza nada, porque o arquivo importado também entra no início. A doc do Claude Code recomenda menos de 200 linhas por arquivo de memória. O `harness doctor` avisa acima de ~200 linhas ou ~15 KB.

A saída é mover o que vale para uma pasta só para um `AGENTS.md` dentro dela:

- **Claude Code:** o `CLAUDE.md` de uma subpasta é carregado quando o agente lê ou edita um arquivo daquela pasta. Como a raiz já tem `CLAUDE.md`, um `AGENTS.md` aninhado só é lido por um `CLAUDE.md` irmão com `@AGENTS.md`. O `doctor` dá erro para `AGENTS.md` aninhado sem esse par.
- **Codex e Cursor:** chegam ao arquivo da pasta pela tabela "Instruções por pasta" da raiz. O `doctor` avisa quando falta uma pasta na tabela.

Na raiz ficam produto, stack, comandos, arquitetura geral, gotchas transversais e o índice.

### Passo a passo

1. Guarde o original: `cp AGENTS.md ../AGENTS.original.md`.
2. Escolha as pastas: um app (`apps/api/`), um módulo com regras próprias (`apps/api/src/wallet/`), `deploy/`. Gotcha de ferramenta, gerenciador, CI ou ambiente fica na raiz.
3. Escreva o plano. Cada item de lista da raiz (com as linhas indentadas abaixo dele) que contém um dos textos de `match` vai para a pasta, na seção de mesmo título:

   ```json
   {
     "folders": [
       { "path": "apps/api", "title": "API (`apps/api`)", "summary": "Estrutura por caso de uso, dados e gotchas da API", "match": ["**Dados:**", "**Health"] },
       { "path": "apps/api/src/wallet", "title": "Carteira (F10)", "summary": "Gateway de pagamento e estornos", "match": ["(F10)"] }
     ]
   }
   ```

4. `harness agents-split plano.json` mostra os arquivos; com `--yes`, grava:
   - os itens saem da raiz sem reescrita e entram no `AGENTS.md` da pasta, criado a partir de `templates/AGENTS.module.md` ou acrescentado ao que já existe;
   - cria o `CLAUDE.md` irmão com `@AGENTS.md`;
   - põe a linha da pasta em "Instruções por pasta" na raiz.

   Antes de gravar, o comando confere que cada linha de conteúdo aparece uma vez só. Nada é gravado se uma linha sumir, duplicar ou casar com duas pastas, ou se um texto de `match` não achar nenhum item.
5. Ajustes à mão:
   - Uma tela do front que chama um módulo da API não carrega o arquivo da API. Crie um `CLAUDE.md` na feature do front que importe o `AGENTS.md` do módulo, por exemplo `@../../../api/src/wallet/AGENTS.md`.
   - Uma regra que vale em várias pastas fica na raiz ou vai para `.claude/rules/` com `paths:`. Não duplique.
   - Uma pendência ("falta fazer X") vira issue, e a raiz guarda uma linha com o número dela.
6. `harness agents-split --verify ../AGENTS.original.md` confere o resultado final contra o original, somando a raiz e todos os `AGENTS.md` aninhados, e lista as linhas que sumiram ou duplicaram. As que sumiram de propósito (pendência que virou issue) precisam ser as únicas da lista.
7. Rode `harness doctor`, que deve mostrar a raiz enxuta e os pares completos. Depois rode `gates` e abra o PR `docs(agents): dividir o AGENTS.md por pasta`.

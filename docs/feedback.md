# Achados dos projetos: o ciclo projeto → harness → projeto

Problemas do harness percebidos durante uma tarefa num projeto consumidor viram issue no harness, sem interromper o trabalho do projeto. A decisão e o que ficou de fora estão no [ADR 0006](adr/0006-achados-dos-projetos-viram-issue-no-harness.md).

## Achados do ambiente do projeto: `/flow:retro`

Nem todo atrito é do harness. Quando a sessão mostra que o **projeto** custou caro (arquivo difícil de achar, erro que um gate pegaria, regra que o review deixou passar, `AGENTS.md` inchado), o `/flow:retro` aponta cada achado com a evidência da sessão e propõe o destino no próprio projeto: `AGENTS.md` da pasta, `.claude/rules/`, `.harness/review.md`, lint ou gate, ADR ou issue. Os achados cuja causa é o harness ele manda para o registro abaixo, e o ciclo segue igual.

## O ciclo

1. **Durante a tarefa (projeto).** O agente percebe que a causa está no harness (CLI com bug, guard negando algo legítimo, skill que contradiz um ADR do projeto, correção do usuário causada por instrução do harness). A skill `flow:harness-feedback` manda contornar **sem burlar gates**, registrar e seguir. O plugin instalado nunca é editado.
2. **No PR do projeto.** O `/flow:pr` acrescenta a seção "Achados do harness (N)" ao corpo e, antes do push, segue o `/flow:harness-report`: pergunta **uma vez** se registra no harness, busca duplicata, cria ou comenta e esvazia o registro. Sem usuário presente (épico autônomo), só a seção no PR.
3. **No harness.** Issue com a label `from-project`, triada como as outras (abaixo).
4. **De volta ao projeto.** No `SessionStart`, o hook `session` avisa que um plugin mudou de versão e aponta os contornos `harness-workaround:` cuja issue já fechou, com `arquivo:linha`. A remoção vira tarefa normal do projeto.

Única exceção à regra de não interromper: problema bloqueante sem contorno honesto (ex.: `gates` quebrado pelo próprio harness). O agente registra com `--blocking`, para e pergunta. Sem usuário presente, interrompe a tarefa e relata.

## O registro local

`.harness/.findings.jsonl`, uma linha JSON por achado, fora do git (`harness init` e `harness sync` põem no `.gitignore`). É por pasta: cada worktree tem o seu, e remover o worktree antes do PR perde os pendentes.

```bash
F='node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs"'   # dentro do Claude Code; no terminal, o caminho do plugin
$F add --what "…" --source "<comando, skill ou arquivo do harness>" --workaround "…" [--trace arq] [--plugin p] [--blocking]
$F list [--json | --md]
$F link <id> <owner/repo>#<nº>
$F clear [<id>…]
```

Cada registro guarda: o que aconteceu, a origem no harness, o contorno, as versões dos plugins instalados (dos `plugin.json`), o repo e a issue do projeto (pelo número da branch) e os arquivos rastreados.

## O marcador `harness-workaround:`

Contorno que fica no código do projeto (config sobrescrita, flag extra, regra local) leva um comentário junto:

```js
// harness-workaround: pending:a1b2c3     ← no add, com --trace
// harness-workaround: org/harness#160     ← depois do link
```

O `findings link` troca o provisório pelo definitivo nos arquivos rastreados (só arquivo comum dentro do projeto; symlink e caminho que sai da raiz ficam de fora). O hook `session` procura a forma definitiva com `git grep` (sem os arquivos ignorados) e confere o estado da issue pelo `forge issue view --repo`. Se o usuário recusa registrar, o marcador provisório sai e o contorno fica.

## Destino: o repo do harness

`forge harness-repo` lê o marketplace que publica o plugin `flow` (`enabledPlugins` + `extraKnownMarketplaces` no `.claude/settings.json`; o `settings.local.json` sobrepõe). Fork ou overlay que publica o plugin muda o destino sem mudar o harness. Sem marketplace declarado, ou com o marketplace num host diferente do remote da sessão, o comando falha com a correção. O repo nunca é escrito à mão em skill, command ou config.

No outro repo, o `forge issue create --repo` não aplica o board nem o assignee do projeto, e o guard pede confirmação a cada `create` ou `comment` (sempre que o `--repo` é dinâmico, como em `--repo "$(forge harness-repo)"`).

## Formato da issue

Título em Conventional Commit (`fix(<plugin>): …` para defeito, `feat(<plugin>): …` para lacuna), label `from-project` e corpo:

```markdown
## Problema
## Causa
## Proposta
## Critérios de aceite

---
Origem: <owner/repo do projeto>, issue #<nº>, versões: flow 0.x.y, …. Contorno usado: ….
```

Duplicata (mesmo problema, pelo título e pelo arquivo citado) vira comentário `+1 <projeto>, versões: …` na issue existente, em vez de issue nova.

## Triagem no harness

1. Liste as pendentes: `forge issue list --label from-project`.
2. Reproduza com a versão citada na origem. Sem reprodução, peça detalhe na issue ou feche como `not-planned` explicando.
3. **Achado de disparo ou de texto de skill** (a skill disparou quando não devia, não disparou, ou mandou o passo errado): antes do fix, acrescente um caso que reproduz o erro. Disparo: `plugins/<p>/evals/<skill>-<nn>-pos` ou `-neg` ([formato](writing-skills.md#evals-de-disparo)). Regra não obedecida: `plugins/<p>/evals-behavior/<skill>-<nn>` ([formato](writing-skills.md#evals-de-comportamento)). Ele vira a regressão.
4. Corrija pelo fluxo normal (`/flow:ship`), com `Closes #<nº>`. O CHANGELOG cita a issue, para o projeto de origem achar a versão que corrige.
5. Depois da release, os projetos com o marcador recebem o aviso no próximo `SessionStart`.

## Fora do escopo

- Auto-edição de skills no projeto: no harness centralizado, a skill alterada num projeto diverge dos outros.
- Otimização automática de prompts sobre transcripts: só quando houver evals suficientes para medir a melhora.

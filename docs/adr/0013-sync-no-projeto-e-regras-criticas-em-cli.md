# 0013. Distribuir o harness por sync no projeto e levar as regras críticas para CLI

- **Status:** aceita
- **Data:** 2026-10-30
- **Relacionada a:** issue #1, épico #7, [ADR 0001](0001-scripts-sem-dependencias-npm.md)

## Contexto

O harness chega hoje aos projetos como plugins do marketplace do Claude Code. Commands, skills, agents e hooks moram no plugin, e só o que precisa ficar no repo (bloco do `AGENTS.md`, `.harness/`, CI) é gerado pelo `harness sync`. Isso funciona para quem usa só o Claude Code.

O objetivo agora é trocar de agente no meio de uma tarefa (por exemplo, quando acaba o limite de um) sem mudar as regras nem perder o contexto. O primeiro alvo além do Claude é o OpenCode. Ele lê `AGENTS.md`, `.claude/skills`, `.agents/skills` e `.opencode/commands|agents`, e tem plugin com `tool.execute.before` (onde o guard bloqueia lançando erro) e `permission.bash` no `opencode.json`. O `opencode --auto` aprova tudo sozinho, então os denies precisam valer lá também.

Dois problemas aparecem:
- **Versões diferentes.** O plugin do marketplace atualiza por conta própria. Uma cópia no repo, só quando alguém roda o sync. No meio de uma tarefa, o Claude e o OpenCode estariam seguindo skills de versões diferentes.
- **Texto não é garantia.** Modelos mais fracos ou gratuitos ignoram instruções de skill e de `AGENTS.md`. Um hook ou um CLI que recusa, eles não conseguem ignorar.

Mudar isso no `agent-harness` arriscaria os projetos que consomem o marketplace dele. Por isso o trabalho acontece neste repo, o `portable-harness`: um clone com histórico, com o `agent-harness` como remote `upstream`.

## Opções consideradas

1. **Sync no projeto, sem plugins.** O `harness sync` materializa skills, agents, hooks e CLIs dentro de cada repo, versionados lá, com um adaptador fino por ferramenta. Todo agente lê os mesmos arquivos do mesmo commit. O custo: cada projeto carrega uma cópia, e atualizar exige rodar o sync e commitar.
2. **Híbrido.** O Claude continua no plugin e os outros agentes leem a cópia gerada. Menos mudança para o Claude, mas as duas fontes divergem entre um sync e outro. É justamente o problema das versões diferentes.
3. **Plugins para todas as ferramentas.** Cada agente com seu sistema de plugins. Os formatos e os ciclos de atualização são diferentes, e Codex e Cursor não têm um equivalente completo.

Para a linguagem dos CLIs, a alternativa era Python, que alguns agentes executam melhor. Seria reescrever `forge`, `pm`, `gates`, `wt` e `harness` sem ganho de comportamento.

## Decisão

Opção 1: **distribuição por sync no projeto**, sem plugins do marketplace.

**Regra crítica vira CLI ou git hook, não só texto.** A skill fica com o julgamento (o que fazer, como revisar). O CLI fica com a sequência, a verificação e a recusa (branch a partir de `origin/main`, gates verdes no SHA do push, Conventional Commits). As próximas issues do épico seguem esse corte: gates por SHA com `pre-push` e `commit-msg` (#2) e CLIs de fluxo (#3).

**Os CLIs continuam em Node 22, sem dependências** ([ADR 0001](0001-scripts-sem-dependencias-npm.md)).

**Handoff entre agentes sem memória externa:** `harness resume` (git, último gates e `progress.json`) mais um diário por issue em `.harness/journal/<issue>.md`, fora do git (#4). Memória externa fica para depois, como camada opcional.

### Plano do piloto

- **Escopo:** só um projeto consumidor migra para o `portable-harness`. Os demais seguem no marketplace do `agent-harness`, que fica intacto durante o piloto.
- **Prazo:** até 2026-11-06 (uma semana).
- **Critério de sucesso:** no projeto piloto, uma issue vai até o PR e o merge começando no Claude Code e terminando no OpenCode, com o guard, os git hooks e os gates valendo nos dois.
- **Fim do piloto:** com sucesso, o `portable-harness` substitui o `agent-harness`, os outros projetos migram e o marketplace é aposentado. Sem sucesso, o que funcionou volta para o `agent-harness`. Os dois repos não seguem vivos indefinidamente.
- **Correções no meio do caminho:** o que for corrigido no `agent-harness` entra aqui por `git merge upstream/main`.

## Consequências

- **Melhora:** todo agente segue as mesmas regras do mesmo commit, e trocar de agente no meio da tarefa não muda o processo. As regras críticas passam a valer também para modelos que ignoram texto.
- **Piora:** cada projeto carrega uma cópia do harness, e o diff de um sync pode ser grande. Atualizar deixa de ser automático: alguém precisa rodar o sync e commitar.
- **Passa a exigir:** toda regra nova decide se é julgamento (skill) ou garantia (CLI ou hook). O sync precisa gerar o adaptador de cada ferramenta suportada (#5), e o `harness doctor` precisa detectar cópia desatualizada.
- **Risco do prazo:** uma semana para #2 a #6 só cabe com o escopo mínimo de cada issue. O que o critério de sucesso não exigir vira issue para depois do piloto.

## Evidência

```bash
opencode --version
```

`opencode v2.0.31` (2026-10-30). Os pontos de extensão citados no contexto (leitura de `AGENTS.md` e `.claude/skills`, `tool.execute.before`, `permission.bash`) foram levantados para essa versão e ainda não foram exercitados por um adaptador; a #5 confirma na prática. O critério de sucesso acima é a evidência que fecha o piloto, registrada na issue #6.

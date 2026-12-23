# 0008. OK de merge que vale até o merge e `autonomy.roots` só com repo de harness

- **Status:** aceita
- **Data:** 2026-11-18
- **Relacionada a:** #265; altera em parte o [ADR 0005](0005-guarda-aprova-dentro-do-workspace.md); [docs/hooks.md](../hooks.md#autonomia-no-workspace)

## Contexto

O [ADR 0005](0005-guarda-aprova-dentro-do-workspace.md) deixou o guard aprovar o que fica dentro do workspace e pedir OK para merge e para o que sai dele. Um projeto consumidor mediu os pedidos de confirmação de uma tarde de trabalho em épicos: 21 pedidos, todos do guard e nenhum do Claude Code. Parte deles já tinha saída aqui (sub-PR com `--base` na epic branch, `autonomy.roots`). Sobraram quatro causas:

- **O OK de merge se perdia.** O hook olhava só a última mensagem humana. Bastava o usuário aprovar o merge e mandar outra mensagem, ou a sessão compactar o contexto, para o guard pedir o OK de novo.
- **`autonomy.roots` aceitava qualquer pasta e ignorava os worktrees dela.** Uma pasta mal posta abria autonomia sem as regras de fluxo de um repo, e o worktree `../<repo>-<nº>` do repo listado ficava fora do workspace.
- **Repo de infra em `roots` perdia o guard de infra.** O hook do plugin `infra` lê a config do projeto da sessão (`CLAUDE_PROJECT_DIR`), não a da raiz. Numa sessão de app com um repo de infra em `roots`, o flow aprovava `docker compose`, `rm` e edições lá sem o guard de infra daquele repo.
- **Skill e regra do projeto contavam como arquivo de controle.** Tudo em `.claude/` ficava fora da aprovação automática, então editar uma skill ou criar a pasta `references/` dela pedia confirmação.

Um `ask` do hook vence as regras de allow do `settings.json`, então a saída é mudar o guard, não as permissões. O que não muda: os repos estão no plano Free, sem proteção de branch, e o guard é a única barreira dos agentes no merge.

## Opções consideradas

1. **Ajustar o guard nos quatro pontos e manter a barreira do merge.** Tira os pedidos repetidos sem mudar o que chega à integração sem OK.
2. **`merge.approval: "release-only"`.** Tira o pedido de todo merge na integração, inclusive do PR final do épico. Perde a barreira onde o código passa a valer.
3. **Modo sandbox (`HARNESS_AUTONOMY=sandbox`).** Aprova quase tudo, mas pede máquina isolada e, por decisão, não libera merge sem OK.
4. **Amarrar o OK de merge ao repo citado na mensagem.** Fecha a colisão de números entre repos, mas quase ninguém escreve "pode mesclar o #12 do repo X": o OK deixaria de casar e o pedido repetido voltaria.

## Decisão

Opção 1, em quatro mudanças.

**O OK de merge no chat vale até o merge.** O hook percorre as mensagens humanas da mais nova para a mais antiga (`approvedIn`, em `lib/approval.mjs`). A primeira que trata do merge daquele PR decide: se autoriza, o merge passa, mesmo com outras mensagens depois; se manda parar, não passa. Como o OK agora dura a sessão, a revogação falha para o lado seguro: um pedido de parar ("espera, achei um bug", "pare tudo", "cancela") desfaz o OK mesmo sem citar o PR nem a palavra merge, e uma negativa ("não", "don't") desfaz quando cita o PR ou fala de merge. Só um "não" sobre outro assunto e um pedido que cita outro PR não revogam. Pelo mesmo motivo, pergunta (`?`) e número colado em branch ou link (`feat/11`, `pull/11`) deixam de contar como autorização. Resultado de ferramenta, resumo de compactação e mensagem de subagente não contam como mensagem humana. A busca não é cortada no último merge: PR já mesclado falha no `forge pr merge`, que exige o PR aberto.

**`autonomy.roots` só aceita repo com harness, e os worktrees dele entram junto.** Vale a raiz de um checkout git com `.harness/config.json` (`siblingRepos`, em `lib/autonomy.mjs`); o resto é ignorado, inclusive raiz ampla (o home ou um ancestral). Cada raiz válida passa por `workspaceRoots`. Os caminhos são relativos ao checkout principal, para a sessão num worktree resolver igual.

**Raiz com guard de infra fica fora do workspace.** Conta a seção `infra.guard` (sem `enabled: false`) ou o plugin `infra` habilitado no `.claude/settings.json` ou no `settings.local.json` da raiz, porque aqui o hook de infra roda com o plugin habilitado mesmo sem a seção. Config ilegível conta como ligado. Lá nada é aprovado sozinho: segue o prompt do Claude Code.

**`forge issue create|comment|link --repo X` passa quando `X` é o remoto de uma raiz válida** (`ctx.trustedRepos`), inclusive da que tem guard de infra: abrir issue não toca a máquina. Repo fora das raízes e `--repo` dinâmico continuam pedindo.

**O conteúdo de `.claude/skills/` e `.claude/rules/` não é arquivo de controle.** É instrução, não permissão, com duas ressalvas achadas no review. Primeira: o caminho passa a ser conferido também pelo real (`isControl`), porque um symlink dentro de `skills/` apontando para `.claude/` levaria aos settings. Segunda: o `SKILL.md` pode conceder ferramentas (`allowed-tools`), declarar `hooks` e executar comandos ao carregar (``!`cmd` ``). Edit ou Write cujo texto novo traz um desses não é aprovado sozinho; pelo Bash, onde o guard não vê o conteúdo, o `SKILL.md` e a entrada de arquivos de fora em `skills/` (`mv`, `cp`, `ln`, `tar`, `git mv`) seguem o prompt normal. Continuam controle `.claude/settings*.json`, hooks, agents, o resto de `.claude/` e as pastas `skills/` e `rules/` em si.

A opção 4 fica registrada como limitação, não como mudança.

## Consequências

- **Melhora:** o OK dado uma vez não é pedido de novo, o trabalho no worktree de um repo listado não para, e skill e regra do projeto são editadas como código.
- **Piora:** uma skill alterada por um agente muda o que os próximos agentes fazem, e o guard deixa de ser o lugar dessa conferência. A revisão passa a ser a do PR, como para qualquer código.
- **Limitação conhecida:** a ressalva do `SKILL.md` é por forma do comando, não por conteúdo: um caminho que o guard não acompanha (um script do workspace que grava o arquivo, `git checkout <ref> -- .claude/skills`) ainda põe um `SKILL.md` com `allowed-tools` sem confirmação. Vale a revisão do PR.
- **Limitação conhecida:** o plugin `infra` habilitado só no escopo do usuário não é visto na raiz; o repo de infra deve declarar `infra.guard`.
- **Limitação conhecida:** o OK de chat é por número de PR. Na mesma sessão, o OK para o `#12` de um repo vale para o `#12` de outro repo em `autonomy.roots`. O merge ainda exige que um OK exista para aquele número.
- **Passa a exigir:** quem usava `autonomy.roots` com uma pasta comum (dados de teste, por exemplo) perde a aprovação automática nela. A saída é pôr a pasta dentro do repo ou num temporário, ou liberar o caminho no `permissions.allow` do `settings.json`. O `harness doctor` avisa (`autonomy-roots`).
- Rodar o merge num comando só dele passa a ser a orientação do `/flow:merge` e do `/flow:epic`: encadeado, um trecho que pede OK segura a linha inteira.

## Evidência

```bash
node --test tests/flow.test.mjs --test-name-pattern "#265"
```

Os testes conferem: OK dado mensagens antes aprova e "espera o #N" revoga; resumo de compactação não conta; worktree de uma raiz entra no workspace; raiz sem `.git`, sem config ou com guard de infra não entra; issue no repo de uma raiz não pede confirmação; `Edit` em `.claude/skills/x/SKILL.md` é aprovado e em `.claude/settings.json` não; symlink dentro de `skills/` não chega aos settings; "espera, achei um bug" revoga; pergunta não autoriza.

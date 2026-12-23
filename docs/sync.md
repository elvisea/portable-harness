# Distribuição por sync (Claude Code e OpenCode)

Com `distribution.mode: "sync"` no `.harness/config.json`, o `harness init`/`sync` materializa o harness **dentro do repo**, versionado lá, em vez de ligar os plugins do marketplace. Assim Claude Code e OpenCode leem os mesmos arquivos do mesmo commit, e trocar de agente no meio da tarefa não muda as regras ([ADR 0013](adr/0013-sync-no-projeto-e-regras-criticas-em-cli.md)).

```json
{ "distribution": { "mode": "sync", "plugins": ["flow", "sdd", "qa", "stack"], "targets": ["claude", "opencode"] } }
```

`plugins` padrão: os do perfil. `targets` padrão: `claude` e `opencode`. Depois, `harness sync --yes` e commit (`chore(agents)`).

## O que é gerado

| Destino | Conteúdo |
| --- | --- |
| `.harness/plugins/<plugin>/{scripts,bin}` | CLIs (`forge`, `pm`, `gates`, `wt`, `contract-check`…) e as bibliotecas, na versão do harness que gerou |
| `.claude/skills/<nome>/` | skills e commands dos plugins como skills (`/flow:ship` → `/ship`). Claude Code, OpenCode e Cursor leem daqui. Command convertido leva `disable-model-invocation: true`: como antes, só o usuário dispara `/ship`, `/pr` e `/commit` No OpenCode, isso só tira a skill da lista do modelo: ele ainda pode carregá-la pela ferramenta `skill`, e o guard segue valendo nas ações. |
| `.claude/agents/<nome>.md` | agents do Claude Code |
| `.opencode/agents/<nome>.md` | os mesmos agents para o OpenCode (`mode: subagent`; sem `Edit`/`Bash` nas tools → `permission: deny`) |
| `.harness/plugins/<plugin>/references/` | referências comuns a várias skills do plugin |
| `.harness/plugins/<plugin>/templates/` | modelos citados pelas skills; template de teste e `biome.json` levam `.txt`: tire o sufixo ao copiar para o projeto |
| `.opencode/commands/<nome>.md` | os commands como `/nome` no OpenCode |
| `.opencode/plugins/harness-guard.js` | guards do OpenCode (`flow` e, se selecionado, `infra`) e PATH com os CLIs |
| `.claude/settings.json` → `hooks` | guard, session e stop apontando para `.harness/plugins/flow/scripts/hooks.mjs`; com `infra` em `plugins`, também o guard de infra (`.harness/plugins/infra/scripts/hooks.mjs`) |
| `opencode.json` → `permission.bash` | os denies do harness (`--force`, `--no-verify`) e `ask` para `forge pr merge` e `--skip-checks` |
| `.harness/manifest.json` | o que o sync gerou, com o hash de cada arquivo, e o repo de origem (`source`), que o `forge harness-repo` lê no lugar do marketplace |

- **Plugins:** `distribution.plugins` ou os do perfil. Plugin de overlay (`nome@outro-marketplace`) não está no harness: segue pelo marketplace, e o sync avisa.
- **Nomes:** nome repetido entre plugins selecionados vira `<plugin>-<nome>` nos dois (por exemplo, `review` do `flow` e do `infra`). Nome de comando nativo do Claude Code também ganha o prefixo: `review` vira `flow-review`, `security` vira `qa-security`, `loop` vira `sdd-loop` e `debug` vira `flow-debug`.
- **Git hooks:** o `pre-push` e o `commit-msg` chamam a cópia do repo, `"$(git rev-parse --show-toplevel)/.harness/plugins/flow/scripts/githook.mjs"`, e não o clone do harness. Valem em qualquer máquina, caminho e worktree. Numa branch que ainda não tem a cópia, o hook avisa e deixa passar, porque o `.git/hooks` é o mesmo de todas as branches e bloquear travaria todo commit nela. Antes de mesclar o sync na branch de integração, a proteção vale só nas branches que já têm a cópia. Sem o `flow` em `plugins`, os hooks usam o clone do harness.
- **Referências traduzidas:** `/flow:x` vira `/x`, `sdd:spec` vira `spec` e `${CLAUDE_PLUGIN_ROOT}` vira `.harness/plugins/<plugin>`. Referência a um plugin fora do perfil fica como está.
- **Bloco do `AGENTS.md`:** no modo sync, ele diz que o harness está versionado no repo e onde ficam os CLIs.

## O que o sync nunca faz

- **Sobrescrever arquivo do projeto.** Se o caminho já existe e não está no manifesto, ele avisa (`é do projeto: não sobrescrito`) e deixa como está. Commands e skills próprios do projeto, como `.claude/commands/scaffold-feature.md`, não são tocados.
- **Sobrescrever arquivo gerado e editado à mão.** Se o hash não bate com o manifesto, ele avisa, e o `harness doctor` acusa `cópia do harness sem edição à mão`. Leve a mudança para o harness ou para um arquivo do projeto.
- **Apagar o que não gerou.** Plugin que sai do perfil tem os arquivos dele apagados só se estiverem iguais ao manifesto.
- **Substituir o `.claude/settings.json` e o `opencode.json`.** Ele mescla: permissões do projeto, `worktree.baseRef` e hooks do projeto no mesmo evento ficam; saem só o marketplace e os `enabledPlugins` do harness.

O `harness doctor` no modo sync confere a cópia (editada, desatualizada, arquivo do projeto no caminho) no lugar dos plugins instalados.

## O que ainda não funciona no modo sync

- **`harness agent`** (a fábrica, [factory.md](factory.md)): o runner instala os plugins pelo marketplace. No modo sync, o comando recusa com essa explicação.

## Guard no OpenCode

O plugin usa a API v2 do OpenCode (`export default { id, setup }`). Ele transforma cada ferramenta (a de shell, reconhecida pelo campo `command`, além de `read`, `edit`, `write`, `glob` e `grep`) no payload do `PreToolUse` e chama o mesmo `hooks.mjs guard` do Claude Code. Para conferir que ele carregou, rode `opencode debug agents` e depois `opencode plugin list` no repo: a linha do `harness-guard.js` precisa ter o ID `agent-harness.guard`. Com ID `-`, o OpenCode achou o arquivo e recusou (veja `~/.local/share/opencode/log/opencode.log`). `No plugins found` só quer dizer que o serviço ainda não carregou o projeto: repita o comando antes de investigar. A decisão é a mesma nos dois, e o teste `sync: o guard do OpenCode decide igual ao do Claude Code` garante isso.

- **Guard de infra:** com `infra` em `plugins`, cada ferramenta passa também pelo guard de infra, com a mesma config (`infra.guard`). Basta um dos dois negar ou pedir confirmação para bloquear.
- **Ferramenta sem equivalente** no Claude Code (`patch`, por exemplo): bloqueia se os argumentos citarem o guard ou as permissões. As que só carregam texto (`subagent`, `skill`, `question`, `webfetch`, `websearch`) ficam de fora: o prompt de um subagent pode citar `.harness/review.md`, e as ferramentas que ele chamar passam pelo guard.
- **Editar o próprio guard** (`.opencode/`, `opencode.json`, `.harness/plugins/`, manifesto, config, settings), pela edição ou pelo shell (`rm`, `mv`, `sed -i`, redirecionamento, `git checkout --`, `node -e`), pede confirmação; no OpenCode, bloqueia. Ler esses arquivos passa.
- **`deny`:** o plugin lança o erro com o motivo, e a ferramenta não roda.
- **`ask`:** também bloqueia, porque um plugin do OpenCode não abre confirmação. O que precisa de OK (merge, push forçado fora da proteção, `--skip-checks`) o usuário roda ele mesmo num terminal fora do OpenCode. No 2.0.31, `!comando` não vai direto ao shell: chega ao modelo como mensagem, então não serve para isso nem para `forge resume`.
- **`opencode --auto`:** aprova tudo que não é negado. As regras `deny` do `opencode.json` e o guard continuam valendo.

## Ajuste manual na troca

- **Plugins do marketplace:** desligue no Claude Code (`/plugin`) os plugins do harness que estavam instalados no escopo do projeto. O sync já tira a declaração do `.claude/settings.json`.
- **CI e release:** acrescente `.agents/**` e `.opencode/**` ao `paths-ignore`, para o diff de um sync não disparar a CI.
- **`AGENTS.md`:** reescreva o que estiver fora do bloco gerenciado e citar os plugins.
- **Terminal:** os CLIs ficam em `.harness/plugins/flow/bin`. O hook de sessão do Claude e o plugin do OpenCode os põem no PATH; no terminal, acrescente a pasta ao PATH.
- **`harness` no PATH:** o `sync` e o `doctor` rodam do clone do harness (`node <clone>/cli/harness.mjs`). Na sessão de um agente, o `harness` da cópia vem primeiro: ele repassa o `resume` e recusa o resto, em vez de cair num CLI global de outra versão. No terminal, um `harness sync` global sem suporte a `distribution` religa os plugins no `.claude/settings.json`: confira o `which harness`.
- **Formatadores:** com Prettier, o sync mantém os caminhos gerados no `.prettierignore`. Com Biome, ele só avisa: acrescente-os à mão ao `files.includes` do `biome.json`. Com `jscpd` no `dup:check`, ignore `.claude`, `.opencode` e `.harness`: as cópias do mesmo agent contam como clones, e um sync reprovaria o gate.

Na retomada, use `forge resume`: ele roda só com a cópia do repo, sem rede e sem `gh`.

Codex e Cursor ainda não têm adapter. O que cada agente suporta, com a evidência, e como adicionar outro: [adapters.md](adapters.md).

# Adapters: o que é de cada agente no modo sync

No [modo sync](sync.md), o harness tem um núcleo que não decide nada pelo nome do agente e um **adapter** por agente, em `cli/lib/adapters/`. O núcleo decide o que copiar, como nomear e o que não sobrescrever. O adapter traduz para o formato do agente e declara o que ele não consegue fazer. A decisão está no [ADR 0014](adr/0014-um-adapter-por-agente-com-capacidades-declaradas.md).

| Parte | Onde fica |
| --- | --- |
| Skills, CLIs, scripts, manifesto e plano do sync | núcleo: `cli/lib/distribute.mjs` |
| Formato dos agents e commands, plugin do guard, configuração própria | adapter: `cli/lib/adapters/<agente>.mjs` |
| Contrato, lista de capacidades e registro | `cli/lib/adapters/index.mjs` |

O projeto escolhe os agentes em `distribution.targets` (`.harness/config.json`).

## Níveis de portabilidade

| Nível | O que o agente consegue | Sem ele |
| --- | --- | --- |
| **Instruções** | ler as regras, as skills e os subagents | trabalha sem o fluxo do projeto |
| **Ferramentas** | rodar `forge`, `pm`, `gates` e `wt` | sabe o que fazer, mas não tem com quê |
| **Proteção** | estar sujeito ao guard, aos gates e às permissões | nada impede uma ação perigosa além da boa vontade do modelo |

Um agente que só lê o `AGENTS.md` está no primeiro nível. Os git hooks (`pre-push`, `commit-msg`) e o `forge pr create`, que exige gates verdes, valem para qualquer agente e também para pessoas, mas só cobrem git e PR: não impedem a leitura de um `.env` nem um `rm -rf`.

## Capacidades

Cada capacidade tem um de três estados:

- **suportada:** há evidência, que pode ser um teste ou um uso real registrado. A lista abaixo diz qual.
- **não suportada:** o agente não oferece ou o adapter não implementa. A nota diz o que vale no lugar.
- **não avaliada:** ninguém provou. Não conte com ela.

Na dúvida, é não avaliada. `harness adapters` mostra esta matriz, e o `harness doctor` mostra as lacunas dos agentes do projeto.

<!-- matriz:início (gerada por `harness adapters`; o teste cobra) -->

| Nível | Capacidade | Claude Code | OpenCode | Codex |
| --- | --- | --- | --- | --- |
| instruções | Skills do harness | não avaliada | suportada | suportada |
| instruções | Commands disparados pelo usuário | suportada | suportada | suportada |
| instruções | Subagents (`code-reviewer`, `evaluator`) | não avaliada | suportada | suportada |
| instruções | Contexto no início da sessão | suportada | não suportada | suportada |
| ferramentas | CLIs no PATH da sessão | suportada | suportada | não suportada |
| proteção | Guard no shell e na edição de arquivos | suportada | suportada | suportada |
| proteção | Confirmação do usuário pedida pelo guard | não avaliada | não suportada | não suportada |
| proteção | Gates rápidos ao encerrar | não avaliada | não suportada | suportada |
| proteção | Bloqueio pelas permissões nativas | não avaliada | não avaliada | suportada |

### Claude Code

Versão testada: não registrada. Alvo `claude`, ligado por padrão.

- **Skills do harness** (não avaliada): o piloto usou só commands (`/start`, commit e gates); falta registrar o modelo carregando uma skill da cópia.
- **Commands disparados pelo usuário** (suportada): piloto (#6): `/start` pela skill gerada. Viram skills que só o usuário dispara.
- **Subagents (`code-reviewer`, `evaluator`)** (não avaliada): o arquivo é o do plugin, sem mudança de formato; falta uma sessão registrada em modo sync.
- **Contexto no início da sessão** (suportada): teste que roda o hook de sessão gravado no `.claude/settings.json`.
- **CLIs no PATH da sessão** (suportada): teste do hook de sessão, que grava o PATH no `CLAUDE_ENV_FILE`.
- **Guard no shell e na edição de arquivos** (suportada): testes que rodam os comandos gravados no `.claude/settings.json` (`flow` e `infra`). Não vê o que um script faz (`node x.mjs`) nem ferramentas de MCP.
- **Confirmação do usuário pedida pelo guard** (não avaliada): o hook responde `ask` (teste); falta registrar a confirmação abrindo numa sessão em modo sync.
- **Gates rápidos ao encerrar** (não avaliada): o hook é gravado; falta uma sessão registrada em modo sync.
- **Bloqueio pelas permissões nativas** (não avaliada): as regras de `permissions.deny` são gravadas; falta provar que barram sem o guard.

### OpenCode

Versão testada: 2.0.31. Alvo `opencode`, ligado por padrão.

- **Skills do harness** (suportada): piloto (#6): `release-check` e `merge` pela ferramenta `skill`.
- **Commands disparados pelo usuário** (suportada): piloto (#6): `/pr` e `/flow-review`; teste com o OpenCode instalado.
- **Subagents (`code-reviewer`, `evaluator`)** (suportada): piloto (#6): `code-reviewer` como subagent.
- **Contexto no início da sessão** (não suportada): sem hook de sessão no adapter: o bloco do `AGENTS.md` manda rodar `forge resume`.
- **CLIs no PATH da sessão** (suportada): piloto (#6): `forge` e `gates` da cópia; teste do `shell.create.before`.
- **Guard no shell e na edição de arquivos** (suportada): piloto (#6), inclusive dentro de subagent; teste de paridade com o Claude Code. Não vê o que um script faz (`node x.mjs`).
- **Confirmação do usuário pedida pelo guard** (não suportada): um plugin não abre confirmação: o que pediria OK é bloqueado, e o usuário roda num terminal fora do OpenCode.
- **Gates rápidos ao encerrar** (não suportada): o adapter não roda gates ao encerrar: vale o `forge pr create`, que exige gates verdes no HEAD.
- **Bloqueio pelas permissões nativas** (não avaliada): as regras do `opencode.json` são gravadas; no teste, quem barrou foi o plugin (#25).

### Codex

Versão testada: 0.166.0 e 0.180.0. Alvo `codex`.

- **Skills do harness** (suportada): teste com o Codex instalado (`tests/codex.e2e.test.mjs`). Da 0.176 em diante, o modelo vê só o nome das skills: chame com `$nome` ou ligue as descrições com `omit_skill_descriptions = false` em `[features]` no `~/.codex/config.toml`.
- **Commands disparados pelo usuário** (suportada): teste com o Codex instalado (`tests/codex.e2e.test.mjs`). Viram skills que só o usuário dispara, com `$nome`.
- **Subagents (`code-reviewer`, `evaluator`)** (suportada): teste com o Codex instalado (`tests/codex.e2e.test.mjs`). Herdam as permissões da sessão: o limite de ferramentas do agent (só leitura) é instrução, não bloqueio.
- **Contexto no início da sessão** (suportada): teste com o Codex instalado (`tests/codex.e2e.test.mjs`).
- **CLIs no PATH da sessão** (não suportada): um hook do Codex não muda o PATH: o contexto da sessão manda o modelo exportá-lo no comando.
- **Guard no shell e na edição de arquivos** (suportada): teste com o Codex instalado (`tests/codex.e2e.test.mjs`), também em subagent e em code mode. Só depois que o usuário confiar nos hooks (`/hooks`); até lá o Codex os pula. Não vê o que um script faz, ferramentas de MCP, o `workdir` do comando nem o que é digitado num processo já aberto.
- **Confirmação do usuário pedida pelo guard** (não suportada): o Codex ignora `ask` e roda o comando: o adapter bloqueia, e o usuário roda num terminal fora do Codex.
- **Gates rápidos ao encerrar** (suportada): teste com o Codex instalado (`tests/codex.e2e.test.mjs`).
- **Bloqueio pelas permissões nativas** (suportada): teste com o Codex instalado (`tests/codex.e2e.test.mjs`), com os hooks desligados. Só push forçado e `--no-verify`, e só quando a flag vem logo depois do subcomando.

<!-- matriz:fim -->

O Cursor não tem adapter: recebe uma regra (`.cursor/rules/`), roda os CLIs pelo terminal e **não tem guard**. O Grok Build e os outros também não têm.

## Adicionar um agente

1. Leia a documentação oficial do agente e instale uma versão para testar. Anote a versão em `testedWith`.
2. Crie `cli/lib/adapters/<agente>.mjs` com o contrato de `index.mjs` e `byDefault: false`: o sync não pode mudar um projeto que não pediu o agente.
3. Declare **todas** as capacidades. Comece com `unassessed` e só passe para `supported` com a evidência na mão.
4. Registre em `ADAPTERS` e no `enum` de `distribution.targets` (`templates/harness/config.schema.json`).
5. Em `protectedPaths`, liste os arquivos que desligariam a proteção, e acrescente-os a `GUARD_FILE`, `GUARD_PATH_IN_TEXT` e `CONTROL_FILE` (`plugins/flow/scripts/lib/autonomy.mjs`). O teste cobra os três.
6. Teste a paridade do guard com o Claude Code e rode o agente de verdade contra o que foi gerado. O `tests/codex.e2e.test.mjs` mostra como fazer isso sem conta, com um servidor local no papel do modelo. O roteiro precisa ser inofensivo mesmo se o guard falhar.
   Confira três respostas do agente: o que ele faz com `ask`, com um hook que falha e com um hook que o usuário não aprovou. No Codex, as três deixam a ferramenta rodar.
7. Atualize a matriz acima com a saída de `harness adapters` e rode `gates`.

Se o núcleo precisar de um `if` com o nome do agente, o contrato está incompleto: amplie o contrato.

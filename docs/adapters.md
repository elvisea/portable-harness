# Adapters: o que é de cada agente no modo sync

No [modo sync](sync.md), o harness tem um núcleo que não decide nada pelo nome do agente e um **adapter** por agente, em `cli/lib/adapters/`. O núcleo decide o que copiar, como nomear e o que não sobrescrever. O adapter traduz para o formato do agente e declara o que ele não consegue fazer. A decisão está no [ADR 0014](adr/0014-um-adapter-por-agente-com-capacidades-declaradas.md).

| Parte | Onde fica |
| --- | --- |
| Skills, CLIs, scripts, manifesto e plano do sync | núcleo: `cli/lib/distribute.mjs` |
| Formato dos agents e commands, plugin do guard, configuração própria | adapter: `cli/lib/adapters/<agente>.mjs` |
| Contrato, lista de capacidades e registro | `cli/lib/adapters/index.mjs` |

O projeto escolhe os agentes em `distribution.targets` (`.harness/config.json`).

## Capacidades

Cada capacidade tem um de três estados:

- **suportada:** há evidência, que pode ser um teste ou um uso real registrado. A lista abaixo diz qual.
- **não suportada:** o agente não oferece ou o adapter não implementa. A nota diz o que vale no lugar.
- **não avaliada:** ninguém provou. Não conte com ela.

Na dúvida, é não avaliada. `harness adapters` mostra esta matriz, e o `harness doctor` mostra as lacunas dos agentes do projeto.

<!-- matriz:início (gerada por `harness adapters`; o teste cobra) -->

| Capacidade | Claude Code | OpenCode |
| --- | --- | --- |
| Skills do harness | não avaliada | suportada |
| Commands disparados pelo usuário | suportada | suportada |
| Subagents (`code-reviewer`, `evaluator`) | não avaliada | suportada |
| Guard antes de cada ferramenta | suportada | suportada |
| Confirmação do usuário pedida pelo guard | não avaliada | não suportada |
| Contexto no início da sessão | suportada | não suportada |
| Gates rápidos ao encerrar | não avaliada | não suportada |
| CLIs no PATH da sessão | suportada | suportada |
| Bloqueio pelas permissões nativas | não avaliada | não avaliada |

### Claude Code

Versão testada: não registrada. Alvo `claude`, ligado por padrão.

- **Skills do harness** (não avaliada): o piloto usou só commands (`/start`, commit e gates); falta registrar o modelo carregando uma skill da cópia.
- **Commands disparados pelo usuário** (suportada): piloto (#6): `/start` pela skill gerada. Viram skills que só o usuário dispara.
- **Subagents (`code-reviewer`, `evaluator`)** (não avaliada): o arquivo é o do plugin, sem mudança de formato; falta uma sessão registrada em modo sync.
- **Guard antes de cada ferramenta** (suportada): testes que rodam os comandos gravados no `.claude/settings.json` (`flow` e `infra`).
- **Confirmação do usuário pedida pelo guard** (não avaliada): o hook responde `ask` (teste); falta registrar a confirmação abrindo numa sessão em modo sync.
- **Contexto no início da sessão** (suportada): teste que roda o hook de sessão gravado no `.claude/settings.json`.
- **Gates rápidos ao encerrar** (não avaliada): o hook é gravado; falta uma sessão registrada em modo sync.
- **CLIs no PATH da sessão** (suportada): teste do hook de sessão, que grava o PATH no `CLAUDE_ENV_FILE`.
- **Bloqueio pelas permissões nativas** (não avaliada): as regras de `permissions.deny` são gravadas; falta provar que barram sem o guard.

### OpenCode

Versão testada: 2.0.31. Alvo `opencode`, ligado por padrão.

- **Skills do harness** (suportada): piloto (#6): `release-check` e `merge` pela ferramenta `skill`.
- **Commands disparados pelo usuário** (suportada): piloto (#6): `/pr` e `/flow-review`; teste com o OpenCode instalado.
- **Subagents (`code-reviewer`, `evaluator`)** (suportada): piloto (#6): `code-reviewer` como subagent.
- **Guard antes de cada ferramenta** (suportada): piloto (#6), inclusive dentro de subagent; teste de paridade com o Claude Code.
- **Confirmação do usuário pedida pelo guard** (não suportada): um plugin não abre confirmação: o que pediria OK é bloqueado, e o usuário roda num terminal fora do OpenCode.
- **Contexto no início da sessão** (não suportada): sem hook de sessão no adapter: o bloco do `AGENTS.md` manda rodar `forge resume`.
- **Gates rápidos ao encerrar** (não suportada): o adapter não roda gates ao encerrar: vale o `forge pr create`, que exige gates verdes no HEAD.
- **CLIs no PATH da sessão** (suportada): piloto (#6): `forge` e `gates` da cópia; teste do `shell.create.before`.
- **Bloqueio pelas permissões nativas** (não avaliada): as regras do `opencode.json` são gravadas; no teste, quem barrou foi o plugin (#25).

<!-- matriz:fim -->

Cursor e Codex não têm adapter. O Cursor recebe uma regra (`.cursor/rules/`) e o Codex lê o `AGENTS.md`; o guard do agente não vale neles, mas os git hooks e os CLIs, sim.

## Adicionar um agente

1. Leia a documentação oficial do agente e instale uma versão para testar. Anote a versão em `testedWith`.
2. Crie `cli/lib/adapters/<agente>.mjs` com o contrato de `index.mjs` e `byDefault: false`: o sync não pode mudar um projeto que não pediu o agente.
3. Declare **todas** as capacidades. Comece com `unassessed` e só passe para `supported` com a evidência na mão.
4. Registre em `ADAPTERS` e no `enum` de `distribution.targets` (`templates/harness/config.schema.json`).
5. Em `protectedPaths`, liste os arquivos que desligariam a proteção, e acrescente-os a `GUARD_FILE`, `GUARD_PATH_IN_TEXT` e `CONTROL_FILE` (`plugins/flow/scripts/lib/autonomy.mjs`). O teste cobra os três.
6. Teste a paridade do guard com o Claude Code, como `tests/harness.test.mjs` faz para o OpenCode.
7. Atualize a matriz acima com a saída de `harness adapters` e rode `gates`.

Se o núcleo precisar de um `if` com o nome do agente, o contrato está incompleto: amplie o contrato.

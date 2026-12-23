# 0015. Adapter do Codex, com guard que falha fechado

- **Status:** aceita
- **Data:** 2026-12-22
- **Relacionada a:** issue #30, [ADR 0014](0014-um-adapter-por-agente-com-capacidades-declaradas.md), `cli/lib/adapters/codex.mjs`

## Contexto

O ADR 0014 deixou uma prova pendente: um terceiro agente entrar sem condição por nome no núcleo. O Codex lê skills de `.agents/skills`, define subagents em TOML e tem hooks com o mesmo formato de entrada do Claude Code.

O formato igual engana. Testado no Codex 0.166.0, um hook que responde `permissionDecision: "ask"` é marcado como falho, e **o comando roda**. A documentação oficial diz o mesmo. Reaproveitar o guard sem tradução abriria tudo o que hoje pede confirmação: merge, edição do próprio guard, `--skip-checks`.

## Opções consideradas

1. **Adapter com uma ponte própria**, que traduz a resposta e bloqueia em caso de erro.
2. **Apontar o `.codex/hooks.json` direto para os `hooks.mjs` do Claude Code.** Menos código, mas `ask` e falha do hook deixam o comando passar.
3. **Só as regras nativas (`.codex/rules`).** Casam pelo começo do comando e não veem edição de arquivo.

## Decisão

Opção 1, com as regras nativas como segunda camada.

- `ask` vira bloqueio com instrução para o usuário rodar fora do Codex. Bloqueio, erro e prazo vencido saem com o código 2 e o motivo no stderr. O JSON no stdout foi descartado: o hook roda no shell do usuário, e um `.zshenv` que imprima algo fazia o Codex ignorar o bloqueio.
- `apply_patch` pelo shell é negado. O Codex aplica esse patch, e o guard não veria os arquivos.
- O script é achado subindo a partir da pasta da sessão, não por `git rev-parse`: um `git init` numa subpasta desligava o guard.
- O script do hook leva a impressão digital do código dos hooks e da config que o guard obedece; com diferença, shell e edição ficam bloqueados e nenhum hook roda o código alterado. Sem isso, um `node x.mjs` esvaziava o guard sem ele ver, como a revisão externa previu e o teste confirmou. A impressão fica em `.codex/`, que o sandbox padrão do Codex protege. O custo: mudar essas chaves da config pede um `harness sync`.
- O adapter tem `byDefault: false`.
- A evidência vem do Codex de verdade, contra um servidor local que faz o papel do modelo: sem conta, sem rede e na CI.

## O que o núcleo precisou mudar

O adapter não coube no contrato do ADR 0014 sem ajuste. O contrato mudou em um ponto, e nenhum `if` com nome de agente entrou no núcleo:

- **Pasta e sinal das skills viraram propriedade do adapter** (`skills: { dir, mention }`). Antes, `.claude/skills` e `/nome` estavam fixos no núcleo. `ownsSkills` saiu, porque passou a ser dedutível.
- A mescla de hooks do Claude Code foi para `shared.mjs`, porque o Codex usa o mesmo formato.
- O guard passou a proteger `.codex/`, como previsto no ADR 0014.

Os arquivos gerados para projetos que não pediram o Codex são os mesmos, fora as expressões do guard.

## Consequências

- **Melhora:** o contrato foi testado por um agente que não segue as convenções do Claude Code para skills e subagents. O guard vale no Codex, inclusive em subagent.
- **Piora:** com `claude` e `codex` juntos, as skills ficam duplicadas no repo.
- **Limite:** o guard reduz risco, não é fronteira de segurança: não vê o que um script faz, e um script que rode fora do sandbox, inclusive pelos gates ao encerrar, pode trocar o guard e a impressão digital juntos; a documentação do Codex diz o mesmo dos hooks. Ele só vale depois que o usuário confia nos hooks. O harness não tem como conferir isso, e o `codex exec` pula os hooks sem avisar.
- **Continua dependente do Claude Code:** a fonte das skills e dos agents. O TOML do Codex é traduzido desse formato com duas perdas: a lista de ferramentas do agent, que não tem equivalente, e o modelo, que é de outro fornecedor. Um formato neutro só se paga quando a tradução perder algo que importe.

## Evidência

```bash
node --test tests/codex.e2e.test.mjs    # precisa do codex instalado; senão, pula
node --test tests/adapters.test.mjs
```

O teste roda sem o sandbox do Codex, que não sobe dentro de outro, e aprova os hooks por flag. Falta provar o conjunto com o sandbox ligado e a aprovação pelo `/hooks`. O primeiro passou com o Codex 0.166.0 e o 0.180.0.

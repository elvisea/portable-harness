# 0014. Um adapter por agente, com capacidades declaradas

- **Status:** aceita
- **Data:** 2026-12-22
- **Relacionada a:** issue #28, [ADR 0013](0013-sync-no-projeto-e-regras-criticas-em-cli.md), `cli/lib/adapters/`

## Contexto

O modo sync gera arquivos para Claude Code e OpenCode. O que era de cada um ficava misturado ao núcleo: condições por agente em `distribute.mjs`, um caso à parte no `harness.mjs`, caminhos fixos nos ignores e os dois nomes escritos no bloco do `AGENTS.md`, mesmo em projeto que só usa um. Um terceiro agente exigiria mexer em todos esses lugares.

As limitações só existiam em prosa. O piloto mostrou que elas importam: o OpenCode não abre confirmação a partir de um plugin, e o `deny` do `opencode.json` nunca foi provado sozinho (#25).

O `agent-harness-blueprint`, um desenho sem implementação, propõe core neutro, adapters finos e capacidades declaradas só com base em evidência.

## Opções consideradas

1. **Adapter por agente, com contrato e capacidades em código.** Isola o que varia e permite testar o contrato. Custa uma indireção a mais no sync.
2. **Manter as condições no núcleo e documentar melhor.** Sem refatoração, mas o custo cresce a cada agente e a documentação diverge do código.
3. **Adotar o blueprint inteiro**, com manifesto JSON por adapter e skills em formato neutro. O manifesto JSON separaria a declaração do código que ela descreve. O formato neutro obrigaria a reescrever todas as skills, e a tradução atual já atende aos dois agentes.

## Decisão

Opção 1.

- `cli/lib/adapters/<agente>.mjs` exporta um objeto com o contrato de `index.mjs`. O núcleo percorre os adapters escolhidos em `distribution.targets`.
- Cada adapter declara todas as capacidades, em **três estados**: `supported` (exige `evidence`), `unsupported` e `unassessed` (exigem `note`). O blueprint usa booleano obrigatório, que não deixa dizer "não avaliada".
- Agente novo entra com `byDefault: false`.
- As skills continuam em `.claude/skills`, que os agentes atuais leem, e a fonte continua no formato de plugin do Claude Code.

O `.claude/settings.json` existe nos dois modos do harness e perde o marketplace no sync. O adapter marca isso com `bothModes`, e o núcleo o ajusta mesmo sem o alvo `claude`.

## Consequências

- **Melhora:** agente novo é um módulo, um registro, o id no schema e os caminhos dele no guard. As lacunas aparecem no `harness doctor` e em `harness adapters`, e a matriz da documentação não diverge do código.
- **Piora:** o guard precisa conhecer os arquivos de proteção de cada agente, e ele roda na cópia do projeto, sem acesso a `cli/`. A lista fica em dois lugares, e um teste cobra que o guard cubra tudo o que os adapters declaram.
- **Passa a exigir:** evidência para cada capacidade nova. Trocar a versão do agente pede repetir os testes e atualizar `testedWith`.
- **Falta provar:** o desenho foi extraído de dois agentes que já funcionavam. A prova é um terceiro (Codex) entrar sem mudança no núcleo.

## Evidência

```bash
node --test tests/adapters.test.mjs
```

O teste registra um agente fictício e gera os arquivos dele sem mudar o núcleo. Na refatoração, a saída do `harness init` em quatro combinações de plugins e alvos foi comparada antes e depois: mudaram só o comentário de origem do plugin do OpenCode e, em projeto com um alvo só, o texto do `AGENTS.md`, que deixou de citar o outro agente.

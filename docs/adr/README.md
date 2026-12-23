# Decisões de arquitetura (ADRs)

Decisões do próprio agent-harness que valem além de uma mudança. Registre novas com a skill `sdd:adr`. Toda mudança **major** (renomear command, mudar o formato da config) ou de arquitetura ganha um ADR.

| Nº | Decisão | Status |
| --- | --- | --- |
| [0001](0001-scripts-sem-dependencias-npm.md) | Escrever os scripts sem dependências npm | aceita |
| [0002](0002-nucleo-agnostico-e-overlays.md) | Manter o núcleo agnóstico e levar o específico para config e overlays | aceita |
| [0003](0003-suportar-so-github-como-forge.md) | Suportar só o GitHub como forge | aceita |
| [0004](0004-plugin-monorepo-opcional.md) | Suporte a monorepo como plugin opcional, sem alterar os existentes | aceita |
| [0005](0005-guarda-aprova-dentro-do-workspace.md) | O guard aprova sozinho o que fica dentro do workspace | aceita |
| [0006](0006-achados-dos-projetos-viram-issue-no-harness.md) | Achados dos projetos viram issue no harness, com revisão humana | aceita |
| [0007](0007-ci-em-um-job.md) | CI em um job por workflow | aceita |
| [0008](0008-ok-de-merge-duravel-e-raizes-validadas.md) | OK de merge que vale até o merge e `autonomy.roots` só com repo de harness | aceita |
| [0009](0009-transacao-nest-em-base-de-repository.md) | Transação do NestJS aberta por uma base única de repository | aceita |
| [0010](0010-regua-de-maturidade-de-dependencias.md) | Régua de maturidade em quatro anéis para adotar dependência nova | aceita |
| [0011](0011-modelo-falso-no-ambiente-de-avaliacao.md) | Avaliar feature de IA com o modelo falso do AI SDK trocado por configuração, travado fora do ambiente de avaliação | aceita |
| [0012](0012-design-system-mensuravel-no-fluxo.md) | Design system mensurável no fluxo de agentes, com o pacote compartilhado depois (regra de dois consumidores) | aceita |
| [0013](0013-sync-no-projeto-e-regras-criticas-em-cli.md) | Distribuir o harness por sync no projeto e levar as regras críticas para CLI | aceita |
| [0014](0014-um-adapter-por-agente-com-capacidades-declaradas.md) | Um adapter por agente, com capacidades declaradas em três estados | aceita |
| [0015](0015-adapter-do-codex-com-guard-que-falha-fechado.md) | Adapter do Codex, com guard que falha fechado | aceita |

# Overlays

O núcleo (`agent-harness`) é genérico. O que é de uma organização (board, composites de deploy, decisões de dependências) fica num **overlay**: um repo com o **perfil** de `harness init` e os poucos arquivos que precisam morar nos repos. Plugin próprio só se houver algo que não caiba no núcleo.

## Estrutura do overlay (ex.: `acme/acme-standards`)

O overlay guarda **só decisões da organização**. Tudo o que é genérico vem do núcleo.

```
acme-standards/
  harness-profile.json            # perfil para `harness init --profile ../acme-standards/harness-profile.json`
  shared/.harness/deps-policy.md  # decisões da org sobre dependências (vence a política central onde divergir)
  shared/.github/actions/…        # composites que PRECISAM morar no repo (o GitHub exige o caminho)
  shared-files.txt + scripts/sync.sh   # copiam só esses arquivos físicos para os repos
```

Um overlay **só precisa de plugin próprio** se tiver um command ou uma skill que não faça sentido no núcleo. Épico, triagem de dependências e merge com aprovação já são genéricos: `/flow:epic`, `qa:deps-update` + `harness deps` e `/flow:merge` com `merge.approval`.

### `harness-profile.json`

```json
{
  "plugins": ["sdd", "stack"],
  "config": {
    "board": { "type": "github-project", "owner": "acme", "number": 2 },
    "branches": { "integration": "develop", "production": "main", "epicPrefix": "epic/" },
    "deps": { "day": "monday", "cooldownDays": 7 }
  },
  "agentsNotes": "### Acme …"
}
```

- Os plugins vêm do marketplace `agent-harness` declarado no perfil padrão. Os ids (`flow@agent-harness`) são os mesmos em todos os projetos. Um perfil pode apontar `marketplaces.agent-harness` para outro repo, mas o Claude Code registra um marketplace por nome em cada máquina: duas fontes com o mesmo nome entram em conflito.
- `forge issue create` e `forge pr create` adicionam ao board configurado sozinhos. O contexto da organização vai no `agentsNotes`, dentro do bloco gerenciado do `AGENTS.md`, em vez de ser copiado em cada command.
- Os `ignore` de majors de cada repo ficam no `.harness/config.json` dele (`deps.ignoreMajors`). O `harness deps` gera o `dependabot.yml` e avisa se for perder algum `ignore` atual.

## Versionamento

- Cada plugin tem `version` no `plugin.json`, e quem instalou fica naquela versão até ela mudar. Para uma release, suba a versão, atualize o `CHANGELOG.md` e rode `claude plugin tag plugins/<p>`, que cria a tag `<p>--v<versão>`.
- Mudança que quebra (renomear command, mudar formato do `.harness/config.json`) = major, com nota de migração no CHANGELOG.

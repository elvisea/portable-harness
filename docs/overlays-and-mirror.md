# Overlays (ex.: Aerobi) e espelho

O núcleo (`elvisea/agent-harness`) é genérico. O que é de uma organização (board, composites de deploy, decisões de dependências) fica num **overlay**: um repo com o **perfil** de `harness init` e os poucos arquivos que precisam morar nos repos. Plugin próprio só se houver algo que não caiba no núcleo.

## Estrutura do overlay (ex.: `atzaero/aerobi-standards`)

O overlay guarda **só decisões da organização**. Tudo o que é genérico vem do núcleo.

```
aerobi-standards/
  harness-profile.json            # perfil para `harness init --profile ../aerobi-standards/harness-profile.json`
  shared/.harness/deps-policy.md  # decisões da org sobre dependências (vence a política central onde divergir)
  shared/.github/actions/…        # composites que PRECISAM morar no repo (o GitHub exige o caminho)
  shared-files.txt + scripts/sync.sh   # copiam só esses arquivos físicos para os repos
```

Um overlay **só precisa de plugin próprio** se tiver um command ou uma skill que não faça sentido no núcleo. Hoje a Aerobi não tem nenhum: o épico virou `/flow:epic` e a triagem do Dependabot virou `qa:deps-update` + `harness deps`.

### `harness-profile.json`

```json
{
  "marketplaces": { "agent-harness": { "source": "github", "repo": "atzaero/agent-harness" } },
  "plugins": ["sdd", "stack"],
  "config": {
    "board": { "type": "github-project", "owner": "atzaero", "number": 2 },
    "branches": { "integration": "develop", "production": "main", "epicPrefix": "epic/" },
    "deps": { "day": "monday", "cooldownDays": 7 }
  },
  "agentsNotes": "### Aerobi …"
}
```

- O marketplace do núcleo continua com o nome `agent-harness`, mas aponta para o **espelho** `atzaero/agent-harness`. Os ids dos plugins (`flow@agent-harness`) são os mesmos em todos os projetos.
- `forge pr create` adiciona o PR ao board `atzaero #2` sozinho. O bloco "Contexto atzaero" deixa de ser copiado em cada command.
- Os `ignore` de majors de cada repo ficam no `.harness/config.json` dele (`deps.ignoreMajors`). O `harness deps` gera o `dependabot.yml` e avisa se for perder algum `ignore` atual.

## Espelho `elvisea/agent-harness` → `atzaero/agent-harness`

A org Aerobi consome uma cópia **privada** que ela controla. Os membros da org leem pela permissão padrão (`read`) da org, sem convite.

### Como sincroniza: push duplo a partir do clone do harness

O clone onde o harness é editado (`~/projects/agent-harness`) envia cada `git push` para os dois repos:

```bash
git remote set-url --add --push origin https://github.com/elvisea/agent-harness.git
git remote set-url --add --push origin https://github.com/atzaero/agent-harness.git
git remote -v    # 1 fetch (elvisea) + 2 push (elvisea e atzaero)
```

- Não precisa de token, chave nem Action: usa as credenciais git de quem faz o push (precisa de escrita nos dois repos).
- Ao editar de outra máquina, configure o mesmo push duplo nela. Para conferir a sincronização, compare `git ls-remote <repo> main` dos dois.
- O espelho **não roda CI**: o job do `ci.yml` tem `if: github.repository == 'elvisea/agent-harness'`, para não gastar a cota de Actions da org.
- Por que não deploy key ou Action: a org tem deploy keys desabilitadas por política, e um token em secret precisaria ser criado e renovado à mão.

### Mesmo nome de marketplace, fontes diferentes

Os projetos pessoais declaram `agent-harness` → `elvisea/agent-harness`, e os da Aerobi declaram `agent-harness` → `atzaero/agent-harness` (perfil do overlay). O Claude Code registra o marketplace pelo nome, **na primeira vez** que o vê na máquina:

- quem tem acesso aos dois (o dono do harness) fica com o primeiro registrado. Tanto faz qual, porque o conteúdo é idêntico;
- quem só tem acesso à org registra a partir do `atzaero`.

Os ids dos plugins (`flow@agent-harness`) são os mesmos em todos os projetos.

## Versionamento

- Cada plugin tem `version` no `plugin.json`, e quem instalou fica naquela versão até ela mudar. Para uma release, suba a versão, atualize o `CHANGELOG.md` e rode `claude plugin tag plugins/<p>`, que cria a tag `<p>--v<versão>`.
- Mudança que quebra (renomear command, mudar formato do `.harness/config.json`) = major, com nota de migração no CHANGELOG.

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

Objetivo: a org Aerobi consome uma cópia que ela controla (acesso, auditoria) e que se atualiza sozinha.

### Opção recomendada: Gitea como relé (sem segredo no GitHub)

O Gitea do homelab já faz pull-mirror de repos do GitHub.

1. No Gitea: **New Migration → GitHub** → `elvisea/agent-harness`, marcar **This repository will be a mirror** (pull, intervalo de 10 min).
2. No repo espelhado: **Settings → Repository → Mirror settings → Push mirror** → `https://github.com/atzaero/agent-harness.git`, com usuário e um *fine-grained PAT* que tenha `contents: write` **só** nesse repo. Marque "sync on commit".
3. No GitHub, `atzaero/agent-harness` fica com a descrição "Espelho somente leitura de elvisea/agent-harness — não abra PR aqui", com branch protection bloqueando push de qualquer outra pessoa.

### Alternativa: GitHub Action no repo de origem

`.github/workflows/mirror.yml` com `on: push` e `git push --mirror https://x-access-token:${{ secrets.ATZAERO_MIRROR_TOKEN }}@github.com/atzaero/agent-harness.git`. É mais simples, mas guarda um token da org num repo pessoal.

### Verificação

Um commit em `elvisea/agent-harness` deve aparecer em `atzaero/agent-harness` em até ~10 minutos: compare `git ls-remote` dos dois. No projeto Aerobi, rode `claude plugin marketplace update agent-harness` (ou espere o auto-update).

## Versionamento

- Cada plugin tem `version` no `plugin.json`, e quem instalou fica naquela versão até ela mudar. Para uma release, suba a versão, atualize o `CHANGELOG.md` e rode `claude plugin tag plugins/<p>`, que cria a tag `<p>--v<versão>`.
- Mudança que quebra (renomear command, mudar formato do `.harness/config.json`) = major, com nota de migração no CHANGELOG.

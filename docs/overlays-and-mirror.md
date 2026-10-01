# Overlays (ex.: Aerobi) e espelho

O núcleo (`elvisea/agent-harness`) é genérico. O que é de uma organização (board, regras de epic, composites de deploy, política de dependências) fica num **overlay**, que é outro marketplace com um plugin próprio, mais um **perfil** de `harness init`.

## Estrutura do overlay (ex.: `atzaero/aerobi-standards`)

```
aerobi-standards/
  .claude-plugin/marketplace.json      # marketplace "aerobi" com o plugin "aerobi"
  plugins/aerobi/
    .claude-plugin/plugin.json
    skills/deps-policy/SKILL.md        # política de dependências da Aerobi (estende qa:deps-update)
    commands/epic.md                   # fluxo de epic branch (subissues → epic/<nº>)
    references/…                       # POLITICA.md, PLAYBOOK.md, MIGRACAO-DE-MAJOR.md
  harness-profile.json                 # perfil para `harness init --profile ../aerobi-standards/harness-profile.json`
  shared/.github/actions/…             # composites que PRECISAM morar no repo (o GitHub exige o caminho)
  scripts/sync.sh                      # continua, só para os arquivos que precisam de cópia física
```

### `harness-profile.json`

```json
{
  "marketplaces": {
    "agent-harness": { "source": "github", "repo": "atzaero/agent-harness" },
    "aerobi": { "source": "github", "repo": "atzaero/aerobi-standards" }
  },
  "plugins": ["sdd", "stack", "aerobi@aerobi"],
  "config": {
    "board": { "type": "github-project", "owner": "atzaero", "number": 2 },
    "branches": { "integration": "develop", "production": "main", "epicPrefix": "epic/" }
  },
  "agentsNotes": "### Aerobi\n- Issues sempre qualificadas (`atzaero/aerobi#123`).\n- Dependências: política em `aerobi:deps-policy`."
}
```

- O marketplace do núcleo continua com o nome `agent-harness`, mas aponta para o **espelho** `atzaero/agent-harness`. Os ids dos plugins (`flow@agent-harness`) são os mesmos em todos os projetos.
- `forge pr create` adiciona o PR ao board `atzaero #2` sozinho. O bloco "Contexto atzaero" deixa de ser copiado em cada command.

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

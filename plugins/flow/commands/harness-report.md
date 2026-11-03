---
description: Registra no repo do harness os achados pendentes em .harness/.findings.jsonl — busca duplicata, comenta "+1" ou abre issue from-project, liga o achado e esvazia o registro. Pede OK no chat antes de criar.
argument-hint: "[id do achado; padrão: todos os pendentes]"
---

# Registrar achados no harness

Leva para o harness os achados que a skill `harness-feedback` anotou. O `/flow:pr` chama este procedimento quando há achados; use direto para registrar sem esperar o PR.

`findings` abaixo é `node "${CLAUDE_PLUGIN_ROOT}/scripts/findings.mjs"` (se `${CLAUDE_PLUGIN_ROOT}` não estiver expandido, use o caminho absoluto deste command + `../scripts/findings.mjs`).

## 1. Ler os pendentes e o destino

```bash
findings list --json
forge harness-repo          # repo do harness, pelo marketplace do .claude/settings.json
```

- Sem achados: informe e pare.
- `forge harness-repo` com erro (sem marketplace declarado, outro host): informe o erro e pare. Nunca escreva o repo à mão.
- Este repo **é** o harness (`forge harness-repo` igual ao `forge info`.repo): o achado vira issue normal daqui, sem a label.

## 2. Pedir OK, uma vez

Mostre ao usuário a lista (o que aconteceu, origem, contorno) e o repo de destino, e pergunte **uma vez** se registra todos, alguns ou nenhum.

- Sem usuário presente (épico autônomo, `/flow:ship` sem ninguém no chat): **não crie nada em outro repo**. Os achados ficam no registro e na seção do PR. Pare aqui.
- "Nenhum": esvazie o registro (`findings clear`) e pare. A recusa também é uma decisão.

## 3. Buscar duplicata

Para cada achado aprovado, procure issue `from-project` aberta ou fechada com o mesmo problema, pelo título e pelo arquivo citado em `source`:

```bash
forge issue list --repo <harness> --label from-project --state all --search "<palavra-chave do título>" --json
forge issue list --repo <harness> --label from-project --state all --search "<arquivo de source>" --json
```

Leia as candidatas (`forge issue view N --repo <harness>`) antes de decidir. Mesmo problema = duplicata, mesmo que o título seja outro.

## 4. Comentar ou criar

**Duplicata aberta:** comente, em vez de abrir outra:

```bash
forge issue comment N --repo <harness> --body-file - <<'EOF'
+1 <owner/repo do projeto>, versões: flow 0.x.y, sdd 0.x.y.
<o que aconteceu, em uma linha, se acrescenta algo>
EOF
```

Duplicata **fechada**: o problema voltou ou a versão do projeto ainda não tem a correção. Confira a versão; se ela já inclui a correção, abra issue nova citando a antiga.

**Sem duplicata:** abra a issue com a label `from-project`:

```bash
forge issue create --repo <harness> --label from-project --title "fix(<plugin>): <problema>" --body-file - <<'EOF'
## Problema
<o que aconteceu: comando, saída, esperado>

## Causa
<o que se sabe da causa no harness: arquivo, regra, instrução; "não investigada" se for o caso>

## Proposta
<correção sugerida; achado de skill: caso de eval que reproduz o erro antes do fix>

## Critérios de aceite
- [ ] <comportamento esperado verificável>

---
Origem: <owner/repo do projeto>, issue #<projectIssue>, versões: <flow 0.x.y, …>. Contorno usado: <workaround>.
EOF
```

O tipo do título é `fix` para defeito e `feat` para lacuna. Sem segredo, `.env`, URL interna ou dado pessoal no corpo.

## 5. Ligar e esvaziar

Para cada achado registrado (criado ou comentado):

```bash
findings link <id> <harness>#<N>     # preenche o marcador harness-workaround nos arquivos rastreados
```

Os marcadores preenchidos são mudança do projeto: entram no commit da tarefa (`/flow:commit`). Depois, esvazie o que foi reportado:

```bash
findings clear <id> [<id>…]
```

## Regras

- ❌ Criar issue ou comentar em outro repo sem OK no chat. O guard também pede confirmação a cada `forge issue create|comment --repo`.
- ❌ Repo do harness fixo no texto ou no comando: sempre `forge harness-repo`.
- ✅ Uma issue por problema; duplicata vira comentário "+1".

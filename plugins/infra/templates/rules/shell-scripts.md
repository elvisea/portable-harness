---
paths:
  - "**/*.sh"
  - "scripts/**"
  - "bin/**"
---

# Scripts de shell de operação

- Começa com `#!/usr/bin/env bash` e `set -euo pipefail`. Variável sempre entre aspas (`"$x"`); `cd` com `|| exit`.
- **Idempotente**: rodar de novo não duplica linha, usuário nem recurso (`grep -q` antes de `>>`, `id -u x || useradd`, `mkdir -p`).
- **Destrutivo pede confirmação ou `--yes`**, e tem `--dry-run` que mostra o que faria. Arquivo que não se recupera (header LUKS, keyfile, dump único) nunca é apagado por script.
- **Segredo não aparece**: nada de `echo` de senha, `set -x` em trecho com credencial ou valor na linha de comando (vai para o `ps` e o histórico). Segredo novo é gerado no destino (`openssl rand`), com `umask 077`, e o script recusa sobrescrever um arquivo existente.
- Erro com mensagem útil no stderr e exit diferente de 0; nada de falha silenciosa.
- Antes do PR: `gates` (o gate `shell` roda `shellcheck -x --severity=warning`).

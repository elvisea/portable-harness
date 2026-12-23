# Backends de segredo

Em todos: o valor nasce numa variável do shell **no destino**, dentro de um único comando, e vai por pipe. Nada de `echo "$NEW"`, `set -x` ou arquivo fora de `umask 077`.

## Valor novo

- Hex (seguro dentro de URL, como `DATABASE_URL`): `openssl rand -hex 24`.
- Base64 sem `/+=`: `openssl rand -base64 36 | tr -d '/+=' | head -c 32`.
- Formato exigido pelo provedor (prefixo, tamanho): gere no próprio provedor.

## `.env` por projeto no host

Gerador do projeto primeiro (scripts que recusam sobrescrever costumam ter `--force` para rotação: use só com o OK). Sem gerador, num único `ssh` com o script por stdin (`ssh <host> 'bash -s' < script.sh`, ou heredoc com delimitador próprio):

```bash
set -euo pipefail
umask 077
NEW=$(openssl rand -hex 24)
for f in /caminho/app/.env /caminho/banco/.env; do          # todos os que têm a chave
  sudo grep -q '^APP_DB_PASSWORD=' "$f" || { echo "sem a chave em $f" >&2; exit 1; }
  sudo sed -i "s|^APP_DB_PASSWORD=.*|APP_DB_PASSWORD=$NEW|" "$f"
done
printf "ALTER ROLE app WITH PASSWORD '%s';" "$NEW" | sudo docker exec -i <banco> psql -U postgres -q
unset NEW
```

Depois: `docker compose up -d --force-recreate <serviço>` do projeto e conferência com `sudo grep -c '^APP_DB_PASSWORD=' <arquivo>`. Valor que a app gravou na própria config na instalação: troque lá também pelo CLI da app, lendo do `.env` dentro do container, sem passar pelo shell local.

Deploy por CI que regrava o `.env` a partir dos secrets do repo da app: troque no GitHub (abaixo), senão a próxima release desfaz a rotação.

## Ansible Vault por valor (`encrypt_string`)

`ansible-vault view` e `rekey` não funcionam nesse formato. Gere o bloco novo num temporário e troque o antigo no arquivo:

```bash
umask 077
T=$(mktemp)
openssl rand -hex 24 | tr -d '\n' | ansible-vault encrypt_string --stdin-name 'vault_app_db_password' > "$T"
# script troca o bloco `vault_app_db_password: !vault |` (a linha e as indentadas abaixo) pelo conteúdo de "$T"
rm -f "$T"
```

Confira: `grep -c '^vault_app_db_password:' <vault.yml>` = 1 e o `--syntax-check` do playbook. Aplique pelo playbook que consome a variável (`--check --diff`, depois o apply com `--limit`). O valor decriptado nunca é exibido (`debug` de `vault_*` é o que o guard bloqueia).

**Senha mestra do vault:** gere a nova num arquivo fora do repo, regere cada bloco com ela por script (decripta com a antiga e encripta com a nova, em memória, um bloco por vez), troque o `vault_password_file`, valide com o syntax-check e peça ao dono para guardar a nova no gerenciador de senhas.

## Ansible Vault por arquivo

`ansible-vault edit` abre o arquivo decriptado num editor: não use pelo agente. Senha mestra: `ansible-vault rekey`. Um valor: decripte para um temporário com `umask 077`, troque o valor por script com a entrada vinda do `openssl`, re-encripte e apague o temporário, sem imprimir.

## GitHub secrets (repo da app)

```bash
openssl rand -hex 24 | tr -d '\n' | gh secret set APP_DB_PASSWORD --repo <owner>/<app>
```

`gh` direto aqui: o `forge` não gerencia secrets. O valor precisa chegar também ao banco ou ao provedor: gere uma vez e mande para os dois no mesmo comando, ou troque no provedor primeiro e leve de lá por pipe. Depois, dispare o deploy da app para o `.env` do host ser regravado.

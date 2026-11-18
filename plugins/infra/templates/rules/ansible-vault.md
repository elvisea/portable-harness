---
paths:
  - "inventory/**/group_vars/**"
  - "inventory/**/host_vars/**"
  - "roles/*/defaults/**"
---

# Ansible: variáveis e vault

- **Segredo só no vault.** Senha, token, chave privada e string de conexão com credencial vivem no `vault.yml` do inventário (ou no arquivo de vault que o projeto declarar), nunca em `all.yml`, `defaults/`, template ou doc.
- **Vault por valor** (quando o projeto usa): cada segredo é um bloco `!vault |` gerado com `ansible-vault encrypt_string --stdin-name 'vault_<nome>'`, com o valor vindo de `openssl rand` ou do gerenciador de senhas, nunca digitado no chat nem colado num arquivo em claro. Nesse formato, `ansible-vault view` e `rekey` não funcionam: a rotação regera cada bloco (`infra:rotate-secret`).
- **Prefixo `vault_`** no nome do segredo, e a variável "pública" aponta para ele (`db_password: "{{ vault_db_password }}"`). Assim um grep acha todo segredo pelo nome.
- **Nunca imprimir** o valor decriptado: para conferir que um segredo existe, liste os nomes (`grep -c '^vault_x:'`), não o conteúdo.
- O arquivo da senha do vault fica fora do repo (caminho do `vault_password_file` no `ansible.cfg`) e não é lido nem copiado pelo agente.
- Variável nova em `defaults/` de role: valor neutro ou `changeme` para segredo, com o `fail` correspondente na role.

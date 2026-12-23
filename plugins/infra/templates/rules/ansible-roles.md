---
paths:
  - "roles/**"
  - "playbooks/**"
---

# Ansible: roles e playbooks

- **Idempotente.** Rodar duas vezes não muda nada na segunda. Prefira o módulo (`ansible.builtin.file`, `copy`, `template`, `apt`, `community.docker.*`) a `shell`/`command`; quando o `shell` for inevitável, declare `creates:`/`removes:` ou `changed_when:`.
- **Segredo nunca no log.** Task que recebe senha, token ou chave (variável `vault_*`, `password`, `token`) leva `no_log: true`, inclusive `debug`, `uri` com header de auth e `command` com a credencial na linha.
- **Senha padrão de role = `changeme`**, com uma task `ansible.builtin.fail` no início do `tasks/main.yml` que barra o apply quando o valor não foi sobrescrito pelo inventário. Nunca um valor "razoável" no `defaults/`.
- **Docker publicado só em `127.0.0.1`** (`published_ports: ["127.0.0.1:5432:5432"]`). Exposição é do proxy (Caddy, Nginx, Traefik) com TLS; bind em `0.0.0.0` fura o UFW, porque o Docker insere regras no `nat` antes dele.
- **Imagem com versão fixa** (`postgres:18.1`, nunca `latest`), vinda de uma variável do `defaults/`.
- **`become` explícito** onde precisa de root, não no play inteiro sem motivo. Mudança em `sshd_config`, `sudoers` e firewall valida antes de aplicar (`validate: 'sshd -t -f %s'`, `validate: 'visudo -cf %s'`) e reinicia por handler.
- **Handlers** para restart/reload, notificados pela task que mudou o arquivo; nada de restart incondicional.
- **Template é a fonte da verdade.** Arquivo gerado no host (`jail.local`, `Caddyfile`) não se edita no servidor: muda o template e roda o playbook.
- Variável nova documentada no `defaults/main.yml` da role (com comentário) e na doc de variáveis do projeto, se houver.
- Antes do PR: `gates` (ansible-lint, `--syntax-check` de cada playbook, `ansible-inventory --list`). Apply só depois do merge, com `--check --diff` primeiro.

---
name: rotate-secret
description: Rotaciona um segredo em uso (senha de banco, token de API, chave de serviço, senha do vault) sem que o valor passe pelo chat — gera no destino, atualiza todos os consumidores, reinicia, verifica e só então revoga o antigo — em `.env` por projeto no host, Ansible Vault (por valor ou por arquivo) ou secrets do GitHub de um repo de app. Use quando pedirem "rotaciona a senha do X", "troca o token Y", "esse segredo vazou, troca", "regenera a senha do banco", "rotação periódica". NÃO use para criar o segredo de um serviço novo (infra:provision), para procurar segredo vazado no repo (infra:security-audit) nem para segredo no código de uma app (qa:security).
argument-hint: "<nome do segredo> [motivo: vazou | periódica | saída de alguém]"
---

# Rotacionar segredo

**O valor nunca aparece:** nem no chat, nem na saída de um comando, nem num arquivo temporário legível, nem na linha de comando de outro processo quando der para evitar. Gere no destino e passe por pipe ou por arquivo com `umask 077`. Conferir é por existência e tamanho (`grep -c '^CHAVE='`, `| wc -c`), nunca pelo conteúdo.

Rotacionar segredo em uso pede OK do dono antes do primeiro passo que muda algo (há indisponibilidade breve). O guard do plugin `infra` também pede confirmação ao gravar em `.env` no host ou mexer no vault: é esperado. Segredo **vazado** é urgência: diga isso, mas peça o OK do mesmo jeito.

## 1. Mapear antes de mexer (só leitura)

1. **Onde o valor vive:** todos os lugares, pela tabela de segredos do projeto (`docs/`, `.env.example`, `vault.yml`, workflows) e por nome (`grep -rn '<CHAVE>'` no repo, nunca no `.env` real). Valor repetido (senha do banco no `.env` do banco e no da app; token no host e no GitHub) troca em todos.
2. **Quem consome e como relê:** variável de ambiente (exige recriar o container), arquivo lido a cada uso, valor gravado na instalação (ex.: app que salva a senha do banco na própria config e não relê a variável: trocar também lá).
3. **Do lado do provedor:** o banco (`ALTER ROLE`), a API (gerar token novo no painel ou pela API), a conta.
4. **Plano** com a ordem e o tempo de indisponibilidade esperado. Um segredo por vez.

## 2. Ordem segura

1. **Gerar** o novo valor no destino ([references/backends.md](references/backends.md)).
2. **Provedor primeiro quando ele aceita dois valores ao mesmo tempo** (token novo convivendo com o antigo); quando não aceita (senha de banco), troque provedor e consumidores em sequência, sem pausa.
3. **Atualizar todos os consumidores** pelo backend certo (`.env`, vault, GitHub secrets).
4. **Recriar/reiniciar** só os consumidores afetados (`up -d --force-recreate <serviço>`; ou o playbook que aplica a variável, com `--check --diff` antes).
5. **Verificar** com evidência: healthcheck, log sem erro de autenticação, uma chamada real.
6. **Revogar o antigo** no provedor (token, chave). Senha de banco já morreu no passo 2.
7. **Gerenciador de senhas:** lembre o dono de atualizar, ele mesmo, a cópia dele (a skill não lê o valor para copiar).

## 3. Segredo que vazou no Git

Remover do arquivo não basta: está no histórico e em todo clone. Rotacione e trate o histórico como exposto. Reescrever o histórico só com decisão do dono, e não substitui a rotação. Achado do `gitleaks` vira `.gitleaksignore` só depois de rotacionado.

## Relatório

```
Segredo: <nome> (motivo)
Consumidores atualizados: …
Reiniciados: …
Verificação: … (healthcheck, log, chamada)
Antigo revogado: sim/não (onde)
Pendência do dono: atualizar o gerenciador de senhas; …
```

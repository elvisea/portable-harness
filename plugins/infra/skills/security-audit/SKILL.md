---
name: security-audit
description: Auditoria de segurança de repositório de infraestrutura (Ansible, Docker Compose, Dockerfile, Terraform, nginx/Caddy, scripts, CI) — repo inteiro e estado, não só o diff. Procura segredos em claro, portas expostas, binds fora de 127.0.0.1, imagens sem pin, healthchecks inválidos, hardening de host, idempotência, guiada pelo docs/SECURITY.md do projeto. Reporta Crítico/Aviso/Sugestão com arquivo:linha e não corrige sozinha. Use quando pedirem "audita a segurança da infra", "revisa a segurança da infra do servidor", "tem segredo vazando?", "alguma porta exposta?", "checa o hardening" ou antes de um bootstrap ou deploy estrutural. NÃO use para revisar só o diff de um PR (use /infra:review), para segurança de código de aplicação (use qa:security) nem para instalar ou subir um serviço novo (use infra:provision) nem para a saúde operacional do servidor (use infra:checkup).
argument-hint: "[--diff [base] | --repo (padrão)]"
---

# Auditoria de segurança da infra

Varredura do **repo inteiro**. Use periodicamente ou antes de mudança estrutural (bootstrap, troca de proxy, serviço novo exposto).

|              | `/infra:review`                   | `infra:security-audit`             |
| ------------ | --------------------------------- | ---------------------------------- |
| Escopo       | diff `origin/<production>...HEAD` | repo inteiro + estado              |
| Quando       | antes de cada PR de infra         | auditoria periódica / pré-deploy   |
| Profundidade | mudanças da branch                | superfície de ataque completa      |

Com `--diff`, siga `/infra:review` em vez desta skill.

## Antes de começar

1. Leia `docs/SECURITY.md`, `AGENTS.md` e `.harness/review.md`. Deles saem os fatos do ambiente: como o tráfego entra (proxy, túnel, VPN), portas permitidas, redes, onde vivem os segredos, quem tem `sudo`, docs de portas e domínios. **Não** use fatos de outro projeto nem da memória.
2. Sem `docs/SECURITY.md`: avise que a auditoria fica com o checklist genérico e sugira criar o documento.
3. Identifique o tipo do repo: Ansible, Compose, Terraform, misto.

## Workflow

1. **Varredura determinística:** rode os greps de [references/checklist.md](references/checklist.md) aplicáveis ao tipo do repo, ajustando os diretórios.
2. **Validadores** só leitura de [references/validators.md](references/validators.md), os que estiverem instalados.
3. **Revisão:** delegue ao agente `infra-reviewer` em **modo auditoria** (escopo = repo inteiro), passando os resultados dos greps e validadores. Em repo pequeno, conduza o checklist você mesmo.
4. **Confirme cada achado** no arquivo. Grep dá falso positivo (placeholder, exemplo, comentário).
5. **Reporte** sem corrigir.
6. Achados que viram trabalho: proponha issues (`forge issue create`, label `security`) e crie só com o OK do usuário.

## Relatório

```
**Crítico**
<arquivo>:<linha> — <problema> (<regra: SECURITY.md § X | AGENTS.md | checklist § N>)
  → <correção sugerida, 1 linha>
**Aviso**
**Sugestão**
Validadores: <ferramenta: ok | falhou (resumo) | não instalada>
Total: X crítico, Y aviso, Z sugestão
```

Rubrica vazia: "nenhum". Termine com um veredito curto sobre a postura de segurança atual. Segredo que já esteve no repo exige **rotação**, não só remoção: diga isso.

## Proibido

- Aplicar correção automaticamente.
- Apply ou deploy (`ansible-playbook` sem `--check`, `docker compose up`, `terraform apply`, scripts de deploy), merge de PR.
- Exibir valores de `.env` real ou do vault.

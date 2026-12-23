---
name: provision
description: Provisiona algo novo na infraestrutura do projeto, de ponta a ponta — serviço de terceiros self-hosted, app própria (imagem de registry), banco num Postgres compartilhado, hostname público ou rede Docker compartilhada — seguindo o mecanismo do repo (Compose + scripts no modelo GitOps, ou Ansible declarativo). Use quando pedirem "instala o X no servidor", "sobe o <serviço>", "self-host do Y", "cria um banco para Z", "expõe em <sub>.<domínio>", "publica a app nova na VPS", "rede nova para...". NÃO use para atualizar a versão de um serviço que já existe (runbook de update do projeto), para investigar um serviço fora do ar (infra:incident), para auditar a segurança (infra:security-audit) nem para revisar o diff antes do PR (/infra:review).
argument-hint: "<o que provisionar> [nome] [hostname]"
---

# Provisionar na infraestrutura

Leva o pedido do zero ao serviço respondendo: arquivos no repo, segredo gerado no destino, deploy pelo mecanismo do projeto, verificação e docs. **O roteiro do projeto vence este.** Se o `AGENTS.md` ou o `docs/` apontar um roteiro de provisionamento (ex.: `docs/provision/`, `docs/runbooks/add-new-service.md`, `docs/DEPLOY_APP.md`), abra e siga; use este só onde ele não disser nada.

Autonomia: com o pedido feito, execute a cadeia sem pedir OK a cada passo rotineiro. Pergunte só o que a regra do projeto manda perguntar (apagar dados, aplicar em tudo, afrouxar acesso, custo novo, merge). O guard do plugin `infra` pede confirmação no perigoso de qualquer forma.

## 1. Entender o repo e classificar o pedido

Leia `AGENTS.md`, `docs/SECURITY.md` e a doc de portas, domínios e redes que eles citarem. Descubra o **mecanismo**:

| O repo tem | Mecanismo | Onde se declara o novo |
| --- | --- | --- |
| Uma pasta por app com `docker-compose.yml` + `_template/` + scripts `new-*`/`deploy*` | Compose GitOps | pasta nova a partir do `_template`, deploy pelo script do projeto |
| `ansible.cfg`, `roles/`, `playbooks/`, listas declarativas no inventário (sites do proxy, bancos, buckets) | Ansible declarativo | entrada nova nas listas do inventário + playbook do projeto |
| Outra coisa (Terraform, Kubernetes, compose único) | o do repo | siga o que a doc do projeto diz; sem doc, pare e pergunte |

| Pedido | Roteiro |
| --- | --- |
| Software de terceiros | [references/kinds.md § Serviço de terceiros](references/kinds.md#serviço-de-terceiros) |
| App própria (imagem construída no CI de outro repo) | [references/kinds.md § App própria](references/kinds.md#app-própria) |
| Só um banco (ou usuário) para algo existente | [references/kinds.md § Banco](references/kinds.md#banco) |
| Só expor ou renomear um hostname | [references/kinds.md § Hostname](references/kinds.md#hostname) |
| Rede compartilhada nova | [references/kinds.md § Rede](references/kinds.md#rede) |

Serviço novo costuma encadear **serviço → banco → hostname → docs**.

## 2. Antes de escrever

1. Repo em dia com a integração (`git fetch`) e trabalho numa branch de issue (`/flow:start`): provisionar é mudança estrutural.
2. **Versão:** a tag exata que existe no registry (release do upstream, conferida com `docker manifest inspect <imagem>:<tag>` quando der). Nunca `latest`.
3. **Decisões** que o dono precisa saber (registre no PR e na doc do serviço; pergunte só o que for decisão de produto, como expor publicamente algo sensível):
   - recursos: `mem_limit` (e `cpus` se pesado), somado ao orçamento da máquina se o projeto tiver um;
   - dados: onde ficam (disco rápido, disco de dados, volume) e se entram no backup;
   - banco: o compartilhado (padrão) ou dedicado (só se a imagem exige superusuário);
   - exposição: hostname, camada de acesso (Access, VPN, auth do próprio app) e se é pública.

## 3. Escrever e aplicar

- Use as ferramentas do projeto (scaffold, gerador de `.env`, criador de banco, script de deploy, playbook). Não reinvente o que existe em `scripts/` ou nas roles.
- Rules por caminho do projeto (`.claude/rules/`: `compose.md`, `ansible-roles.md`, `ansible-vault.md`) valem para cada arquivo novo.
- Checklist do que entra em cada arquivo: [references/checklist.md](references/checklist.md).
- Aplicar: o deploy do projeto **só do alvo novo** (`--dry-run` antes, quando existir); Ansible com `--check --diff` antes e `--limit` quando o projeto usar. Aplicar em tudo pede OK.

## 4. Segredos (regra dura)

- Gerados **no destino** (host ou vault), nunca no chat: o gerador de `.env` do projeto, `openssl rand -hex 24` direto no arquivo com `umask 077`, ou `ansible-vault encrypt_string` com a entrada vinda do `openssl`.
- Nunca ler nem imprimir `.env`, vault decriptado ou chave. Conferir que a chave existe com `grep -c '^CHAVE=' <arquivo>`.
- Senha dentro de URL (`DATABASE_URL`, `REDIS_URL`): hex, sem `/+=@:`.
- `.env` existente não se sobrescreve: regenerar segredo em uso é rotação (`infra:rotate-secret`).
- Valor repetido em mais de um lugar (senha do banco no app e no banco): copie no destino, não gere de novo.

## 5. Fechamento

1. **Verificar e reportar** com evidência: healthcheck do container, `curl -I https://<hostname>`, logs sem erro, consumo real de memória (ajuste o `mem_limit`).
2. **Docs** do projeto: doc do serviço, tabelas de portas, domínios, redes e segredos, backup. O roteiro do projeto lista o que mais.
3. `gates` → `/flow:commit` → `/infra:review` → `/flow:pr` (com `Closes #N`). Merge só com OK.
4. **Pendências do dono** no relatório final: guardar os segredos no gerenciador de senhas, primeiro usuário, OAuth de terceiros, DNS em conta que o agente não alcança.

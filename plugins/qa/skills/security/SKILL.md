---
name: security
description: Auditoria de segurança de aplicação (Next.js, NestJS, Node) no repo inteiro ou no diff — dependências vulneráveis, segredos versionados ou no histórico, variáveis públicas expondo segredo, headers HTTP de segurança, autenticação e autorização, validação de entrada, XSS/SQL injection, CORS, Dockerfile e CI do app. Reporta Crítico/Aviso/Sugestão com arquivo:linha e não corrige sozinho. Use quando pedirem "audita a segurança do app", "tem segredo vazando?", "isso é seguro para subir?", "checa os headers". NÃO use para infra de servidor, Ansible ou Compose de produção (use infra:security-audit) nem para revisar um PR comum (use /flow:review).
argument-hint: "[--diff [base] | --repo] [--url <url para checar headers>]"
---

# Auditoria de segurança da aplicação

É a auditoria completa e sob demanda. A revisão contínua das edições é do plugin oficial `security-guidance`, e a passada única na branch é o `/security-review` do Claude Code ([docs/security.md](https://github.com/elvisea/agent-harness/blob/main/docs/security.md) do harness).

**Só reporta.** Não aplica correção, não faz deploy, não roda migração, não faz merge.

## Escopo

- **`--diff`** (padrão quando há branch de trabalho): `git diff origin/<base>...HEAD`, base de `$ARGUMENTS` ou `branches.integration` do `.harness/config.json`.
- **`--repo`**: superfície inteira. Use periodicamente ou antes de mudança estrutural de deploy.
- Infra do servidor (Ansible, Compose de produção, firewall, proxy): fora daqui, use `infra:security-audit`. Arquivos de infra **do próprio app** (Dockerfile, workflow de CI do app) entram.

## Fontes de regra

Em ordem: `AGENTS.md`, `docs/SECURITY.md` (threat model, se houver), `.harness/review.md` e o checklist de [references/checklist.md](references/checklist.md). Regra do projeto vence a genérica.

## Passos

1. **Contexto:** stack (`package.json`: next, @nestjs/core, prisma, auth), gerenciador (`pm which`), forge (`forge info`), se há Dockerfile e workflows de CI.
2. **Dependências:** `pm audit --all` (o `pm audit` sem flag cobre só produção). Para cada alta ou crítica, aplique a triagem de alerta de `qa:deps-update` ([playbook](../deps-update/references/playbook.md#triagem-de-alerta)) e registre no relatório: pacote, versão, direta ou transitiva (e por qual pai), se roda em produção, a **conclusão de alcance** (a entrada de terceiros chega à função afetada? com o arquivo:linha do uso, ou "não usado") e a correção disponível. Só a alcançável em produção, ou com KEV/exploração pública, é Crítico. Opcional, se instalado: `trivy fs --severity CRITICAL,HIGH --ignore-unfixed .`.
3. **Segredos:** os greps de [references/checklist.md](references/checklist.md) § 1 e, se disponível, `gitleaks detect` **na pasta principal** (não em worktree; lá o `.git` é um arquivo). Confira `.gitignore` e `.dockerignore`.
4. **Variáveis públicas:** toda `NEXT_PUBLIC_*` (ou `VITE_*`, `PUBLIC_*`) vai para o bundle do cliente. Nenhuma pode conter segredo.
5. **Entrada, auth e saída:** percorra as seções 3 a 6 do checklist nos arquivos do escopo (rotas de API, Server Actions, controllers, guards, middleware).
6. **Headers HTTP** (com `--url` ou com o app de pé, resolvido como em `../smoke/references/target.md`): `curl -sI <url>` e compare com o checklist § 7. Em Next.js, confira `headers()` no `next.config` e o middleware; em Nest, `helmet`.
7. **Container e CI do app:** checklist § 8.
8. **Confirme cada achado** lendo o arquivo e as linhas vizinhas. Sem evidência, não reporte.

## Relatório

Três rubricas, sempre presentes. Quando vazia, escreva "nenhum":

```
**Crítico**
<arquivo>:<linha> — <problema> (<regra: AGENTS.md § X | SECURITY.md | checklist § N>)
  → <correção sugerida, 1 linha>
**Aviso**
**Sugestão**
Total: X crítico, Y aviso, Z sugestão
```

| Nível        | Exemplos                                                                                                         |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| **Crítico**  | segredo em código, histórico ou bundle; `.env` real versionado; rota sem autorização; injeção; CVE alta/crítica explorável em produção |
| **Aviso**    | header de segurança ausente, CORS amplo, validação parcial, log com dado pessoal, imagem sem pin, CVE só de dev |
| **Sugestão** | endurecimento opcional                                                                                           |

Encerre com um veredito curto sobre a postura atual. Segredo exposto exige **rotação**, não só remoção do arquivo: diga isso.

Achados que viram trabalho: proponha issues (`forge issue create`, label `security`) e só crie com o OK do usuário.

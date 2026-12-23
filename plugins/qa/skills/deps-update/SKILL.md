---
name: deps-update
description: Triagem e atualização de dependências — PRs abertos de bot (Dependabot, Renovate) no GitHub, ou atualização manual quando não há bot. Classifica cada atualização (mesclar, consertar lockfile, consertar código, fechar major e abrir issue de migração), mostra o quadro e só executa após confirmação. Funciona com npm, pnpm, yarn e bun. Também classifica um pacote candidato na régua de maturidade (anéis Adotar, Experimentar, Avaliar, Evitar) antes de adotá-lo. Use quando pedirem "triagem do Dependabot/Renovate", "o que faço com esses PRs de dependência", "limpa a fila de dependências", "atualiza as dependências", "posso adotar esse pacote?", "esse pacote está maduro?", "em que anel fica X" (para pacote Nest, consulte também a tabela do stack:nestjs; para a base de UI do Next com shadcn, a do stack:nextjs), ou diante de alerta de segurança alta/crítica. NÃO use para auditar segurança do app como um todo (use qa:security) nem para instalar e usar numa feature uma dependência já escolhida (siga a spec ou /flow:ship).
argument-hint: "[--bot dependabot|renovate] [--manual] [números de PR]"
---

# Atualização de dependências

**Pedido de adoção** ("posso adotar X?", "em que anel fica X"): não siga a triagem abaixo. Leia [references/adoption.md](references/adoption.md), confira o pacote no registro (§ Como conferir um pacote), consulte a tabela da skill da stack (no NestJS, `stack:nestjs` → `references/packages.md`; na base de UI do Next com shadcn, `stack:nextjs` → `references/packages.md`) e responda com o anel, a data, os números e a alternativa madura quando o anel não for Adotar.

**Triagem e atualização:** a política e a árvore de decisão estão nas referências. **Leia o playbook antes de classificar os PRs.** Esta skill organiza a execução.

- Política genérica: [references/policy.md](references/policy.md).
- Árvore de decisão e receitas: [references/playbook.md](references/playbook.md).
- Migração de major: [references/major-migration.md](references/major-migration.md).
- Adotar pacote novo (régua de maturidade): [references/adoption.md](references/adoption.md).
- Configuração do bot: **gerada** com `harness deps` a partir de `.harness/config.json` → `deps`. Para mudar cooldown, grupos ou `ignore`, altere a config e gere de novo. Nunca edite o `dependabot.yml`/`renovate.json` à mão.

**Overlay do projeto:** se existir `.harness/deps-policy.md` (ou `docs/dependencias/POLITICA.md` / `PLAYBOOK.md`), ele **sobrescreve** a política genérica onde divergir (cadência, épico de majors, board, regras de lockfile, repos irmãos que atualizam juntos). Leia antes de tudo.

> `forge`, `pm` e `gates` vêm do plugin `flow`.

## Regras duras

- **Nunca** mesclar com check `failure`, `pending` ou `skipped`. Todos `success` (`forge ci status <N>`).
- **Nunca** usar auto-merge (`gh pr merge --auto` e equivalentes). Sem required checks ele mescla na hora, com CI vermelho.
- **Nunca** mesclar major a partir do PR do bot.
- **Nunca** executar merge, fechamento, push ou edição de issue sem **confirmação explícita** do usuário para aquela ação.
- **Nunca** rodar `npm audit fix --force` ou equivalente que aplica major ou downgrade sem revisão (`bun audit fix --latest`). Correção de alerta segue a ordem do playbook (§ Ordem de correção).
- Lockfile só com o gerenciador **e a versão** do campo `packageManager` do `package.json` (o mesmo do CI), nunca com o que estiver instalado na máquina.

## Passo 1: contexto

```bash
forge info                                  # forge, repo, branch padrão
pm which                                    # gerenciador, versão e origem da detecção
jq -r '.packageManager // "não pinado"' package.json
jq '.branches' .harness/config.json 2>/dev/null
ls .github/dependabot.yml renovate.json* .renovaterc* .github/renovate.json* 2>/dev/null
```

- **Bot:** Dependabot (padrão) ou Renovate. Sem bot, vá para o modo manual (playbook § Modo manual).
- **Branch alvo:** confira se o `target-branch` (Dependabot) ou `baseBranches` (Renovate) bate com `branches.integration` (ou `branches.production` quando `integration` é `null`). O Dependabot lê a config só da branch padrão do repo: avise se divergir.
- `packageManager` não pinado: avise. Sem pin, a divergência de lockfile entre bot, CI e máquina é provável.

## Passo 2: levantar as atualizações

```bash
forge pr list --author app/dependabot --json     # Renovate: --author app/renovate
```

Fechar PR do bot (com confirmação): `forge pr close <N> --comment "<motivo + link da issue de migração>"`.

Para cada PR: tipo pelo título (grupo, major, patch/minor avulso; em `0.x`, mudança do segundo número também é major), CI com `forge ci status <N>` e, se vermelho, o motivo com `forge ci logs <run-id> --tail 80`: **lockfile** (instalação congelada reclamando de dessincronia) ou **código** (tipos, lint, format, teste, build).

## Passo 3: classificar e mostrar o quadro

Tabela **antes de qualquer ação**:

| PR   | O quê                  | CI                  | Caso do playbook | Ação proposta              |
| ---- | ---------------------- | ------------------- | ---------------- | -------------------------- |
| #123 | grupo patch-minor (12) | verde               | 1                | mesclar                    |
| #124 | next 15 → 16           | vermelho (build)    | 5                | fechar + ignore + issue #… |

Liste também as exceções do audit (`harness doctor` mostra `deps.auditIgnore`): as **vigentes** (GHSA, issue, validade) e as **vencidas**, que já derrubam o audit. Vencida entra no quadro como ação: remover (saiu correção) ou renovar com nova triagem (playbook § Alerta sem correção).

Para majors, procure issue de migração aberta antes de propor outra. Veja se o pacote já tem `ignore` na config do bot; se tem e o PR veio mesmo assim, é outra versão ou outro ecossistema: mostre isso.

Peça confirmação: **tudo**, **só alguns** (por número) ou **nada**.

## Passo 4: executar o que foi confirmado

Siga a receita do caso no playbook. Em resumo:

- **Mesclar (1, 4):** recheque o CI imediatamente antes (`forge ci status <N>`), depois `forge pr merge <N> --method merge`.
- **Lockfile (2):** conserte num worktree irmão no branch do PR, com o gerenciador pinado; `git push`; `forge ci wait <N>`; volte ao caso 1 com nova confirmação.
- **Código (3):** conserte no branch do PR só se for pequeno e óbvio; senão, fechar + issue `fix(deps)` + `ignore` da versão.
- **Vários majors na mesma triagem:** junte todos os `ignore` novos num **único** PR `chore(deps): ignora majors em migração no <bot>`, cada linha com motivo e issue.
- **Major (5, 6):** branch `chore/<nº-issue>` a partir da integração (`/flow:start`), `ignore` com motivo e issue, PR da config, fechar o PR do bot com o comentário padrão.
- **Minor de pacote 0.x em Experimentar:** mesma receita do major, com `updateTypes` no `ignore` ([references/adoption.md](references/adoption.md)).
- **Segurança alta/crítica (7):** triagem de alerta do playbook primeiro (produção? de onde vem? alcançável? qual correção?). Ela decide se é mesmo dia; KEV ou exploração pública em produção é sempre mesmo dia. Registre a conclusão no PR ou na issue. Sem correção publicada: mitigação e exceção em `deps.auditIgnore` com issue e validade (playbook § Alerta sem correção).

Depois de qualquer mudança local: `gates` antes do push.

## Passo 5: registrar

Comente o resumo numa issue de acompanhamento ("Triagem de dependências"); se não existir, proponha criar e deixar aberta como diário:

```text
Triagem de <AAAA-MM-DD>
- Mesclados: #…
- Lockfile consertado: #…
- Fechados (major → issue): #… → #…
- Pendentes: …
```

No fim, informe o que foi feito, o que ficou pendente e por quê.

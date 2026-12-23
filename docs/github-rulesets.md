# Proteção no GitHub para agentes autônomos

O hook guard do harness roda na mesma máquina que o agente. Ele evita **erros** do agente, como mesclar sem OK ou dar push na `main`, mas não é uma barreira contra um agente que tenta contornar. Uma dependência maliciosa ou uma injeção de prompt num texto lido também pode chamar a API do GitHub com o token da máquina.

Quanto mais autônomo o agente (máquina isolada, `HARNESS_AUTONOMY=sandbox`, execuções longas sem supervisão), mais a proteção precisa sair do hook e ir para o **servidor**. Este guia mostra o que dá para fazer em cada plano do GitHub.

O `harness doctor` mostra a situação de cada repo na linha "aviso: proteção de <branch> no GitHub".

## 1. O que o seu plano permite

| Conta | Repo público | Repo privado |
| ----- | ------------ | ------------ |
| Free (pessoal ou organização) | rulesets e proteção de branch | **nada**: a API responde "Upgrade to GitHub Pro" |
| Pro (pessoal, ~US$ 4/mês) | rulesets e proteção | rulesets e proteção |
| Team (organização) | rulesets e proteção | rulesets e proteção |

Com repo privado numa conta Free, siga a § 2. Com Pro, Team ou repo público, siga a § 3. A § 4 (credenciais) vale para os dois casos.

## 2. Conta Free com repo privado: sem proteção no servidor

Não existe forma de impedir no servidor que um token com escrita mescle ou dê push na `main`. Num repo pessoal, todo colaborador tem escrita, e os papéis com menos permissão só existem em organizações. O que resta:

1. **Guard ligado e atualizado.** No modo sandbox, o que pode alcançar o GitHub e não é reconhecido como seguro pede OK (ver `docs/hooks.md`, Modo sandbox). Ele protege contra erro, não contra um agente que tenta contornar.
2. **Token só na máquina do agente e com o menor alcance possível** (§ 4). O alcance do token é a barreira real.
3. **Histórico recuperável:** o `git reflog` local e a sua cópia permitem desfazer um push indevido. Push forçado continua pedindo OK no guard.
4. **Execuções sem supervisão só com o merge final nas suas mãos.** Pelo `/flow:merge`, o agente pergunta "posso mesclar o #N?" e só mescla com o seu OK. Com `merge.approval: "all"`, o padrão, o guard reforça isso.

Para ter a garantia no servidor, as opções são assinar o **GitHub Pro** (~US$ 4/mês), que é o caminho mais simples, ou tornar o repo público, o que não serve para projetos privados.

## 3. Pro, Team ou repo público: rulesets

### 3.1 Ruleset das branches de integração e produção

Crie um ruleset com estas regras para `main` (produção) e `develop` (integração, se houver):

- **Enforcement:** ativo.
- **Bypass:** só o papel *Repository admin* (você). O agente entra como colaborador com papel *Write* e não consegue contornar.
- **Restrict deletions** e **Block force pushes.**
- **Require a pull request before merging:**
  - 1 aprovação obrigatória;
  - *Dismiss stale approvals*, para invalidar a aprovação quando chega um push novo;
  - *Require approval of the most recent reviewable push.*
- **Require status checks to pass:** os jobs da CI do projeto. Para copiar os nomes exatos, rode `forge ci status <PR>` num PR recente.

Pela interface: *Settings → Rules → Rulesets → New branch ruleset*.

Pela API, como equivalência documentada (os commands do harness não chamam `gh` direto):

```bash
gh api -X POST repos/<dono>/<repo>/rulesets --input - <<'EOF'
{
  "name": "integração e produção",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/heads/main", "refs/heads/develop"], "exclude": [] } },
  "bypass_actors": [{ "actor_id": 5, "actor_type": "RepositoryRole", "bypass_mode": "always" }],
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 1,
        "dismiss_stale_reviews_on_push": true,
        "require_last_push_approval": true,
        "require_code_owner_review": false,
        "required_review_thread_resolution": false } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [{ "context": "<nome do job da CI>" }] } }
  ]
}
EOF
```

`actor_id: 5` é o papel *Repository admin*. Como o PR é aberto pela conta do agente, só você pode aprová-lo: é o `merge.approval: "all"` garantido pelo servidor. Você continua mesclando os seus próprios PRs pelo bypass de admin.

### 3.2 Branches de épico

Não proteja `epic/*`. As sub-PRs entram nela sem CI e sem OK (`forge pr merge N --base epic/<nº>`, ver `/flow:epic`). O PR final `epic/<nº> → develop` passa pelo ruleset da § 3.1.

### 3.3 Fluxo de merge com o ruleset

1. O agente abre o PR e acompanha a CI.
2. O agente pergunta "posso mesclar o #N?".
3. Você aprova no GitHub: botão *Approve*, ou `gh pr review N --approve` da **sua** máquina.
4. O agente mescla com `forge pr merge N`. Sem a sua aprovação, o GitHub recusa o merge, venha ele de onde vier.

### 3.4 Apagar a branch no merge

Depois do merge, o `forge pr merge` apaga a branch do PR. Nas sessões na nuvem do Claude Code, o proxy recusa a remoção (HTTP 403), e o `forge` mantém a branch e diz isso no relato. Num épico, ficam várias branches mescladas no remoto.

O GitHub resolve isso no servidor com a opção do repo *Automatically delete head branches* (`delete_branch_on_merge`), em *Settings → General → Pull Requests*. Com ela ligada, o GitHub apaga a branch no merge, e o `forge` trata a branch já apagada como apagada. O resultado é o mesmo na máquina e na nuvem.

**Cuidado com o git flow.** O PR de release `develop → main` também é um PR, e a `develop` é a branch dele. O PR de sincronização `main → develop`, aberto pelo job `sync` do `release.yml`, tem a `main` como branch. O `harness doctor` parte do caso pior: com a opção ligada, o GitHub pode apagar a `develop` ou a `main` no merge desses PRs. Por isso:

- **Branch única**, ou **`develop` e `main` com *Restrict deletions*** (ruleset da § 3.1, ou proteção clássica sem *Allow deletions*): ligue a opção. O doctor recomenda.
- **`develop` ou `main` sem proteção contra exclusão** (conta Free com repo privado, § 2): deixe a opção desligada e apague as branches mescladas à mão (pela página *Branches* do repo). Se a opção estiver ligada, o doctor avisa. Se a branch sumir, o botão *Restore branch* do PR devolve a branch.

A linha é só aviso. A leitura da opção pede permissão de admin no repo; sem ela, o doctor não diz nada. `conventions.ignore: ["delete-branch-on-merge"]` cala a linha.

## 4. Credenciais na máquina do agente

### Conta separada para o agente (recomendado)

1. Crie uma conta de máquina no GitHub (ex.: `<você>-bot`) com um e-mail seu, como um alias `+bot`. Os termos do GitHub permitem uma conta de máquina além da sua conta pessoal. Ative 2FA nela.
2. No repo, convide a conta como colaboradora: *Settings → Collaborators → Add people*. Num repo pessoal, o papel é sempre de escrita.
3. Na conta do agente, gere um **token clássico** com os escopos `repo` e `workflow`, mais `project` se o projeto usa board, e validade de 90 dias. Os tokens *fine-grained* só alcançam repos da própria conta ou de organizações das quais ela é membro, então não servem para um repo pessoal seu.
4. Na máquina do agente, logado como a conta do agente: `gh auth login --with-token < token.txt`, depois apague o arquivo. O `forge` e o `git` usam essa autenticação.
5. Configure a identidade dos commits: `git config --global user.name "<você>-bot"` e o e-mail *noreply* da conta.

O token só alcança os repos para os quais você convidou a conta. Para revogar tudo de uma vez, remova o colaborador ou apague o token.

### Sem conta separada

Usar o seu próprio token na máquina do agente funciona, mas com dois custos:
- o token alcança **todos** os seus repos;
- num repo com ruleset, você não consegue aprovar o próprio PR, então a aprovação obrigatória da § 3.1 deixa de funcionar. Seria preciso usar o bypass de admin em todo merge.

### Segredos do projeto

Na máquina do agente, mantenha só o `.env` de desenvolvimento. Os segredos de produção ficam nos *secrets* do GitHub Actions e no servidor de deploy. O guard nega a leitura de `.env`, mas um script do projeto que roda na máquina enxerga o que estiver lá.

## 5. Riscos que continuam

- **Internet livre na máquina do agente:** dá para vazar código e o token. A mitigação é um proxy com allowlist de domínios (registry de pacotes, GitHub, API da Anthropic). O dev container de referência da Anthropic tem um firewall assim, e a [documentação de ambientes isolados](https://code.claude.com/docs/en/sandbox-environments) compara as opções.
- **Token roubado:** com ruleset, quem tem o token consegue abrir PRs, mas não mesclar na `main` nem na `develop` sem você. Sem ruleset (§ 2), consegue tudo o que a conta consegue. Use validade curta e revogue ao primeiro sinal de problema.
- **Workflows:** o escopo `workflow` permite alterar `.github/workflows`, e uma mudança de workflow só roda depois de passar pelo PR. Revise com atenção os PRs que mexem em `.github/`.

## 6. Conferir

- Rode `harness doctor` no repo. As linhas "aviso: proteção de main/develop no GitHub" devem ficar com ✓, ou explicar por que não dá (§ 2).
- A linha "aviso: apagar a branch no merge" deve ficar com ✓ (§ 3.4).
- Com o ruleset ativo e a conta do agente, rode `git push origin HEAD:main`. O push deve ser recusado pelo servidor.
- Num PR do agente sem a sua aprovação, rode `forge pr merge N`. O merge deve ser recusado pelo GitHub.

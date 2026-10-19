---
name: release-check
description: Verificação completa da branch de integração antes do merge de release para produção — worktree destacado limpo a partir de origin/<integration>, instalação congelada, gates completos, auditoria de dependências, imagem Docker saudável (se houver Dockerfile), gitleaks na pasta principal e semantic-release em dry-run (se configurado). Use antes de pedir o OK de uma release ou quando pedirem para "verificar se dá para lançar a versão", "checar a develop antes da release". NÃO use para validar um PR comum (use /flow:gates e /flow:review) nem para auditoria de segurança ampla (use qa:security).
argument-hint: "[ref; padrão: origin/<branches.integration>]"
---

# Verificação de release

Roda num **worktree destacado** da integração, sem depender do estado da pasta principal (que pode ter mudanças locais ou o dev server rodando). **Não altera a branch nem faz merge.**

> `pm`, `gates`, `forge` e `wt` vêm do plugin `flow`.

## Contexto

```bash
jq '.branches' .harness/config.json 2>/dev/null   # integration (padrão develop), production (padrão main)
MAIN=$(git rev-parse --path-format=absolute --git-common-dir | xargs dirname)   # pasta principal
```

Sem branch de integração (repo só com `main`), verifique `origin/<production>` e avise que não há release a montar.

## Passos

Rode cada etapa mesmo que uma anterior falhe, quando fizer sentido (ex.: gitleaks não depende do build), para o relatório sair completo.

1. **Worktree limpo** (a integração pode estar em uso na pasta principal, por isso `--detach`):

   ```bash
   git fetch origin <integration>
   W="$(mktemp -d)/$(basename "$MAIN")-release"
   git worktree add --detach "$W" origin/<integration>
   git -C "$W" log --oneline -1
   echo "$W"                      # anote o caminho: a limpeza (passo 8) usa ele literal
   ```

   Copie para `$W` só o que o build exige e o `.worktreeinclude` lista (ex.: `.env.example` → `.env` com valores de teste). Nunca segredo de produção.

2. **Instalação congelada:** `cd "$W" && pm install` (é frozen por padrão). Lockfile fora de sincronia é falha.

3. **Gates completos:** `gates` (format, lint, typecheck, test, build e extras do projeto). Anote o total de testes.

4. **Dependências:** `pm audit` (dependências de produção, as que vão para a imagem; o mesmo critério do CI). Alta ou crítica é falha, salvo exceção documentada no projeto.

5. **Imagem Docker** (só se houver `Dockerfile`):

   ```bash
   T="release-check-$(date +%s)"
   P=$(node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
   docker build -q -t "$T" .
   docker run -d --name "$T" -p 127.0.0.1:$P:<porta interna do EXPOSE> <env de teste: .harness/qa.md § Build de produção> "$T"
   ```

   - Com `HEALTHCHECK`: espere sair de `starting` e exija `healthy` (`docker inspect -f '{{.State.Health.Status}}' "$T"`).
   - Confira o status HTTP das rotas críticas em `http://127.0.0.1:$P`: lista do projeto (`.harness/qa.md`, `AGENTS.md`) ou, sem lista, `/`, `/robots.txt`, `/sitemap.xml` se existirem e uma rota inexistente (404).
   - Com `docker-compose.yml` de produção, rode também `docker compose config --quiet`.

6. **Segredos no histórico**, na **pasta principal** (num worktree o `.git` é um arquivo que aponta para fora do volume montado e o gitleaks não lê nada). Rode, liste e faça a triagem como em [references/gitleaks.md](references/gitleaks.md): binário local ou imagem fixa, `--redact` com relatório em JSON fora do repo, e cada achado classificado como falso positivo (exemplo de documentação, fixture, boilerplate → `.gitleaksignore` com fingerprint, num PR próprio) ou vazamento (FALHA, rotacionar). Achados todos falsos positivos são `OK com ressalva`, não FALHA.

7. **Release simulada** (só se o projeto usa semantic-release: `.releaserc*`, `release.config.*` ou chave `release` no `package.json`):

   ```bash
   cd "$W"   # worktree descartável: pode reescrever a config aqui
   node -e '
   const fs = require("fs");
   const keep = ["@semantic-release/commit-analyzer", "@semantic-release/release-notes-generator"];
   const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
   const src = pkg.release ? "package.json" : [".releaserc", ".releaserc.json"].find((f) => fs.existsSync(f));
   if (!src) throw new Error("config em YAML ou JS: monte o .releaserc.json à mão (ver abaixo)");
   const cfg = src === "package.json" ? pkg.release : JSON.parse(fs.readFileSync(src, "utf8"));
   cfg.plugins = (cfg.plugins ?? keep).filter((p) => keep.includes(Array.isArray(p) ? p[0] : p));
   if (src === "package.json") fs.writeFileSync(src, JSON.stringify(pkg, null, 2));
   else fs.writeFileSync(src, JSON.stringify(cfg, null, 2));
   '
   pm exec semantic-release --dry-run --no-ci --branches <integration>
   ```

   **Não use `--plugins` na linha de comando:** ele troca as entradas da config só pelos nomes e perde as opções, como o `preset: "conventionalcommits"`. O analisador volta ao preset angular, e a versão anunciada pode sair errada (ex.: `feat!:` sem major). O script mantém só os dois plugins, **com as opções**. Config em YAML ou JS: copie à mão as entradas desses dois plugins para um `.releaserc.json` no `$W` e apague a original.

   Só os plugins de **análise** e **notas** rodam: eles calculam a próxima versão e o changelog sem falar com a API do forge, então **nenhum token é necessário**. Nunca exporte token na linha de comando (`GITHUB_TOKEN="$(gh auth token)"`): isso materializa a credencial no ambiente e no log, e o Claude Code bloqueia. Se a verificação de push do git falhar, ela usa as credenciais git normais da máquina. Anote a versão anunciada. Sem semantic-release, mostre os commits desde a última tag (`git log $(git describe --tags --abbrev=0)..HEAD --oneline`).

8. **Limpeza** (sempre, mesmo com falha):

   ```bash
   docker rm -f "$T" 2>/dev/null; docker rmi "$T" 2>/dev/null
   git -C "$MAIN" worktree remove --force /tmp/…/<repo>-release   # caminho LITERAL anotado no passo 1
   ```

   Cada chamada do Bash é um shell novo: `$W` do passo 1 não existe mais aqui. Use o caminho **literal** que o passo 1 mostrou. Com ele, o hook do harness vê que o worktree é temporário e libera a remoção sem pedir confirmação.

## Relatório

Uma linha por etapa (OK / OK com ressalva / FALHA / PULADO com motivo), com números reais: commit verificado, total de testes, vulnerabilidades por severidade, status do healthcheck, rotas por status HTTP, resultado do gitleaks e versão anunciada. Esse bloco vai para a seção "Verificação" do PR de release.

Com qualquer FALHA, **não** peça o OK da release: reporte a falha com o trecho de log. `OK com ressalva` (ex.: achados do gitleaks todos falsos positivos) não é FALHA: peça o OK citando a ressalva.

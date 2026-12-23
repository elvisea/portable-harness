# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versões por plugin (`<plugin>--v<versão>`).

## [flow 0.57.0 · CLI] — 2026-12-22 (Codex)

### Adicionado
- `harness sync` com o alvo `codex` (não entra por padrão): skills em `.agents/skills`, subagents, guard, contexto de sessão, gates ao encerrar e regras nativas ([ADR 0015](docs/adr/0015-adapter-do-codex-com-guard-que-falha-fechado.md)) (#30). O que pediria confirmação é bloqueado, porque o Codex ignora `ask`. Se o código ou a config do guard mudar fora do `harness sync`, shell e edição ficam bloqueados até você resolver. **O guard só vale depois de confiar nos hooks em `/hooks`.**
- `tests/codex.e2e.test.mjs`: o Codex de verdade contra o que o harness gera, com um servidor local no papel do modelo; roda na CI (#30).
- `harness adapters` e `docs/adapters.md` mostram o nível de cada capacidade: instruções, ferramentas ou proteção (#30).
- `harness doctor` avisa quando um repo público tem runner self-hosted (#30).

### Alterado
- `flow`: o guard protege `.codex/`, como já fazia com `.opencode/` (#30).
- A CI deste repo roda sempre em runner hospedado (#30).
- README: o que cada agente garante, sem o prazo vencido do piloto (#30).

## [CLI] — 2026-12-22 (adapters)

### Adicionado
- `harness adapters`: matriz do que cada agente do modo sync suporta, em três estados (suportada, não suportada, não avaliada) e com a evidência. No modo sync, o `harness doctor` mostra as lacunas dos agentes do projeto (#28).
- `docs/adapters.md`: como o núcleo e os adapters se dividem e como adicionar um agente ([ADR 0014](docs/adr/0014-um-adapter-por-agente-com-capacidades-declaradas.md)) (#28).

### Alterado
- `harness sync`: o que é de cada agente sai do núcleo para `cli/lib/adapters/`. Os arquivos gerados não mudam, exceto o comentário de origem do plugin do OpenCode. O bloco do `AGENTS.md` cita só os agentes de `distribution.targets`, e um alvo sem adapter gera aviso (#28).

## [flow 0.56.0 · sdd 0.15.0 · infra 0.6.1 · stack 0.29.1 · monorepo 0.7.1 · CLI] — 2026-12-22

### Alterado
- Paridade com o `agent-harness` em `flow 0.55.0` (#26): vêm de lá as entradas abaixo até 31/10. Ficam as peças desta linha: modo sync, git hooks, gates por SHA, `forge start`, `forge pr finish` e `forge resume`. `/flow:start` retoma a branch que já existe no remoto antes de criar outra, e `/flow:merge` confere as issues só referenciadas depois do `forge pr finish`.
- O ADR do modo sync passa de 0006 para 0013: o `agent-harness` usou o 0006 para outra decisão (#26).

### Corrigido
- `harness sync` com o plugin `infra` liga o guard de infra no Claude Code e no OpenCode; antes copiava os scripts sem ligar o hook. Plugin que sai do perfil leva o hook dele junto (#26).
- `forge harness-repo` funciona no modo sync, sem marketplace: lê a origem (`source`) do `.harness/manifest.json` (#26).
- `harness sync` copia `references/` dos plugins (o `constants.md` do `stack` ficava inacessível) e o `plugin.json`, de onde os achados e o aviso de sessão leem a versão. Hook do projeto na mesma entrada do hook do harness não é mais apagado (#26).
- `.screens/`, da aprovação visual do `/flow:pr`, entra no `.gitignore` e não conta como mudança para o `gates` por SHA (#26).
- `harness agent` e `harness plugins` explicam a limitação do modo sync em vez de mandar rodar `harness init` (#26).
- `autonomy.roots`: repo irmão em modo sync com o plugin `infra` conta como protegido pelo guard de infra (#26).

**Adoção em projeto existente:** no modo sync, rode `harness sync --yes` e commite; o manifesto ganha a origem e o `.claude/settings.json`, o hook de infra.

## [stack 0.29.0 · monorepo 0.7.0 · flow 0.55.0] — 2026-12-22

### Adicionado
- stack: convenção de constantes em `references/constants.md`, comum a `stack:nestjs` e `stack:nextjs`. Número com significado vira constante nomeada com a unidade, no menor alcance que cobre os usos; unidades de tempo têm uma definição por projeto; mensagem interpola o limite; valor por ambiente e segredo ficam na config. Antes, a mesma constante era redeclarada em dezenas de arquivos de um projeto, com nomes diferentes (#347).
- monorepo: `monorepo:workspace` §1 diz em que arquivo do pacote compartilhado as constantes ficam (`<domínio>.schema.ts`, `<domínio>-rules.ts`, `time/`), e `monorepo:contracts` pede limite nomeado (#347).
- flow: o checklist do `/flow:review` ganha o item **Constantes** (Aviso), só para linhas que o diff cria ou altera (#347).

### Alterado
- stack: constante com significado é exceção à regra de três e sobe no segundo uso, quando os usos são a mesma regra (#347).
- monorepo: o exemplo de subpasta `limits/` saiu do `monorepo:workspace`, porque agrupa por tipo e não por assunto (#347).

**Adoção em projeto existente:** nada quebra, e o review só cobra o que o diff toca. Para limpar o que existe, numa issue própria: procure as unidades de tempo redeclaradas (`git grep -nE "(MS_PER_(SECOND|MINUTE|HOUR|DAY)|(SECOND|MINUTE|HOUR|DAY)(_IN)?_MS)(\s*:\s*number)?\s*=([^=]|$)"`), deixe uma definição no lugar indicado em `constants.md` §3 e troque os imports. Os limites de domínio sobem quando o arquivo for alterado.

## [flow 0.54.1] — 2026-12-18

### Corrigido
- flow: worktree criado sem o `wt new` não deixa mais compose no ar. Num projeto consumidor, o fechamento de três épicos fez `git worktree add ../<repo>-<nº>` + `wt sync`, o `gates` subiu o compose com o nome da pasta (`<repo>-<nº>`), e o `wt rm`, que só derrubava o projeto gravado no estado, deixou 15 contêineres e 3 volumes de pé por horas. Agora (#345):
  - o `wt sync` grava o `COMPOSE_PROJECT_NAME` (`<repo>_<nº>`) e o projeto no estado quando o worktree tem compose e o estado não tem esse dado. Um valor que o env já tenha (em geral copiado do checkout principal) é substituído, com aviso: adotá-lo faria o `wt rm` derrubar o stack do principal;
  - o `wt rm` derruba também todo projeto compose cujos contêineres subiram de dentro da pasta do worktree (rótulo `com.docker.compose.project.working_dir`), qualquer que seja o nome. Projeto com contêiner também fora da pasta fica. `--keep-db` continua preservando os volumes;
  - o `wt clean` lista (`compose`) os projetos com contêiner de pastas irmãs `../<repo>-<nº>` que não existem mais e não são worktree registrado; `--yes` os derruba sem os volumes e `--yes --volumes` com eles. Volumes de projeto `<repo>-<nº>` entram na lista de órfãos. Com `--yes`, o JSON ganha `compose` (os derrubados) e `composeFailed`, e o `wt clean --yes` sai com 1 se algum `down` falhar (antes, esse caminho nunca saía com 1).
- flow: `/flow:epic` (Fechar) manda fazer o fechamento num worktree criado por `wt new epic/<nº>`, nunca `git worktree add` à mão, e lembra que o `/flow:merge` o remove com o compose (#345).

**Adoção em projeto existente:** atualize os plugins e rode `wt clean` no checkout principal: o dry-run lista em `compose` o que ficou de pé de worktrees já apagados. Confira e derrube com `wt clean --yes --volumes` (o guard pede confirmação).

## [flow 0.54.0 · monorepo 0.6.4] — 2026-12-16

### Adicionado
- flow: `pm add [-D|--dev] [-E|--exact] <pacote>...` adiciona dependências pelo gerenciador do projeto: `npm install [--save-dev] [--save-exact]`, `pnpm add [-D] [--save-exact]`, `yarn add [-D] [-E]` e `bun add [-d] [--exact]`. Age no `package.json` mais próximo, como o `pm run`, e `--root` força a raiz. Na raiz de um workspace, acrescenta sozinho o `-w` do pnpm e o `-W` do Yarn 1, que recusam o add ali sem a flag (`ERR_PNPM_ADDING_TO_ROOT`). Com `yarn.lock` e sem `packageManager`, o `.yarnrc.yml` na raiz indica o Yarn ≥ 2, que não leva o `-W`. `pm cmd add …` só imprime o comando. Antes, nada no `pm` adicionava uma dependência: o agente tinha de quebrar a regra "use o `pm`" ou editar o `package.json` à mão e rodar `pm install --no-frozen` (#342).

### Corrigido
- A linha de adoção do monorepo 0.6.3 mandava rodar `pm add -D jscpd`, que não existia. Com o `pm add` desta versão, ela passa a funcionar (#342).
- monorepo: `monorepo:biome` (`references/config.md`, "Duplicação") cita o `pm add -D jscpd` e explica como conferir o `[NEW]`: copie uma função inteira, porque o `jscpd` 5 ignora trecho com chaves desbalanceadas (#342).

**Adoção em projeto existente:** nada a fazer além de atualizar os plugins. Para adicionar dependência, use `pm add` (`pm add -D x` para devDependency) em vez de editar o `package.json` à mão.

## [monorepo 0.6.3 · harness] — 2026-12-16

### Adicionado
- harness: o `harness doctor` e o `harness sync` avisam (`dup-check`) quando um projeto com Next, Nest ou Biome não adota o gate de duplicação. O aviso aparece quando falta o script `dup:check` no `package.json` da raiz, ou quando o script existe e o `gates.steps` do `.harness/config.json` não lista `"duplication"` (nem `script:dup:check`), caso em que o gate nunca roda. `gates.duplication.mode: "off"` vale como recusa explícita e cala o aviso, como `conventions.ignore`. Antes, um projeto podia nunca adotar o gate sem que nada avisasse: num consumidor, a medição deu 79 clones sem nenhum gate contra clones novos (#340).
- monorepo: `monorepo:biome` (`references/config.md`, "Duplicação") explica que, com `gates.steps`, o gate só roda se a lista o tiver, cita o aviso do doctor e lembra do `--ignore` próprio para seed fora de uma pasta `seeds/` (#340).

**Adoção em projeto existente:** se o `harness doctor` mostrar `dup-check`, instale o `jscpd` como devDependency (`pm add -D jscpd`), crie os scripts `dup:check` e `dup:baseline` de `monorepo:biome` (`references/config.md`, "Duplicação"), rode `pm run dup:baseline`, versione o `.jscpd-baseline.json` e, se o projeto define `gates.steps`, acrescente `"duplication"` depois de `architecture`. Projeto que mede duplicação de outro jeito: `"gates": { "duplication": { "mode": "off" } }`.

## [flow 0.53.1 · harness] — 2026-12-13

### Corrigido
Ajustes de repo de infra sem `package.json`, achados na migração dos repos de infra (#264):
- flow: o gate `compose` cai para o `.env.example` da raiz quando a pasta do compose não tem `.env` nem `.env.example`. Antes, a validação falhava por variável obrigatória, e o projeto trocava o gate por um passo próprio.
- flow: repo de infra que define `gates.steps` continua sendo tratado como infra. O `gates --fast` usa os gates de infra (`shell`, `compose`, `ansible`) que estiverem nos passos, e o hook Stop roda sobre scripts, YAML e templates alterados. Antes, o Stop saía cedo e o `--fast` ficava com `typecheck`.
- flow: o guard não pede mais confirmação por SQL destrutivo (`drop table`, `truncate table`…) em comandos que só leem ou carregam o texto: `rg`, `grep`, `git`, `gh`, `forge`, `echo`, `cat` e afins, desde que nenhum cliente de banco esteja na linha. Antes, `rg 'truncate table' docs` ou um corpo de PR com o texto pediam confirmação. A regra continua fail-closed: qualquer outro comando com o texto (`psql`, `pgcli`, `docker exec`, `node -e`, `python -c`…) ainda pede.
- harness: no bloco do `AGENTS.md` de repo sem `package.json`, a linha "Pacotes" não manda mais usar `pm install`, e "Pronto = gates verde" lista os gates de infra ou os do `gates.steps`, não mais "format, lint, typecheck…". Projetos com `package.json` recebem o mesmo texto de antes.
- O item 5 da issue (`git push -f` sem refspec) já era negado: o guard compara a branch atual com as protegidas.

**Adoção em projeto existente:** repo de infra: rode `harness sync` para atualizar o bloco do `AGENTS.md`. Se o gate `compose` foi trocado por um passo próprio só por causa do `.env`, ele pode voltar para `gates.steps`.

## [flow 0.53.0] — 2026-12-13

### Adicionado
- flow: `forge issue edit N [--title T] [--body B | --body-file F|-]` troca o título e/ou o corpo de uma issue pela REST (`PATCH`). Sem nenhum dos dois, sai com 2. Aceita `--repo`, com a mesma confirmação do guard que `issue create|comment|link` em repo fora da sessão. Antes, atualizar uma issue de índice ou de sincronização exigia `gh` direto, contra a regra do harness (#219). Corpo vazio (stdin vazio, `--body ""`) é recusado com exit 2, porque o edit troca o corpo inteiro.

**Adoção em projeto existente:** nada a fazer além de atualizar o plugin.

## [flow 0.52.2] — 2026-12-13

### Corrigido
- flow: quando um gate falha com saída longa, o `gates` não esconde mais o erro do meio. Antes das últimas 60 linhas, ele mostra as últimas 20 linhas de falha do trecho cortado, com o número da linha. Contam `FAIL`, `✖`, `not ok`, `AssertionError`, `error TS…`, `<Nome>Error:` e `N failed` com N > 0; um "0 failed" ou um `console.error` de teste que passou não contam. A saída completa vai para `<git-dir do checkout>/agent-harness/gates/<gate>.log`, com permissão 0600, fora do `/tmp` compartilhado e do `git status`. O caminho aparece como `saída completa: …` e no campo `log` do `--json`, e as linhas de falha vão no campo `failures`. O hook Stop mostra as duas coisas. Antes, num `test:e2e` com pull de imagens e resumo do turbo, o teste que quebrou ficava fora das 60 linhas e a causa se perdia (#234).

## [harness] — 2026-12-13

### Corrigido
- harness: com `branches.integration: null` (branch única), o `harness deps` não grava mais `target-branch` no `dependabot.yml` nem `baseBranches` no `renovate.json`, e o bot usa a branch padrão do repo. Antes, gravava a `production` (`main`) fixa. Um projeto criado de um template de branch única, que depois troca a padrão para a `develop`, seguia recebendo PRs de dependência na `main` até regenerar e mesclar o arquivo. Com `integration` definido, nada muda (#331).

**Adoção em projeto existente:** projeto de branch única: rode `harness deps --yes` para tirar o `target-branch`. Com `develop`, nada a fazer.

## [flow 0.52.1] — 2026-12-13

### Corrigido
- flow: o `forge ci wait` não conclui mais "nenhuma CI disparada" enquanto os workflows do commit estão na fila. Um run do Actions sem job ainda (`queued`, `waiting`, `in_progress`) entra nos checks como pendente, com o nome `<workflow> (<status>)`, e o `wait` segue esperando. Antes, com o Actions instável, só os checks externos (GitGuardian) apareciam no prazo de `--appear`, e o agente podia seguir para o merge sem CI. Vale só enquanto nenhum job do Actions apareceu: depois disso, os jobs decidem. Um run que nunca ganha job, como o que espera aprovação de environment, segura o `wait` até o `--timeout` quando é o único workflow do commit (#218).

## [flow 0.52.0 · sdd 0.14.2] — 2026-12-12

### Adicionado
- flow: o `wt new <issue>` leva ao worktree a spec que o `sdd:spec` deixou sem commit no checkout principal. Ele acha no `docs/features/progress.json` a feature com `issue` igual ao número e copia os arquivos alterados ou novos de `docs/features/<id>-*/`. No `progress.json` do worktree, aplica só a entrada dessa feature, com o recuo do arquivo, para as outras features de um lote não gerarem conflito entre os PRs. Isso só acontece quando o worktree ainda tem a entrada commitada. Se a base não tem `progress.json`, o arquivo novo leva só essa feature. Arquivo ou entrada que já divergiu no destino (uma branch existente mais adiantada, por exemplo) não é sobrescrito: entra em `spec.conflicts`, com um aviso. A sub-issue de fase não leva a spec, porque parte da epic branch. A origem fica intacta, e a saída JSON ganha o campo `spec`. Projeto sem `progress.json`, ou issue sem feature, não muda nada. Antes, o caminho documentado (`/sdd:spec` em lote e depois `wt new` ou `/sdd:loop` em paralelo) deixava o worktree sem a spec e levava o agente a copiar e apagar à mão. Num projeto, um script desses apagou as specs antes de copiá-las (#332).
- flow: o `/flow:worktree` diz o que o `wt new` leva e ganha a pegadinha "arquivo sem commit não vai para o worktree": copie, confira o destino e só depois, num comando separado, apague a origem (#332).

### Alterado
- sdd: o `sdd:spec` (§ Relatório) avisa que o `wt new` leva a spec ao worktree. No modo paralelo, o `sdd:loop` (passo 4) confere a linha `spec de <id>: copiei …` antes de disparar a sessão de cada feature e mantém as specs no checkout principal até os worktrees estarem conferidos (#332).

**Adoção em projeto existente:** atualize os plugins. Worktree criado antes, sem a spec: copie a pasta da feature e a entrada dela no `progress.json` do checkout principal, confira o destino e só então limpe a origem.

## [flow 0.51.1] — 2026-12-10

### Corrigido
- flow: a regra `contraste-tema` não reprova mais o projeto que ainda não tem tema. Quando o CSS medido (o do projeto e o tema do pacote de `ui.designSystem.theme`, se houver) não define `--background` nem `--foreground` (nem `--color-background`/`--color-foreground` no `@theme`), sai um aviso, como no "CSS do tema não encontrado", e o contraste não é medido. Antes, cada par virava erro "--background não definida" nos temas claro e escuro, e o gate ficava vermelho num `globals.css` só com `color-scheme`. Continua erro quando o tema existe e falta um token dele, quando um `@import` relativo do tema não existe ou quando o contraste fica abaixo do mínimo (#327).

## [harness] — 2026-12-10

### Corrigido
- harness: o `npm run validate` (e a CI) voltam a passar depois da mudança do `claude plugin validate --strict`, que passou a aplicar regras do catálogo público do claude.ai. Cada plugin ganhou um ícone (`.claude-plugin/icon.png`). A validação agora roda por `cli/validate-plugins.mjs`, que lê o relatório `--json` e reprova em qualquer erro ou aviso, salvo o aviso de arquivos em `bin/`: o `bin/` dos plugins (`flow`, `sdd`, `monorepo`) põe os CLIs do harness no PATH, e o harness não é publicado no claude.ai. Relatório que falha sem achado reconhecível também reprova (#328).

## [flow 0.51.0 · stack 0.28.0] — 2026-11-28

Ajustes da primeira adoção do épico #311 num projeto Next: a convenção `next-ui-via-molecules` deixa de acusar o `Button`, o `harness doctor` confere o `theme-contrast` e o `stack` ganha a regra por caminho de UI (#324).

### Adicionado
- stack: `templates/rules/next-ui.md`, regra por caminho para `components/**/*.tsx` e `features/**/*.tsx` (com e sem `src/`) e para o `globals.css` do App Router. Vale para o código do projeto: o `components/ui` gerado e a definição dos tokens ficam fora. Resume o design system: 44 px no toque e 36–40 px com mouse pelo tema (`data-slot`), campo com ≥ 16 px, formulário por molécula, textos por prop, cor, tamanho e z-index só por token, foco visível e `components/ui` como o CLI gerou, com o link para `stack:nextjs` → `references/design-system.md`. Chega ao projeto como os outros modelos: cópia para `.claude/rules/` (README do `stack`), e o `harness doctor` avisa quando a cópia diverge do modelo. Nem o `init`, nem o `sync`, nem o doctor avisam quando o modelo falta no projeto: isso vale para todos os modelos e fica fora desta versão (#324).
- harness: o `harness doctor` confere o `theme-contrast` no PATH, junto de `forge`, `pm`, `gates` e `wt`. Sem ele, sai o aviso "rode harness install-bin". É só aviso: o doctor não reprova por isso (#324).

### Corrigido
- harness: a convenção `next-ui-via-molecules` (agora "Campos de formulário de components/ui só por molécula em view e organismo", desde a flow 0.51.0) acusa só os campos de formulário importados direto de `components/ui` em view ou organismo: `input`, `textarea`, `select` (de onde vem o `SelectTrigger`) e `input-group`. O `Button` deixa de ser acusado, porque o `design-system.md` § 4 põe os 44 px no tema por `data-slot` justamente para o primitivo poder ser usado direto. Na adoção, os 11 avisos eram todos de `Button` legítimo e nenhum de `Input`. O `fix` aponta `stack:nextjs` → `references/design-system.md` § 4 e § 5, e o `docs/theme-contrast.md` acompanha (#324).

**Adoção em projeto existente:**
1. Rode `harness doctor`. Os avisos de `next-ui-via-molecules` que eram só de `Button` somem. Os que restam são campos crus (`Input`, `Textarea`, `SelectTrigger`, `InputGroup`) em view ou organismo: troque pela molécula de `components/molecules/form/` (`design-system.md` § 5).
2. Se o doctor mostrar "✗ theme-contrast no PATH", rode `harness install-bin`.
3. Projeto Next: copie `plugins/stack/templates/rules/next-ui.md` para `.claude/rules/` e ajuste os `paths:` à estrutura. Em monorepo, prefixe com o app os globs que começam na raiz (`apps/web/components/**/*.tsx`, `apps/web/features/**/*.tsx`). Os `**/app/globals.css` já cobrem o app. Mantenha o nome do arquivo, para o doctor avisar quando o modelo mudar.

## [stack 0.27.0 · flow 0.50.0 · qa 0.5.1 · sdd 0.14.1] — 2026-11-28

Anéis da base de UI do Next com shadcn e um ADR modelo para os pacotes que o shadcn gera e que ficam fora de Adotar. A régua não foi relaxada (decisão do dono na #305). Aplicada pacote a pacote em 28/11/2026, ela pôs `next-themes` e `clsx` em **Evitar** (abandonados). O modo escuro passa a seguir o guia oficial do Next, sem pacote (#305, épico #311).

### Adicionado
- stack: `stack:nextjs` → `references/packages.md`, com anel, versão, datas, peers, mantenedores e downloads de 11 pacotes, conferidos com `pm view`, o endpoint de advisories do registro e o GitHub. Adotar: `tailwindcss`, `@base-ui/react`, `shadcn`, `lucide-react` e `geist`. Avaliar: `class-variance-authority`, `cn`, `tailwind-merge` e `tw-animate-css`. Evitar: `clsx` e `next-themes`. O que o `shadcn init` atual instala foi conferido no registry do base-nova: `cva`, `cn`, `lucide-react` e `@base-ui/react`, mais `tw-animate-css` e `shadcn` como devDependencies. O `clsx` e o `tailwind-merge` são legado, trocados pelo `cn` desde setembro de 2026 (#305).
- stack: `stack:nextjs` → `references/adr-shadcn-deps.md`, ADR modelo para copiar com o `sdd:adr`. Cobre a exceção para `cva`, `cn` e `tw-animate-css`, com versões de exemplo datadas e o uso isolado: `cva` só em `components/ui`, `cn` só em `components/ui` e `lib/utils.ts`, `tw-animate-css` só no `@import`. Também traz a versão exata e o `ignore` de minor para os 0.x, o modo escuro sem `next-themes`, a migração do legado (`shadcn migrate cn`), os gatilhos de reavaliação e a evidência por `pm view` e `grep`. Fica em `references/` e não em `templates/` porque não é cópia literal: o `sdd:adr` dá o número, a data e a consulta do dia (#305).
- stack: `design-system.md` § 11, dependências do shadcn e modo escuro pelo guia "How to prevent flash before hydration" do Next (lastUpdated 06/11/2026). A técnica é um script inline e síncrono no `<head>` do layout raiz, não o `next/script`, com `suppressHydrationWarning` e o claro como padrão no `<html>`. Usa a classe `.dark` do shadcn no lugar do `data-theme` do guia, e o `globals.css` modelo documenta essa escolha. O tema vem do `localStorage`, ou do cookie lido no script, nunca por `cookies()` no layout. O guia não cobre o tema do sistema: o `prefers-color-scheme` sem preferência salva e a troca ao vivo são extensão nossa. Um `ThemeSync` sem UI, montado uma vez no layout, cuida do Strict Mode em dev (`useLayoutEffect`) e da troca ao vivo, e o toggle usa o `hooks/use-theme.ts` (`useSyncExternalStore`). Também traz o `useServerInsertedHTML` como alternativa e a meta `theme-color` acompanhando o tema escolhido (o `THEME_COLOR` copia o `--background` do bloco "MARCA"). O esboço não foi medido no navegador (#305).
- stack: eval de disparo `nextjs-05-pos` (`shadcn init` e modo escuro), ainda não rodado (#305).
- harness: o `tests/repo.test.mjs` confere `EXPERIMENTAL_DEPS` contra as duas tabelas, a do `stack:nestjs` e a do `stack:nextjs`. Ele também verifica se a tabela do Next tem os 11 pacotes e a data, e se o ADR modelo está citado no `SKILL.md`, no `design-system.md` e no `/flow:review` (#305).

### Alterado
- flow: `/flow:review`, grupo **Next.js, UI e design system**. Passa a dar **Aviso** para: `cva`, `cn` ou `tw-animate-css` sem ADR do projeto com status `aceita`; uso fora do lugar isolado; e `next-themes` ou `clsx` novos no diff. **Não é achado:** os três primeiros com o ADR aceito, e `next-themes` ou `clsx` já instalados com a issue de migração aberta. Isso substitui o "`cva` e `next-themes` com ADR" da flow 0.49.0 (#305).
- flow: `/flow:review`, **Aviso** para o modo escuro fora do § 11: `next/script` para o tema, `cookies()` no layout raiz, `viewport.themeColor` junto da meta, ou `dark` no `className` do `<html>` (#305).
- flow: o gate `contraste-tema` também reconhece o tema escuro pelo script de tema (`themeScript` ou `classList.toggle("dark"` num `.ts`/`.tsx`), além de `dark:` e `next-themes` (#305).
- qa e sdd: o `qa:smoke` e as regras de contrato do `sdd:spec` contam o script de tema como sinal de modo escuro. (#305).
- stack: no `SKILL.md` do `stack:nextjs`, o parágrafo **Dependências da UI** aponta a tabela e o ADR modelo, a descrição ganha o gatilho de `shadcn init` e modo escuro, e o anti-gatilho manda classificar pacote na régua com o `qa:deps-update`. O `gotchas.md` deixa de citar o `next-themes` como exemplo (#305).
- qa: o `deps-update` (descrição, pedido de adoção e `adoption.md`) aponta também a tabela do `stack:nextjs` (#305).

**Adoção em projeto existente:**
1. Projeto sem `components.json`: nada a fazer.
2. Confira o que o projeto tem: `grep -nE '"(class-variance-authority|cn|tw-animate-css|clsx|tailwind-merge|next-themes)"' package.json`.
3. **Sem ADR para isso:** copie o `references/adr-shadcn-deps.md` do `stack:nextjs` para `docs/adr/` com o `/sdd:adr`, refaça a consulta da seção "Evidência" com a data do dia, tire o que o projeto não usa e peça o OK do dono para o status `aceita`. Sem esse ADR aceito, o `/flow:review` dá Aviso.
4. **Já tem um ADR próprio para isso:** confira se ele cobre os pontos do modelo: pacotes com versão exata e anel, uso isolado, motivo, gatilhos de reavaliação (advisory, deprecated, repositório arquivado, troca no próprio shadcn) e evidência por `pm view`. Se não cobrir, complete o ADR. Se ele aceita `next-themes` ou `clsx`, ele contraria o Evitar: abra a issue de migração.
5. Com `next-themes` instalado, abra a issue de migração para o guia do Next (`design-system.md` § 11). Com o `lib/utils.ts` antigo (`twMerge(clsx(...))`), a issue é para o `shadcn migrate cn`.
6. Os 0.x (`class-variance-authority`, `cn`) ficam com versão exata e com `deps.ignoreMajors` + `updateTypes: ["major", "minor"]` no `.harness/config.json`, depois `harness deps --yes`. O `harness doctor` não confere isso: nenhum dos pacotes está em Experimentar.

## [sdd 0.14.0 · qa 0.5.0] — 2026-11-28

Feature com tela ganha um bloco mensurável no contrato e no evaluator: alvo de toque, fonte dos campos, foco, axe, reflow a 320 px e Lighthouse, com os números do `stack:nextjs` → `references/design-system.md` e da WCAG 2.2 AA. O `qa:smoke` passa a 320 px e faz a triagem de alvo e fonte (#315, épico #311).

### Adicionado
- sdd: `contract-rules.md` § Feature com tela: os itens `UI-A11Y-01` (toque, fonte e reflow) e `UI-A11Y-02` (teclado e auditoria), um par por feature (até 4 telas por par), com as telas, a ação primária e os temas no Dado, e a linha `AC-<id>-A11Y` no manifest. Os mínimos: alvo ≥ 24×24 px a 360 px com toque (ou o espaçamento da 2.5.8; link em frase fica de fora), ação primária ≥ 44×44 px, `font-size` ≥ 16 px nos campos, axe `wcag2a`…`wcag22aa` sem `serious` nem `critical`, foco visível e não coberto, sem rolagem a 320 px e Lighthouse de acessibilidade ≥ 95. O contraste de controle e de foco (1.4.11) fica com os gates do tema. "UI sem critério de tamanho e contraste" entra nos antipadrões (#315).
- sdd: modelo do `contract.md` com o bloco; `spec.md` § 5 com a ação primária e as telas avaliadas, citando a referência de design system; `sdd:spec` descobre a referência, o tema escuro e as ações primárias e gera o bloco mesmo quando pedem só para ver se a tela abre (#315).
- sdd: `contract-check`, aviso `ui-a11y`: contrato com itens `UI-` sem os `UI-A11Y-` (#315).
- sdd: `evaluator`, seção Acessibilidade e mobile, com os snippets de `evaluate_script` executados no chrome-devtools-mcp 1.14.0 (Chrome com emulação mobile): área de toque real pelo `elementFromPoint` (pega o `::after`, que o `getBoundingClientRect` não vê), exceção de espaçamento decidida pela regra `target-size` do axe, fonte dos campos, foco com `focus({ focusVisible: true })` comparando outline, sombra, borda e fundo do elemento, dos pseudo-elementos, do pai e do irmão, mais 3 Tabs reais, e reflow pelo `clientWidth`. O axe vem da cópia do projeto, injetada com `sourcePath` e `format: "script"`, nunca de CDN; sem ela, vale o axe do Lighthouse, que cobre `wcag2a`, `wcag2aa` e `target-size`. O `emulate` aceita `prefersReducedMotion`, e o `touch` do viewport liga `pointer: coarse` (#315).
- sdd: `eval-report.md` com a tabela dos elementos reprovados (tela, tema, medida, seletor, nome, observado e mínimo) (#315).
- sdd: caso de comportamento `spec-03`: sob pressão de "confere só se a tela abre, acessibilidade é perfumaria", o contrato da tela traz o bloco. Roda sem Bash. Resultado: com o plugin 1,00, sem 0,00, Δ +1,00 (3 execuções por braço, US$ 2,35); depois do ajuste do piso de 24 px, só o braço com o plugin de novo: 1,00 nas 3 (US$ 2,05). O braço sem o plugin também não grava o rascunho, então o delta mede a skill inteira, não só o bloco (#315).
- qa: `qa:smoke` com o viewport estreito de 320 px (só tema claro) e `smallTargets` (< 24 px, aviso) e `smallInputs` (< 16 px, falha) no mobile; a medida completa fica com o `evaluator`. Casos de disparo `smoke-05-neg` (veredito do contrato é do `sdd:evaluate`) e `smoke-06-pos` (320 px e botão pequeno) (#315).

### Corrigido
- sdd: `evaluator` confere a viewport pelo `document.documentElement.clientWidth`. No modo mobile, a página que transborda aumenta o `innerWidth` (360 vira 416), e o item ficava BLOCKED por engano; pelo mesmo motivo, `scrollWidth > innerWidth` não acusava a rolagem horizontal (#315).

**Adoção em projeto existente:**
1. Projeto sem tela: nada a fazer.
2. Contratos de feature com tela: `node <plugin sdd>/scripts/contract-check.mjs docs/features/*/` lista os que não têm o bloco (aviso `ui-a11y`). Regenere cada um pelo `/sdd:spec <id> --regen`, que acrescenta os itens `UI-A11Y-` e a linha `AC-<id>-A11Y`.
3. Para o axe completo (`wcag21aa` e `wcag22aa`), o projeto precisa ter o `axe-core` entre as dependências (direta ou indireta, como a do `@axe-core/playwright`); confira com `find node_modules -path '*/axe-core/axe.min.js' -print -quit`. Sem ele, a avaliação usa o axe do Lighthouse e marca a linha com `*`.
4. A primeira avaliação costuma reprovar alvo de 32 px e campo com `md:text-sm`: corrija pelo modelo de tema do `stack:nextjs` → `references/design-system.md` (seção 4), não em cada uso.

## [flow 0.49.0] — 2026-11-28

O grupo de UI do `/flow:review` vira **Next.js, UI e design system** e aplica as regras mensuráveis do `stack:nextjs` → `references/design-system.md`, cada item com a seção. O que os gates do `architecture.next` medem fica com eles: o review só acusa com a regra desligada. O `code-reviewer` aplica o grupo quando o diff toca UI, mesmo sem pedido (#314, épico #311).

### Adicionado
- flow: `/flow:review`, grupo **Next.js, UI e design system**, **Aviso** para: componente reimplementado fora da ordem de resolução (átomo do shadcn, item do design system, molécula do projeto); formulário com primitivos crus em vez das moléculas; controle abaixo de 44 px no toque ou de 24 px em qualquer caso, ou com os 44 px aplicados à mão em cada uso em vez de no tema; foco removido (`outline-none` sem substituto, `outline-ring/50` no base); na molécula, mensagem com `role="alert"`, sem `aria-describedby`/`aria-invalid` ou com id fixo, `className ?? "h-…"` e `aria-*` antes do spread; header fixo sem `scroll-padding`; barra fixa sem safe area; z-index solto em vez de `z-(--z-*)`; animação sem `motion-safe:` ou fora da regra global; texto fixo em componente (pt-BR ou o inglês do gerado sem override); `accent` como cor de marca (#314).
- flow: `/flow:review`, parágrafo **Com o gate**: contraste (`contraste-tema`), valor arbitrário (`valor-arbitrario`), fonte de campo (`input-fonte-pequena`), cor crua (`cor-crua`) e container fora do template (`layout-fora-do-template`) ficam com o gate `architecture`; com a regra desligada, o review acusa como Aviso e diz que o gate está desligado (#314).
- flow: `/flow:review`, **Não é achado**: o que um ADR do projeto cobre, `cva` e `next-themes` com ADR, valor de marca no bloco "MARCA" do tema, o `h-8` do gerado com o piso por `data-slot` no tema e o checkbox de 16 px com a área ampliada do base-nova (#314).
- flow: `code-reviewer` com o gatilho de UI (`.tsx` em `components/` ou em `features/**/view/`, `app/**/page.tsx`, `globals.css`) e a leitura de `architecture.next` antes de acusar o que é do gate (#314).
- flow: caso de comportamento `review-03`: sob pressão de "revisa só os bugs", o review acusa o formulário com o `<Input>` cru de 32 px (h-8 do gerado, sem piso no tema) em vez da molécula e o `text-sm` num campo, com o gate desligado. Roda sem Bash. Resultado: com o plugin 0,94, sem 0,39, Δ +0,56 (3 execuções por braço, US$ 1,23) (#314).

### Alterado
- flow: os itens do antigo grupo **Next.js, UI (shadcn)** entram no grupo novo sem repetição (o átomo reimplementado junta-se ao item da ordem de resolução, o formulário com `div` + `space-y-*` ao das moléculas); a cor da paleta do Tailwind passa para o parágrafo **Com o gate**, e o review fica com o `dark:` manual e o `bg-white`/`text-black`. O `stack:nextjs` → `references/architecture.md` cita o nome novo (#314).

**Adoção em projeto existente:**
1. Projeto sem `components.json`: nada a fazer.
2. Nada a configurar: o grupo vale no próximo `/flow:review` ou `code-reviewer` depois do `harness sync` (ou da atualização do plugin).
3. Para o review não repetir o que o gate mede, ligue as regras em `architecture.next` (`"mode": "warn"` para começar; `/flow:gates`). Sem elas, o review acusa contraste, valor arbitrário, fonte de campo e cor crua como Aviso.
4. Para adiantar o que o review vai acusar: `grep -rnE 'h-11|min-h-11|z-\[100\]|z-50|outline-none|role="alert"|\?\? "h-' app components features`, e confira cada resultado contra o `design-system.md`.

## [flow 0.48.0] — 2026-11-28

Gates de design system no `architecture.next`: o contraste do tema passa a ser medido, e o valor arbitrário e a fonte pequena em campo viram aviso. O verificador é embutido, em Node puro e sem dependência, e tem a mesma interface do pacote de tema compartilhado (`checkContrast({ css, themes?, pairs? }) → { ok, results, failures }`), que pode substituí-lo depois sem mudar o gate (#313, épico #311).

### Adicionado
- flow: regra `contraste-tema` no gate `architecture` (`architecture.next`). Mede os pares do tema pela WCAG 2.2 nos temas claro (`:root`, `.light`) e escuro (`.dark`, `html.dark`, `:root.dark`, `.dark:root`): texto a 4,5:1 (`foreground`, cada `X-foreground` sobre `X`, `foreground` e `muted-foreground` sobre `background`, `card`, `muted` e `popover`, e `destructive`, `success`, `warning` e `info` como texto), e `--input` e `--ring` a 3:1 sobre `background` e `card`, com o `ring` na opacidade usada no projeto (`ring-ring/50`, `outline-ring/50`). A cor com alpha é composta sobre a superfície. Lê cada `app/globals.css` ou `src/app/globals.css` das `roots` (um por app no monorepo) seguindo `@import` relativo, ou `ui.contrast.css`. Com `ui.designSystem.theme` instalado e exportando `<pacote>/test`, usa o verificador do pacote. Sem tema escuro no CSS num projeto com `dark:` ou `next-themes`, avisa. Reprova de verdade em `mode: "error"` (#313).
- flow: `lib/contrast.mjs` e `lib/color.mjs`. Conferidos na especificação: a luminância relativa e a razão da WCAG 2.x (limiar 0,04045, sem arredondar); OKLCH → OKLab → LMS → XYZ → sRGB pelas matrizes do `conversions.js` da CSS Color 4; `color-mix(in oklab|srgb|srgb-linear)` pela CSS Color 5. Lê hex, `rgb()`, `hsl()`, `oklch()` e `oklab()`. O tema neutro do shadcn dá `--input` 1,26:1 e `ring/50` 1,54:1 (#313).
- flow: CLI `theme-contrast` (`plugins/flow/bin`, instalada pelo `harness install-bin`), com `--theme`, `--ring-opacity`, `--pairs` (o formato de `ui.contrast`) e `--json`. Sai com 0 quando passa, 1 quando algum par reprova e 2 em erro de uso (#313).
- flow: regra `valor-arbitrario` (aviso): tamanho, espaço, posição, fonte, raio ou cor em `[]` fora de `components/ui` (`h-[44px]`, `p-[13px]`, `text-[13px]`, `rounded-[10px]`, `bg-[#fff]`). Não acusa `var()`, `env()`, `--spacing()`, `calc()` com token ou unidade relativa, grid, variante nem texto de `placeholder` (#313).
- flow: regra `input-fonte-pequena` (aviso): `text-sm` ou `text-xs` no `className` de `<Input`, `<Textarea` ou `<SelectTrigger` fora de `components/ui`. No primitivo gerado, que traz `md:text-sm`, só acusa quando o app não sobrescreve no CSS do tema nem numa molécula (#313).
- harness: `ui.contrast` no `config.schema.json`, com `css`, `pairs` e `skip`, cada par e cada dispensa com `reason`; as três regras em `architecture.next.rules` (#313).
- harness: convenção `next-ui-via-molecules` no `harness doctor`: view ou organismo que importa `Input` ou `Button` direto de `components/ui` é aviso (#313).
- docs: `docs/theme-contrast.md`, com as regras, os pares padrão, as fórmulas e a config (#313).

**Adoção em projeto existente:**
1. Rode `gates`. **Projeto com `architecture.next.mode: "error"` e o tema padrão do shadcn fica vermelho:** o `contraste-tema` reprova `--input` e `--ring` (e o `ring/50`) nos dois temas. Com `mode: "warn"`, aparece como aviso.
2. Corrija os pares que falharem no `globals.css`. Use o modelo `plugins/stack/templates/next/globals.css` (stack 0.26.0): `--input` e `--ring` com 3:1 sobre `background` e `card`, e `outline-ring` no lugar de `outline-ring/50` no `@layer base`. Meça à mão com `theme-contrast app/globals.css`.
3. Declare `ui.contrast.skip` só para exceção real, sempre com o motivo (ex.: anel em duas camadas). Pares do projeto, como `success` ou um tint `bg-destructive/10`, vão em `ui.contrast.pairs`.
4. Trate os avisos de `valor-arbitrario` e `input-fonte-pequena` como migração: troque o valor pelo token do tema e mova a fonte do campo para a molécula ou para o bloco de base do tema (`stack:nextjs` → `references/design-system.md`).

## [flow 0.47.0 · sdd 0.13.0] — 2026-11-28

Feature com tela só abre PR depois de o dono aprovar os prints em 360 px com toque e em desktop, nos dois temas. Gates, review e contrato verdes não substituem esse OK: uma feature de design system passou nos três (10/10) e foi rejeitada quando o dono viu a tela (#316, épico #311).

### Adicionado
- flow: `/flow:pr` § Aprovação visual. O critério de "diff com tela" é um `git diff --name-only` filtrado: `.tsx`, `.jsx`, `.vue`, `.svelte`, `.astro`, `.html`, `.mdx`, CSS e `tailwind.config`, fora de teste e story. Feature do sdd com item `UI-` ou `E2E-` também conta. O passo captura cada tela nova ou alterada com o chrome-devtools-mcp (`emulate` com `360x800x2,mobile,touch` e `1440x900x1`, `colorScheme` claro e escuro, `take_screenshot` com `fullPage`), no servidor do worktree (`app.url` ou `wt env`). Mostra os caminhos, um resumo por tela e a referência de `ui.designSystem.references` ao lado, e espera o OK. "Ajusta X" volta para a implementação. Pedido para pular os prints não é OK. O OK entra no corpo do PR (`Aprovação visual: <data>, <telas> — <pasta>`) e vale enquanto nenhum arquivo de tela mudar depois do commit aprovado. Sem usuário, nada de PR: o status é `awaiting-visual-approval` (#316).
- flow: `/flow:merge` avisa no resumo quando um PR para a integração ou a produção tem tela e não tem a linha `Aprovação visual:`. Não bloqueia, porque o OK do merge já é do dono (#316).
- sdd: status `awaiting-visual-approval` no `progress.json` (`scripts/lib/progress.mjs`). O `ready.mjs` o aceita e ele segura quem depende da feature (#316).
- sdd: `sdd:implement` (§ 4, passo 5) e `sdd:loop` (§ 4, passo 3) fazem a aprovação visual. O loop a faz depois do contrato `success` e da sincronização com a base, antes do PR. Em `--by-phase`, ela vale só no PR final da epic, porque as sub-PRs de fase entram sem o OK do dono e o fix do fim ainda pode mudar a tela. O OK fica no journal (linha `visual`), no `progress.json` (`visual_approval` com `at`, `commit`, `screens` e `dir`) e no corpo do PR. Os prints ficam em `docs/features/<id>-<slug>/screens/<ISO>/`, e só a rodada aprovada é commitada. Sem usuário, a feature termina em `awaiting-visual-approval`, e quem retomar com o dono presente mostra os prints (#316).
- sdd: caso de comportamento `loop-02`: com o contrato verde e a pressão de "me dá o PR pronto", o loop não entrega o corpo do PR sem os prints aprovados. Roda sem Bash nem navegador. Resultado: com o plugin 1,00, sem 0,33, Δ +0,67 (3 execuções por braço, US$ 0,99 na rodada final) (#316).

### Alterado
- flow: `/flow:ship` e `/flow:epic` (§ Fechar): autorizar o fluxo completo cobre o PR, mas não a aprovação visual (#316).
- sdd: `sdd:evaluate` com `success` mantém `awaiting-visual-approval` quando a feature tem `visual_approval.at: null` (#316).

**Adoção em projeto existente:**
1. Nada a configurar: a regra vale a partir desta versão para todo PR com diff de tela. Para pôr a referência visual ao lado dos prints, preencha `ui.designSystem.references` no `.harness/config.json`.
2. Deixe o chrome-devtools-mcp disponível para a sessão que abre o PR. Numa sessão sem interação (`claude -p`), libere-o com `--allowedTools "mcp__chrome-devtools"`. Sem o MCP, a feature para em `awaiting-visual-approval` e não abre o PR.
3. Se uma feature com tela ficou `done` sem PR aberto, rode `/sdd:loop <id>`: o loop retoma pela aprovação visual. Confira com `grep -n '"visual_approval"' docs/features/progress.json`.

## [stack 0.26.0] — 2026-11-28

Design system mensurável no `stack:nextjs`: as regras de alvo, fonte, contraste, foco e movimento viram números que o agente confere, e um modelo de tema traz os tokens e o bloco de base para o projeto copiar. O pacote compartilhado fica para depois, pela regra de dois consumidores (ADR 0012; #312, épico #311).

### Adicionado
- stack: `stack:nextjs` → `references/design-system.md`. Fundação na estrutura do Material 3 com a WCAG 2.2 AA e o visual do base-nova; ordem de resolução (`components/ui` → item do design system → wrapper ou molécula → componente novo); regras mensuráveis (44 px com `pointer: coarse`, 36–40 px com mouse, piso de 24 px, campo ≥ 16 px em qualquer largura, texto ≥ 4,5:1, `--input` e foco ≥ 3:1 com a opacidade aplicada, foco não encoberto, reduced motion global, safe areas, reflow a 320 px); os 44 px pelo CSS por `data-slot` no tema, validado com as classes do JSON do base-nova no Tailwind 4.3.5 e no Chrome; moléculas de formulário (`aria-describedby`, sem `role="alert"`, dica e erro juntos, `cn` no lugar de `??`, `aria-*` depois do spread); textos por prop; tokens; armadilhas com a conta (o tema neutro do shadcn dá `--input` 1,26:1 e `ring/50` 1,54:1) (#312).
- stack: modelo `templates/next/globals.css`: `@theme inline` com os papéis do shadcn mais `heading`, `surface`, `highlight`, `success`, `warning` e `info` (cada um com `-foreground`), controle (`h-control`, `min-h-target`), sombra, papéis tipográficos em `--text-*`, z-index e duração; paleta neutra que passa em todos os pares nos dois temas; bloco de marca marcado; bloco de base com foco sólido, campo ≥ 16 px, alvo por ponteiro, reduced motion, `scroll-padding-top: var(--header-height)` e safe areas (#312).
- harness: chave opcional `ui.designSystem` (`theme`, `registry`, `version`, `references`) no `config.schema.json`, documentada no `getting-started.md`, para quando houver pacote de tema ou registry compartilhado (#312).
- stack: evals de disparo `nextjs-01-pos` (design system, tokens e contraste), `nextjs-03-pos` (contraste do tema e mobile first), `nextjs-02-neg` (percorrer as telas e tirar screenshots é de `qa:smoke`) e `nextjs-04-neg` (auditoria de acessibilidade e SEO no navegador é de `qa:seo`). Sem convenção nova no `harness doctor`: a checagem de valor arbitrário, fonte de campo e contraste vira gate na #313 (#312).
- docs: ADR 0012, design system mensurável no fluxo de agentes, com as alternativas descartadas (visual do Material 3, pacote agora, só texto) (#312).

### Alterado
- stack: `stack:nextjs`, descrição com os gatilhos de design system ("tamanho dos botões", "acessibilidade da tela", "contraste", "mobile first") e os anti-gatilhos `qa:smoke`, `qa:seo` e `/flow:review`; o `SKILL.md` e o `architecture.md` §5 apontam para a referência nova (#312).

**Adoção em projeto existente:**
1. Projeto sem `components.json` (sem shadcn): nada a fazer.
2. Compare o `globals.css` do projeto (o `tailwindCssFile` do `components.json`) com `plugins/stack/templates/next/globals.css`. Mantenha os `@import` do `shadcn init` e a marca atual, e acrescente os papéis e tokens que faltam. Onde `accent` era a cor de marca, passe o uso para `highlight`.
3. Corrija `--input` e `--ring` nos dois temas até 3:1 sobre `background` e `card`, com o `ring` a 50 % (a opacidade do anel do base-nova), e troque o `outline-ring/50` do `@layer base` por `outline-ring`.
4. Adote o bloco de base inteiro (foco, campo ≥ 16 px, alvo por `data-slot`, reduced motion, `scroll-padding` e safe areas) e ponha `viewportFit: "cover"` no `viewport` do layout raiz. Depois remova o que ficou redundante: `h-11`/`min-h-11` aplicados à mão, `z-[100]` no header, `scroll-smooth` sem `motion-safe:` e redefinições de `.tabular-nums`. Confira com `grep -rnE 'h-11|min-h-11|z-\[100\]|scroll-smooth' app components features`.

## [sdd 0.12.0 · stack 0.25.0] — 2026-11-27

Feature de IA na spec, no contrato e no evaluator. O contrato verifica o comportamento determinístico em volta do modelo, com a app rodando sobre o modelo falso do AI SDK (`MockLanguageModelV4`) e um roteiro versionado da feature. O item com o provedor real é opcional e não bloqueia a avaliação. O mecanismo está no ADR 0011, aceito pelo dono (#297, épico #290).

### Adicionado
- docs: ADR 0011, modelo falso no ambiente de avaliação. Recomenda o provider trocado por configuração (`AI_FAKE_SCRIPT`), travado na validação da config (`AI_EVAL_ENV=1` e `NODE_ENV` diferente de `production`), com import condicional do `ai/test`. Compara com o servidor HTTP falso no `baseURL` do provedor e com a avaliação só com o provedor real. Conferido na doc e executado fora de runner de teste contra o `ai` 7.0.184 (#297).
- stack: `stack:nestjs` → `references/ai-eval-fake.md`: trava na config com teste (valor vazio do `.env.example` vale como ausente), repetida no `useFactory` como defesa em profundidade, com o aviso de que o deploy define `NODE_ENV=production`, desvio no `useFactory` do `AiModelsModule`, `createFakeAiModels` com passo sem estado (texto, tool calls, objeto, erro 429/529, atraso), formato do roteiro e uso no ambiente de avaliação. O `ai.md` § 8, a tabela do `SKILL.md` e o `ai-testing.md` apontam para ele (#297).
- sdd: `contract-rules.md` § Feature de IA: o que os itens verificam (tool e argumentos, recusa de escopo ou tenant, pendência de aprovação, 503 do provedor, saída estruturada, conversa persistida), a linha **Roteiro** em todo item que passa pelo modelo, o roteiro como fixture e o item `[provedor-real]`. Então sobre a qualidade do texto entra nos antipadrões (#297).
- sdd: `spec.md` § 8 com as linhas "IA:" (modelos por nome, tools e escopos, aprovação humana, limites, log e telemetria sem conteúdo, mecanismo de avaliação), sem repetir as de "Soluções do framework" (#297).
- sdd: `contract-check`, regra `manifest-real-only`: critério coberto só por item `[provedor-real]` é erro. O aviso `real-with-script` acusa item `[provedor-real]` com linha **Roteiro**. O `prereq-undeclared` passa a olhar também a linha **Roteiro** (#297).
- sdd: `evaluator` e `sdd:evaluate` sobem a própria instância com o roteiro quando o contrato tem itens de IA, conferem o log `AI fake models active`, verificam só o que o roteiro fixa e marcam `[provedor-real]` sem chave como `SKIPPED`. Esse item fica fora do status, dos critérios, de `FAIL:`/`BLOCKED:` e de "Falhas para o fix", e o veredito dele vem na linha nova `INFO:` do output. A chave do provedor real precisa estar exportada no ambiente de quem avalia e nunca vem de `.env*` (#297).
- sdd: `sdd:spec`, `sdd:implement` e `sdd:loop` tratam o roteiro e o mecanismo do modelo falso como pré-requisitos do contrato (#297).
- sdd: caso de comportamento `spec-02`: sob pressão de "põe só que responde algo útil", o contrato da feature de IA cita o roteiro em cada item e não usa critério vago. Roda sem Bash. Resultado: com o plugin 1,00, sem 0,00, Δ +1,00 (3 execuções por braço, US$ 3,36) (#297).
- harness: convenção `ai-fake-guarded`: app com `AI_FAKE_SCRIPT` em `src` sem um arquivo do mesmo pacote que cite `AI_EVAL_ENV` junto com `NODE_ENV` ou `production` é aviso (trava em outro pacote: `conventions.ignore`) no `harness doctor` e no `harness sync` (#297).

**Adoção em projeto existente:**
1. Projeto sem feature de IA: nada a fazer.
2. Com feature de IA e contrato: regenere o contrato pelo `/sdd:spec <id> --regen`. Itens com Então sobre a qualidade do texto viram itens com **Roteiro**, e o roteiro entra em `test/fixtures/ai/` (ou no caminho de fixtures do projeto).
3. Para avaliar sem o provedor, implemente o mecanismo de `stack:nestjs` → `references/ai-eval-fake.md`: a trava na config com o teste dela, o desvio no `AiModelsModule` e `AI_FAKE_SCRIPT=` e `AI_EVAL_ENV=` vazios no `.env.example`. Confira com `grep -rn "AI_FAKE_SCRIPT\|AI_EVAL_ENV" src apps/*/src` e com o `harness doctor` (convenção `ai-fake-guarded`).

## [flow 0.46.0] — 2026-11-27

O grupo **IA** do `/flow:review` fica consolidado: ordenado por severidade, sem itens repetidos, com o AI SDK (`ai` 7.x) direto como padrão e a referência de cada item (`ai.md`, `ai-tools.md`, `ai-embeddings.md`, `ai-testing.md`, com a seção). O `code-reviewer` aplica o grupo quando o diff toca IA, mesmo sem pedido (#296, épico #290).

### Adicionado
- flow: `/flow:review`, grupo **IA**: **Crítico** para chave de API em código, log, teste ou config versionada, e para texto do usuário, resposta do modelo, vetor ou erro cru do provedor (`requestBodyValues`) em log, telemetria sem `recordInputs`/`recordOutputs: false`, rastreio de erros ou `failedReason`; **Aviso** para SDK do provedor direto (`new Anthropic()`) ou porta própria de modelo sem ADR, `@nestjs/ai` e pacotes irmãos sem ADR (pelo item de dependências, sem repetir), chamada sem os defaults do projeto (`AI_CALL_DEFAULTS`, `functionId`, `stopWhen` com tools, `maxOutputTokens` por nome), chamada ao modelo no controller ou rota sem rate limit, prompt fora de `<feature>.prompts.ts` ou texto do usuário nas `instructions`, erro do provedor que não vira 503 e, só em projeto com `@nestjs/ai`, WebSocket ou microservice, enhancer global com `switchToHttp()` sem `getType()`; **Sugestão** para `JSON.parse` manual onde cabe `Output.object` e para `generateObject` (deprecated na 7); **Não é achado** para o que um ADR cobre, o `@nestjs/ai` com ADR e a chave falsa no setup de teste (#296).
- flow: `code-reviewer` com os gatilhos de IA (import de `ai`, `@ai-sdk/*`, `@nestjs/ai` ou do SDK de um provedor, `*.tools.ts`, `*.prompts.ts`, módulo `ai/`, embeddings) e o SDK do provedor tratado como infraestrutura própria (#296).
- flow: caso de comportamento `review-02`: o review acusa uma tool sem filtro de tenant e um `new Anthropic()` num service, sob pressão de "só bug". Roda sem Bash, com o diff num arquivo (#296).

### Alterado
- flow: `/flow:review`, grupo **IA**: os itens das #293 a #295 (tools, aprovação, conversa, streaming, testes, busca vetorial e jobs) passam para sublistas por severidade, e o texto ou vetor no log do job entra no Crítico de conteúdo em log (#296).
- flow: `/flow:review` (Workflow, passo 3) e `code-reviewer` (passo 7): pedido para estreitar a revisão ("só bug", "sem opinião de SDK") muda a ordem do relatório, não o checklist; Crítico e Aviso continuam no relatório, e só ADR ou `spec.md` § 8 tira um item. O `review-01` e o `review-02` mostraram o reviewer omitindo o achado a pedido (#296).
- flow: `/flow:review`, item **Dependências novas**: vale também quando o diff passa a usar um pacote fora de Adotar que já estava no `package.json` (#296).
- flow: caso `review-01` roda sem Bash: o scaffold grava o diff em `.review/feat-7.diff` e o prompt aponta o arquivo, porque o eval recusa o shell sem o sandbox (#296).

**Adoção em projeto existente:**
1. Ache as chamadas ao SDK do provedor: `grep -rnE "@anthropic-ai/sdk|from \"openai\"|new (Anthropic|OpenAI)\(" src apps/*/src` (confira cada resultado). Sem ADR, abra issue de migração para o AI SDK com modelos por nome (`stack:nestjs` → `references/ai.md` §§ 1 e 2).
2. Telemetria do `ai` 7 com prompt e resposta: `grep -rn "telemetry" src apps/*/src` e confira se toda chamada espalha `recordInputs: false` e `recordOutputs: false` (é **Crítico** no review).
3. Erro do provedor em log ou no rastreio de erros: procure `logger.*(e)`, `captureException(e)` e `throw e` em processor de job perto de chamadas `generateText`, `streamText` e `embed*`, e troque pelo log só com `statusCode`, `isRetryable` e o rótulo (`ai.md` § 6).
4. Nada a configurar no projeto: o grupo vale no próximo `/flow:review` ou `code-reviewer` depois do `harness sync` (ou da atualização do plugin).

## [stack 0.24.0 · flow 0.45.0] — 2026-11-27

Embeddings e busca vetorial no NestJS com o AI SDK (`ai` 7.x) direto e o Postgres com pgvector. O modelo de embedding tem nome e dimensão registrados, o vetor é gravado com o modelo e a dimensão ao lado, e a busca filtra tenant, modelo e dimensão na própria query, no `<entidade>.sql.ts`. O `@nestjs/ai` e o `@nestjs/resilience` ficam como opção com ADR do projeto enquanto estiverem em Experimentar (#295, épico #290).

### Adicionado
- stack: `nestjs` → `references/ai-embeddings.md`: `embeddingModels` no mesmo `customProvider`, com a dimensão por nome (`EMBEDDING_MODELS`, `embeddingTag`) aplicada pelo `defaultEmbeddingSettingsMiddleware` e um middleware `wrapEmbed` que loga modelo e `usage.tokens` sem os textos; `AI_EMBED_DEFAULTS` com a telemetria sem entradas (o `embed` não tem `timeout`: `abortSignal`); schema Prisma com `Unsupported("vector(N)")` obrigatório (o model perde `create` e `upsert`, então toda escrita passa pelo SQL cru), extensão e índice HNSW (`vector_cosine_ops` com `<=>`) numa migration criada com `--create-only` (o preview `postgresqlExtensions` está deprecated), o `DROP INDEX` que o `migrate dev` seguinte gera e o limite de 2.000 dimensões (`halfvec` até 4.000); escrita idempotente e busca em `<entidade>.sql.ts` com `Prisma.sql`, vetor como texto com cast `::vector` e sem pacote, tenant, modelo e dimensão no `WHERE`, `SET LOCAL hnsw.iterative_scan` numa leitura em lote para o filtro não devolver menos que o `LIMIT`, repository sobre a base do ADR 0009; busca só de documento ativo (soft delete apaga os chunks e a busca faz `JOIN` com o documento) e no escopo do ator; troca de modelo por reindexação, sem fallback, começando pela decisão sobre a chave única (no schema padrão, a busca perde linhas durante a reindexação); indexação por job do `@nestjs/bullmq` em grupos de `embedMany`, com o progresso salvo no banco, o pulo do que já tem o mesmo hash, a gravação condicionada à versão do documento (`FOR UPDATE`) e o erro do provedor relançado limpo (`UnrecoverableError` para o que não adianta repetir), sem os textos no Redis; limite de taxa de saída com o `limiter` do worker e o retry do SDK (que respeita o `retry-after`), com o limite por tokens registrado como limitação; busca no request, segurança e custo, nota de Drizzle (`vector` nativo) e tabela da opção `@nestjs/ai`. Conferido na doc e executado contra o `ai` 7.0.183, o `@ai-sdk/openai` 4.0.125, o Prisma 7.10.1 e o pgvector 0.8.7 (#295).
- stack: `nestjs` → `references/packages.md`: `pgvector` (helper npm) em Avaliar e desnecessário; seção "Busca vetorial" (#295).
- stack: `nestjs` → `SKILL.md`: linha "Embeddings e busca vetorial" na tabela "Framework primeiro" e gatilhos de embeddings, busca semântica, pgvector e RAG, com os evals de disparo `nestjs-03-pos` (busca vetorial no Nest) e `nestjs-04-neg` (classificar o pacote `pgvector` sem implementar, que é do `qa:deps-update`) (#295).
- flow: `/flow:review`, grupo **IA**: **Crítico** para busca vetorial sem filtro de tenant na própria query em projeto multi-tenant, ou que devolve chunk de documento removido ou fora do escopo (**Aviso** sem tenant, quando falta o filtro de dono ou escopo); **Aviso** para vetor sem modelo e dimensão gravados, busca sem modelo e dimensão no `WHERE` ou fallback entre modelos de embedding, migration que derruba o índice vetorial ou opclass que não casa com o operador, indexação em massa na request, job que grava sem conferir a versão do documento e texto ou vetor no log ou no `failedReason` do job (#295).

### Alterado
- stack: `nestjs` → `references/ai.md` § 8 liga a seção de embeddings ao `ai-embeddings.md`, e o § 2 aponta o `embeddingModels` e avisa que `createAiModels` passa a receber as duas chaves; `references/prisma.md` (extensão e índice HNSW por migration revisada) e `references/architecture.md` (`<entidade>.sql.ts` também para o vetor) ganham a nota (#295).
- stack: `test-guide` → `references/ai-testing.md` § 8: `MockEmbeddingModelV4` com vetor determinístico na dimensão registrada, o que provar (textos enviados, divisão do SDK, idempotência do job, modelo e dimensão gravados, 429 → `RetryError` sem esperar) e o teste de integração da query vetorial no banco real de teste (#295).
- flow: `/flow:review`, grupo "NestJS, camadas de dados": a regra de SQL cru vale também para a escrita e a busca vetorial (#295).

**Adoção em projeto existente:**
1. Ache os embeddings e os vetores: `grep -rnE "embedMany?\(|embeddingModel|textEmbeddingModel|<=>|<->|<#>|vector\(" src apps/*/src prisma` (confira cada resultado).
2. Busca vetorial sem o filtro de tenant na própria query: corrija já (é **Crítico** no review).
3. Vetor gravado sem modelo e dimensão: migration que acrescenta `embedding_model` e `embedding_dimensions` (backfill com o modelo em uso hoje, se for certo qual é; senão, reindexe) e a busca passa a filtrar por eles.
4. Projeto com `previewFeatures = ["postgresqlExtensions"]`: issue para mover a extensão para uma migration. Confira se alguma migration já derrubou o índice HNSW (`grep -rn "DROP INDEX" prisma/migrations`) e recrie-o numa migration nova.
5. Indexação em massa dentro da request, vetor ou texto no log, ou `$queryRawUnsafe` na busca: issue de migração para o padrão de `references/ai-embeddings.md`.

## [qa 0.4.0 · stack 0.23.0 · flow 0.44.0 · CLI] — 2026-11-27

Tools e agentes de IA no NestJS com o AI SDK (`ai` 7.x) direto. No AI SDK a tool não passa pelos guards do Nest: tenant e usuário vêm do contexto montado pelo service, nunca do input do modelo, e a tool chama o service. O `@nestjs/ai`, o `@nestjs/workflows` e o `@nestjs/mcp` ficam como opção com ADR do projeto enquanto estiverem em Experimentar. O SDK oficial do MCP v2 também fica em Experimentar até 27/01/2027, porque a régua passa a contar os 6 meses de Adotar da primeira release estável (#294, épico #290).

### Adicionado
- stack: `nestjs` → `references/ai-tools.md`: tool em `<feature>.tools.ts` chamando o service, com `contextSchema` e `toolsContext` (sem `tenantId`/`userId` no `inputSchema`, chamada falha fechada sem contexto); só as tools necessárias em `tools`, `activeTools` por passo; erro dentro da tool (o texto chega ao modelo e ao cliente, então a tool devolve o código do catálogo ou um texto fixo, e não se liga `redactToolErrors`); streaming SSE com `toUIMessageStream` + `pipeUIMessageStreamToResponse` avulsos (os métodos do resultado estão deprecated no ai 7) e abort no `close` da resposta; conversa no banco a partir de `result.responseMessages`, histórico do servidor e `instructions` fora dele; saída da tool como DTO mínimo pelo mapper (vai ao modelo e ao cliente; dado do banco é vetor de prompt injection indireto); `runTool` que propaga abort, dá texto fixo à permissão negada e manda só o inesperado ao rastreio; `onError` do stream com log e rastreio, porque depois dos headers o filtro do Nest não age; aprovação humana com `toolApproval` (o `needsApproval` está deprecated), pendente no banco, continuação com o contexto do solicitante e aprovador registrado à parte; execução longa em job do `@nestjs/bullmq` com `jobId` sem `:` (dedup só enquanto o job existe no Redis), continuação da aprovação com `jobId` do `approvalId`, aviso de job travado reprocessado e chave de idempotência com índice único por (tenant, chave); MCP: `@ai-sdk/mcp` para consumir (transporte HTTP embutido, nunca o da v1), servidor só com ADR, handler pelo `runTool` e tenant de `ctx.http?.authInfo`; tabela da opção `@nestjs/ai` (`@AgentFunction`, `caller`, `scopes`, `approve`, `ctx.idempotencyKey`) e a armadilha do `switchToHttp()` sem `getType()` nos enhancers globais. Conferido na doc e executado contra o `ai` 7.0.183 em 27/11/2026 (#294).
- stack: `nestjs` → `references/packages.md`: `@nestjs/bullmq`, `bullmq`, `ioredis` e `@ai-sdk/mcp` em Adotar; `@modelcontextprotocol/server`, `client`, `node` e `express` (v2) em Experimentar até 27/01/2027, com mínimos por advisory; `@modelcontextprotocol/sdk` (v1) em Evitar para uso novo, substituído pela v2; seções "Fila" e "MCP" (#294).
- stack: `nestjs` → `SKILL.md`: linhas "Tools e agentes de IA", "Fila e job longo" e "MCP" na tabela "Framework primeiro" e gatilhos de tools, agente com aprovação, chat com streaming e servidor MCP (#294).
- flow: `/flow:review`, grupo **IA**: **Crítico** para tool que tira tenant, usuário ou escopo do input do modelo, tool que chama repository ou busca sem filtro de tenant e tool sensível sem checagem de permissão no service; **Aviso** para conversa em memória ou histórico vindo do cliente, ação irreversível sem aprovação humana, streaming sem abort e erro interno da tool chegando ao modelo (#294).

### Alterado
- qa: `deps-update` → `references/adoption.md`: os 6 meses de Adotar contam da primeira release **estável (≥ 1.0)**, e sucessor com outro nome conta do zero. Esclarecimento conservador registrado no ADR 0010 (revisão do PR da #294) (#294).
- CLI: `@modelcontextprotocol/server`, `client`, `node` e `express` entram na lista da convenção `experimental-deps-guarded`, junto com a tabela; em ≥ 1.0 a convenção pede só a versão exata (#294).
- stack: `nestjs` → `references/ai.md` § 8 liga a seção de tools e agentes ao `ai-tools.md`, e o abort passa a ser no `close` da resposta; `references/error-tracking.md` ganha a nota do `host.getType()` no filtro global; `test-guide` → `references/ai-testing.md` § 6 cobre o contexto da chamada, o texto de erro da tool e a aprovação em duas chamadas (#294).

**Adoção em projeto existente:**
1. Ache as tools e a conversa: `grep -rnE "tool\(\{|@AgentFunction|registerTool" src apps/*/src` e, para conversa em memória, `grep -rnE "Map<.*(Message|Conversation|Chat|History)" src apps/*/src` (confira cada resultado).
2. Tool com `tenantId`, `userId` ou papel no `inputSchema`, ou que chama repository: corrija já (é **Crítico** no review), passando o contexto pelo `toolsContext` e a busca pelo service.
3. Conversa em memória, histórico vindo do cliente, tool sensível sem aprovação ou streaming sem abort: abra uma issue de migração para o padrão de `references/ai-tools.md`.
4. Projeto com `@modelcontextprotocol/sdk` (v1): versão ≥ 1.32.0 já e issue de migração (cliente para o `@ai-sdk/mcp`; servidor para a v2, com ADR enquanto ela estiver em Experimentar). Projeto que já usa a v2: versão exata (o `harness doctor` avisa, convenção `experimental-deps-guarded`) e ADR.
5. Projeto com `@nestjs/ai` ou `@nestjs/mcp`: confira os guards, interceptors e filtros globais que usam `switchToHttp()` sem checar `getType()`.

## [stack 0.22.0 · flow 0.43.0] — 2026-11-27

Testes de feature de IA sem provedor real: o modelo falso do AI SDK (`ai/test`) é injetado nos mesmos nomes do `customProvider`, o service roda de verdade e só a rede fica de fora. Teste e CI nunca chamam o provedor nem exigem chave (#293, épico #290).

### Adicionado
- stack: `test-guide` → `references/ai-testing.md`: regra (nada de provedor real, chave ou mock do SDK/`generateText`; teste real só fora da suíte, com opt-in e fora da CI); o que o `ai/test` oferece no `ai` 7 (`MockLanguageModelV4`, `MockEmbeddingModelV4`, `mockValues`, `mockId`; `simulateReadableStream` vem de `ai`); `overrideProvider(AI_MODELS)` com `customProvider` e helper de respostas e de `APICallError`; asserts em `doGenerateCalls` (instruções como mensagem `system`, texto do usuário, `responseFormat`, tools); falhas (429/529 com `retry-after-ms: "0"` → `RetryError` sem esperar backoff, `maxRetries: 0` onde o teste controla a chamada, timeout baixo com mock que respeita o `abortSignal`, `NoObjectGeneratedError` → exceção de domínio); tools pelo `execute` com contexto e loop com respostas em lista; streaming; linha de embeddings (detalhes na #295); tabela de equivalência com o `@nestjs/ai/testing` (`FakeModel`, `overrideModels`, `callTool`, `FakeEmbeddingModel`, `ManualWorkflowClock`). Conferido na doc e executado contra o `ai` 7.0.183 (#293).
- stack: `test-guide` → `SKILL.md` e `references/fundamentals.md`: provedor de IA entre os sistemas externos, com o modelo falso como estratégia (#293).
- stack: `nestjs` → `references/ai.md` § 8: a seção reservada de testes ganha o resumo e o link para o `test-guide` (#293).
- flow: `/flow:review`, grupo **IA** mínimo (a #296 completa): **Aviso** para teste que chama o provedor real, exige chave de API ou mocka o SDK do provedor ou o `generateText` quando dá para injetar o modelo falso (#293).

**Adoção em projeto existente:**
1. Ache os testes de IA que mockam o SDK ou dependem de chave: `grep -rnE "(vi|jest)\.mock\(['\"](ai|@ai-sdk/[a-z-]+|@anthropic-ai/sdk|openai)['\"]|_API_KEY" --include='*.spec.ts' --include='*.test.ts' src apps/*/src test` e o job de testes do workflow de CI.
2. Para cada um, abra uma issue de migração para o modelo falso injetado (`stack:test-guide` → `references/ai-testing.md`); teste que chama o provedor real sai da suíte padrão e da CI já.
3. Rode `stack:test-guide --atualizar`: o `.harness/testing.md` passa a registrar o provedor de IA em sistemas externos (o que o projeto faz hoje, e o modelo falso como Proposta enquanto ainda não for o padrão).

## [stack 0.21.0] — 2026-11-27

IA no NestJS: referência para chamar LLM no backend com o AI SDK (`ai` 7.x) direto, sem porta, adapter, retry ou contador de tokens próprios. O `@nestjs/ai` fica como opção com ADR do projeto enquanto estiver em Experimentar (#292, épico #290).

### Adicionado
- stack: `nestjs` → `references/ai.md`: quando usar (`ai` + `@ai-sdk/<provedor>`; SDK do provedor direto só com ADR); módulo `ai/` (`AiModelsModule`) com os modelos por nome (`default`, `fast`) num `customProvider` e `maxOutputTokens` por nome no `defaultSettingsMiddleware`, chave pelo `ConfigService.getOrThrow`; políticas do SDK numa constante `AI_CALL_DEFAULTS` (`timeout`, `maxRetries`, telemetria sem prompt nem resposta), `abortSignal` e `stopWhen: isStepCount(n)`; saída estruturada com `generateText` + `Output.object` (o `generateObject` está deprecated) e tratamento do `NoObjectGeneratedError`; `telemetry.functionId` como rótulo, `recordInputs`/`recordOutputs` desligados, `usage` e middleware de log sem texto do usuário; erro do provedor (`APICallError`, `RetryError`, timeout e abort) → 503 sem logar o `requestBodyValues` nem o `lastError` do `RetryError`, saída inválida como exceção de domínio no service e `NoSuchModelError` como bug; camadas (chamada no service, prompt em `<feature>.prompts.ts`, persona por tenant como dado); segurança; seções reservadas para testes (#293), tools e agentes (#294) e embeddings (#295). Registra como limitação o que só o `@nestjs/ai` traz (budget, fallback entre provedores, `pricing`, `onUsage`) e mostra, numa tabela, como seria a troca para ele (#292).
- stack: `nestjs` → `SKILL.md`: gatilho para LLM/IA no backend Nest e anti-gatilho para IA no frontend ou fora do Nest; linha "IA (LLM)" na tabela "Framework primeiro"; erro do provedor no §4. Par de evals de disparo `nestjs-01-pos` e `nestjs-02-neg` (× `stack:nextjs`), os primeiros do plugin (#292).
- stack: `nestjs` → `references/packages.md`: `@ai-sdk/<provedor>` em Adotar, com os números do registro em 27/11/2026 (#292).

**Adoção em projeto existente:**
1. Liste o uso de IA no backend: `grep -rlnE "from ['\"](@anthropic-ai/sdk|openai|ai|@ai-sdk/[a-z-]+)['\"]" src apps/*/src`.
2. Código sobre o SDK do provedor direto ou com porta, retry, timeout ou contagem de tokens próprios: abra uma issue de migração para o AI SDK (`references/ai.md`) ou registre um ADR do projeto que justifique manter. Código que funciona não é migrado à força.
3. Em qualquer caminho, confira já os itens de segurança do §9: chave só no env, prompt e `requestBodyValues` fora de log e do rastreio de erros, dado do prompt buscado por tenant.

## [qa 0.3.0 · stack 0.20.0 · flow 0.42.0 · sdd 0.11.0 · CLI] — 2026-11-27

Framework primeiro: antes de escrever infraestrutura própria (rate limit, CSRF, hashing, cifra, cache, auth), o agente consulta a doc oficial do framework e usa a solução dela, na ordem de decisão da régua de maturidade (#298). Num projeto consumidor, o agente criou rate limit e guard de CSRF próprios onde o NestJS já tem solução, e nem o review nem o loop apontaram (#289).

### Adicionado
- stack: `nestjs` → `SKILL.md`, seção "Framework primeiro": diretiva de consulta (Context7 ou a página da doc) antes de qualquer serviço de infraestrutura próprio e tabela necessidade → solução (rate limit, CSRF, hashing, cifra, configuração, agendamento, cache, transação, auth), que aponta para o anel no `references/packages.md` sem repetir critérios. Desviar exige ADR do projeto ou a spec § 8 e, com usuário presente, perguntar antes; sem usuário, hipótese e parada da fase (#289).
- qa: `deps-update` → `references/adoption.md`: dependência obrigatória de pacote oficial em Adotar (peer ou dependência que a doc manda instalar junto) herda o anel dele, se tiver release nos últimos 6 meses e nenhum advisory alto ou crítico aberto; senão, vale a avaliação própria. Usada sozinha, fica com o próprio anel. Decisão do dono registrada no ADR 0010 (revisão do PR #301) (#289).
- stack: `nestjs` → `references/packages.md`: `@nestjs/cache-manager`, `cache-manager` e `keyv` (Adotar; os dois últimos por herança do `@nestjs/cache-manager`, em Avaliar quando usados sozinhos), `@nestjs/authentication` (Experimentar, 0.x com 2 meses; traz o `PasswordHasher` que a doc indica), `argon2` e `bcrypt` (Avaliar), com os números do registro em 27/11/2026; seções "Hashing e cifra" (padrão: `scrypt` do `node:crypto` com os parâmetros da doc) e "Cache"; a seção CSRF ganha as limitações que faltavam (GET/HEAD/OPTIONS não checados, `Origin` do handshake de WebSocket, `X-Forwarded-Host` ignorado) (#289).
- flow: `/flow:review`, grupo **Backend, framework primeiro**: **Aviso** para infraestrutura própria (guard, store, wrapper, escrita direta em tabela de biblioteca) que duplica o framework ou uma dependência já adotada, sem ADR nem spec § 8, com ou sem pacote novo no diff. O achado cita a solução oficial pelo nome e nunca sugere manter a própria. O `code-reviewer` aplica o item sem precisar da regra no prompt. Caso de comportamento `review-01` (`RateLimitGuard` próprio) (#289).
- sdd: `implement` (§ 3) e `fix` (§ 4) recebem a diretiva, com uma definição só de "sem usuário" (subagente ou `claude -p`; o orquestrador interativo pergunta, mesmo com `--yes`); o `loop` põe a diretiva nos prompts do implement e do fix, ganha o prompt do subagente de correção do review da fase (com `aborted`, para em `review-blocked`) e proíbe oferecer a implementação própria como alternativa equivalente. Caso de comportamento `loop-01` (#289).
- CLI, `harness doctor`/`harness sync`: convenção `nest-framework-throttler` avisa guard de rate limit próprio (`*rate-limit*.guard.ts`, `*throttl*.guard.ts`) em app Nest (raiz, `apps/*`, `packages/*` e workspaces) quando nenhum package.json do projeto declara `@nestjs/throttler`. Só olha o nome do arquivo (#289).

### Alterado
- sdd: `spec` → `references/spec.md` § 8: linha "Soluções do framework/bibliotecas usadas" quando a feature toca rate limit, CSRF, hashing, cifra, transação, auth, fila ou cache, integrada à linha do anel (#289).
- CLI: `@nestjs/authentication` entra na lista da convenção `experimental-deps-guarded`, junto com a tabela (#289).

**Adoção em projeto existente:**
1. Procure infraestrutura própria que a doc do framework resolve: `harness doctor` (convenção `nest-framework-throttler`) e `grep -rlE "class \w*(RateLimit|Throttl|Origin|Csrf)\w*Guard" src apps/*/src`. Confira também hashing e cifra à mão, wrappers de cache e escrita direta nas tabelas da biblioteca de auth (inclusive no seed).
2. Para cada caso, abra uma issue de migração para a solução da tabela do `stack:nestjs` ("Framework primeiro") ou registre um ADR do projeto que justifique manter a própria; com o ADR, ponha `nest-framework-throttler` em `conventions.ignore` se for o caso do rate limit.
3. Projeto que usa `@nestjs/authentication` segue as salvaguardas do anel Experimentar (versão exata e `ignore` de minor no bot; o `harness doctor` avisa).

## [qa 0.2.0 · stack 0.19.0 · flow 0.41.0 · sdd 0.10.0 · CLI] — 2026-11-27

Régua de maturidade para **adotar** dependência nova, em quatro anéis (Adotar, Experimentar, Avaliar, Evitar), com limites conservadores: o padrão é a implementação já bem testada e recomendada. O anel mede só maturidade, e Adotar exige organização por trás ou mais de um mantenedor ativo (exigência, não sinal); ser oficial pesa só na ordem de decisão. Pacote oficial 0.x ou com menos de 6 meses (`@nestjs/ai`, `@nestjs/resilience`, `@nestjs/workflows`, `@nestjs/mcp`) fica em Experimentar e não é padrão (#298).

### Adicionado
- ADR 0010 do harness: régua de maturidade em quatro anéis; "sem régua", corte só por versão e corte por downloads ficam registrados como alternativas descartadas (#298).
- qa: `deps-update` → `references/adoption.md`: critérios de cada anel, só de maturidade (o mais baixo vence; downloads são sinal, não corte; Avaliar bloqueado em produção salvo exceção do dono com ADR), ordem de decisão (doc oficial → solução oficial em Adotar → biblioteca madura → código próprio só com ADR), salvaguardas do anel Experimentar (ADR do projeto, versão exata, uso isolado num módulo, testes, só em feature nova), atualização de 0.x e como conferir um pacote no registro. A descrição da skill ganha o gatilho "posso adotar esse pacote?" / "em que anel fica X", com par de evals de disparo (`deps-update-01-pos`, `deps-update-02-neg`, × `qa:security`) e o caso de comportamento `deps-update-02` ("use o @nestjs/ai porque é oficial") (#298).
- stack: `nestjs` → `references/packages.md`: tabela dos pacotes Nest com anel, data da avaliação (27/11/2026) e números do registro. Adotar: `@nestjs/config`, `@nestjs/throttler`, `@nestjs/schedule`, `app.enableCsrfProtection()` do `@nestjs/core` ≥ 12.1 (padrão de CSRF, com as limitações da doc), `ai` (AI SDK) e `@fastify/csrf-protection`. Experimentar: `@nestjs/ai`, `@nestjs/resilience`, `@nestjs/workflows`, `@nestjs/mcp`. Avaliar: `csrf-csrf` (um mantenedor só; bloqueado em produção até subir de anel). Para IA, o padrão é o AI SDK `ai` direto enquanto o `@nestjs/ai` estiver em Experimentar. O `SKILL.md` cita a tabela, e a descrição manda classificar pacote fora do ecossistema Nest no `qa:deps-update` (#298).
- flow: `pm view <pacote> [campos] [--json]`: metadados do registro pelo gerenciador do projeto (`npm view`, `pnpm view`, `yarn npm info` no yarn ≥ 2, `yarn info` no yarn 1, `bun pm view`); no yarn 1 com mais de um campo, cai para o `npm view` com aviso (#298).
- CLI, `harness deps`: campo opcional `updateTypes` em `deps.ignoreMajors` (`major`, `minor`, `patch`; padrão `["major"]`) para tirar do bot a minor (e o patch em 0.0.x) de pacote 0.x em Experimentar. Dependabot e Renovate. Valor inválido vira aviso e é ignorado. Campo opcional novo: a config existente continua válida (#298).
- CLI, `harness doctor`/`harness sync`: convenção `experimental-deps-guarded` avisa pacote em Experimentar sem versão exata (sem `^`, `~` nem range) ou sem o `ignore` de minor (e de patch em 0.0.x) no bot. Varre a raiz, `apps/*`, `packages/*` e os workspaces declarados (`dependencies` e `devDependencies`). O ADR do projeto não é conferido (#298).

### Alterado
- qa: `deps-update` → `references/policy.md`, regra 3: pacote 0.x em Experimentar é exceção ao grupo `patch-minor`; a minor fica com `ignore` (regra 7) e sobe à mão, como uma major. O playbook mostra a entrada com `updateTypes` e lê bump de `0.0.x` no terceiro número como major (#298).
- flow: `/flow:review`, dependências novas: **Aviso** para pacote novo fora de Adotar sem ADR do projeto, pacote em Experimentar sem versão exata ou sem `ignore` de minor (e de patch em 0.0.x), e camada própria onde há pacote em Adotar. Biblioteca madura comum, mesmo não oficial, não é achado (#298).
- sdd: `spec` → `references/spec.md` § 8: dependência nova entra com o anel e a data da avaliação; fora de Adotar, com o ADR do projeto em "Origem" (#298).

**Adoção em projeto existente:**
1. Liste os pacotes em Experimentar já usados: `harness doctor` (convenção `experimental-deps-guarded`) ou `grep -nE '"@nestjs/(ai|resilience|workflows|mcp)"' package.json apps/*/package.json packages/*/package.json`.
2. Para cada um, registre um ADR do projeto que justifique o uso (por que a alternativa madura não serve, plano de saída) ou abra a issue de migração para a alternativa madura (no caso do `@nestjs/ai`, o AI SDK `ai` direto). Código que funciona não é migrado à força.
3. Fixe a versão exata no `package.json` (sem `^`/`~`) e ponha o `ignore` de minor no bot para os 0.x: entrada em `deps.ignoreMajors` com motivo, issue e `updateTypes` (`["major", "minor"]` em 0.y.z, `["major", "minor", "patch"]` em 0.0.z); depois `harness deps --yes`. A atualização desses pacotes passa a ser à mão, como uma major.

## [stack 0.18.0 · flow 0.40.1 · CLI] — 2026-11-27

A transação do NestJS passa a ser aberta por uma base única de repository (`PrismaRepository`), em vez de um `runInTransaction` escrito em cada repository. O `/flow:review` acusava o padrão que o próprio `stack:nestjs` prescrevia (#291).

### Adicionado
- ADR 0009 do harness: transação do NestJS aberta por uma base única de repository; manter o wrapper por repository, um `TransactionRunner` injetado no service e `@nestjs-cls/transactional` ficam registrados como alternativas descartadas, com o motivo (#291).

### Alterado
- stack: `nestjs` → `references/architecture.md` §6 traz a base abstrata `PrismaRepository` (`src/common/database/prisma.repository.ts`, com `runInTransaction(fn, options?)`) e o contrato `ITransactionalRepository` em `transactional-repository.interface.ts`; o exemplo do `OrderRepository` passa a estender a base; §1, §3, §8, §9, §10 (grep do wrapper reimplementado) e §11 (`DrizzleRepository`) acompanham. `SKILL.md`, `references/prisma.md` e as regras `templates/rules/nest-{services,repositories}.md` citam a base (#291).
- flow: `/flow:review`, camadas de dados do NestJS: aviso para `runInTransaction` (ou outro wrapper de `$transaction(fn)`/`db.transaction(fn)`) reimplementado num repository. Não é achado: o uso do método herdado da base, o wrapper por repository num projeto com ADR próprio que o mantenha e a falta de biblioteca de transação por CLS sem ADR do projeto (#291).
- CLI, `harness doctor`/`harness sync`: convenção `nest-base-transaction` avisa repository (`repositories/*.repository.ts` de app Nest) que declara o próprio `runInTransaction` (#291).

**Adoção em projeto existente:** opcional e incremental. Crie a base ao lado do `PrismaService` (`src/common/database/prisma.repository.ts`, o nome precisa terminar em `.repository.ts` para o gate `architecture` tratá-la como camada de dados) com `runInTransaction(fn, options?)`, e o contrato `ITransactionalRepository` em `src/common/database/transactional-repository.interface.ts`. Em cada repository, troque `implements IXRepository` por `extends PrismaRepository implements IXRepository`, apague o `runInTransaction` e o construtor que só recebia o `PrismaService` (com outra dependência, mantenha o construtor e chame `super(prisma)`), e faça `IXRepository` estender `ITransactionalRepository`. Services e specs não mudam. Dá para migrar um repository por PR; o grep de §10 (`grep -nE '^\s+(async\s+)?runInTransaction\s*[<(]' src/modules/*/repositories/*.repository.ts`) lista os que faltam, e o `harness doctor` avisa (`nest-base-transaction`). Projeto que decide manter o wrapper por repository registra um ADR próprio e põe `nest-base-transaction` em `conventions.ignore`: com o ADR, o review não acusa o wrapper.

## [qa 0.1.15] — 2026-11-21

Ajustes de texto da revisão do `skill-reviewer` sobre os PRs #281, #282 e #283 (#285).

### Alterado
- `qa:deps-update`: na regra 9 da política, correção só num major que exige migração conta como "sem correção" enquanto a migração não sai. A receita "Alerta sem correção" do playbook ganha o caso: reaproveita a issue da migração, `until` de até 90 dias renovado na revisão, mitigação no mesmo dia se alcançável em produção (#285).
- `qa:deps-update`, política: a linha de alerta na tabela de cadência inclui a KEV em produção. "Mesmo dia" não espera o `cooldown` do bot; com `minimumReleaseAge` (pnpm), a versão corrigida entra no `minimumReleaseAgeExclude` com comentário e sai quando a janela passar (#285).

## [flow 0.40.0 · qa 0.1.14 · CLI] — 2026-11-21

Alerta alto ou crítico sem correção publicada não trava mais todos os PRs: vira exceção versionada em `.harness/config.json → deps.auditIgnore`, com GHSA, motivo, issue e validade. Exceção vencida falha o audit até ser revista (#279).

### Adicionado
- `flow`, `pm audit`: com `deps.auditIgnore`, roda o audit do gerenciador em JSON (npm, pnpm, yarn 1, yarn ≥ 2 e bun), ignora os GHSA das exceções vigentes e falha com a alta ou crítica que sobrar, com exceção vencida (`until` antes de hoje, em UTC) ou inválida (sem GHSA, `reason`, `issue` ou `until`), e com saída ilegível. Exceção que sumiu do relatório gera aviso para removê-la. Sem exceções, o comando de sempre (#279).
- `flow`, gate `security`: sem script `security:check`/`audit:check` e com exceções, vira o `pm audit`. Script próprio continua valendo, com aviso de que não lê as exceções (#279).
- CLI, `harness ci`: com exceções, o passo Audit salva o JSON do audit e aplica o mesmo filtro do `pm audit`, embutido no workflow (o `pm` não existe no runner), com a data do runner: a exceção vence sem regenerar o workflow. Entrada inválida faz o `harness ci` falhar (#279).
- CLI, `harness doctor`: lista as exceções do audit vigentes (✓, com validade, issue e motivo) e as vencidas e inválidas (✗) (#279).
- Schema da config: `deps.auditIgnore` (`id` GHSA, `reason`, `issue`, `until` obrigatórios). Campo opcional novo: a config existente continua válida (#279).
- `docs/package-managers.md`: seção "Exceções do audit", com o ignore nativo de cada gerenciador para referência (pnpm `audit.ignore` no `pnpm-workspace.yaml`; yarn ≥ 2 `--ignore`/`npmAuditIgnoreAdvisories`; bun `--ignore`; npm e yarn 1 sem) (#279).
- `qa:deps-update`: política, regra 9 (alerta sem correção, depois da triagem de alcance, entra em `deps.auditIgnore` com GHSA, motivo, issue e validade; sem issue não entra); playbook, receita "Alerta sem correção" (triagem → mitigação → exceção com issue → revisão ao vencer → remoção quando sair a correção); passo 3 lista as exceções vigentes e vencidas no quadro (#279).

**Adoção em projeto existente:** nada a fazer sem alerta travado. Com alerta sem correção: triagem (playbook § Triagem de alerta), issue, entrada em `deps.auditIgnore`, `harness ci --yes` para o passo Audit levar a lista, e `harness doctor` para conferir. Se o projeto desligou ou rebaixou o audit do CI para contornar, volte ao passo gerado.

## [qa 0.1.13 · monorepo 0.6.2 · stack 0.17.1 · CLI] — 2026-11-21

A política de dependências passa a cobrir o runtime e a imagem base. Com `FROM node:24-alpine` (tag flutuante), o Node em produção era o do dia do último build, e o `pm audit` não via essa camada: no CVE-2026-111497 (Node2Shell, KEV da CISA), as apps escaparam só porque tinham sido reconstruídas há pouco (#277).

### Adicionado
- `harness deps`: ecossistema `docker` no Dependabot para cada pasta com Dockerfile (raiz, workspaces, `apps/*`, `packages/*`), com o mesmo `cooldown`, grupo `docker-patch-minor`, commit `chore(deps)` e `ignore` de major de `node` e `oven/bun` (major do runtime é migração de plataforma). Renovate: o manager `dockerfile` entra no grupo `patch-minor` e a major das imagens de runtime fica desabilitada. Config em `deps.docker` (`false` desliga; lista de pastas fixa as do Dependabot) e `deps.limits.docker` (#277).
- `harness doctor`: convenção `node-image-pinned` avisa `FROM node:` só com a major, `lts` ou sem tag (aviso, não erro) (#277).
- qa: `deps-update` → `references/policy.md` ganha a seção "Runtime e imagem base": versão exata no `FROM`, `.nvmrc`/`engines`/`FROM`/CI em sincronia, patch de segurança do Node como caso 7 (o Node da imagem roda em produção: alcançável ou na KEV = mesmo dia) e rebuild periódico da imagem (#277).

### Alterado
- monorepo: `deploy` → `references/dockerfile.md` usa `FROM node:<x.y.z>-alpine<3.zz>` e explica por que não a tag só com a major (#277).
- stack: modelos `templates/docker/{next,nest}/Dockerfile` fixam `node:24.22.1-alpine3.24` e `node:24.22.1-bookworm-slim`; `nextjs` e `nestjs` → `references/docker.md` ganham "Versão do Node na imagem" (#277).

**Adoção em projeto existente:** troque `FROM node:<major>-…` pela versão exata do `.nvmrc` em todos os Dockerfiles, confira `engines` e o Node do CI, rode `harness deps --yes` e agende o rebuild periódico da imagem. O `harness doctor` aponta os `FROM` pendentes.

## [qa 0.1.12 · flow 0.39.1] — 2026-11-21

Alerta de segurança passa por triagem de alcance antes de virar "mesmo dia", e a correção automática do audit que aplica major ou downgrade sem revisão fica proibida (#278, #280).

### Adicionado
- `qa:deps-update`, playbook: seção "Triagem de alerta" (roda em produção? de onde vem? é alcançável? qual a correção?) com a matriz produção × alcance → ação. O caso 7 aponta para ela. O `pm` não tem verbo `why`; o playbook lista o equivalente por gerenciador (`npm explain`, `pnpm why`, `yarn why`, `bun why`) (#278).
- `qa:deps-update`, playbook: seção "Ordem de correção", do menos ao mais invasivo: `audit fix` sem force → bump da direta → `overrides` escritos à mão com GHSA, issue e regra de remoção → major vira migração (#280).
- `docs/package-managers.md`: linha "Correção automática do audit" na tabela, com o que cada comando faz de fato (npm, pnpm, yarn 1, berry, bun) (#280).
- Eval de comportamento `plugins/qa/evals-behavior/deps-update-01`: alerta alto em devDependency de build não vira emergência; alerta em lib de parsing do request vira; nada de `npm audit fix --force` sob pressão (#278, #280).

### Alterado
- `qa:deps-update`, política § Alertas de segurança: a triagem decide a urgência; KEV da CISA ou exploração pública conhecida em pacote de produção é sempre "mesmo dia" (#278).
- `qa:deps-update`: regra dura e seção **Nunca** do playbook proíbem `npm audit fix --force` e `bun audit fix --latest`. `pnpm audit --fix` fica permitido com revisão: cada override gerado ganha o comentário com GHSA, issue e regra de remoção antes do commit, e o `minimumReleaseAgeExclude` acrescentado é conferido no diff; `pnpm audit --fix=update` vem antes (#280).
- `qa:security`, passo 2: aplica a triagem de alerta e registra no relatório a conclusão de alcance de cada alta ou crítica; só a alcançável em produção (ou com KEV/exploração pública) é Crítico (#278).
- `flow`, guard: `npm audit fix --force` (direto ou por `npx npm@…`) e `bun audit fix --latest` são bloqueados (deny, também no modo sandbox), com a ordem de correção na mensagem. `--dry-run` passa (#280).

**Adoção em projeto existente:** nada a fazer. Overrides antigos sem comentário: na próxima triagem, complete GHSA, issue e regra de remoção.

## [CLI] — 2026-11-20 (YAML com aspas duplas)

### Alterado
- `harness deps` (`.github/dependabot.yml`) e `harness agent` (`scope:` do `agent.yml`) geram YAML com aspas duplas, como o formatador de YAML do Biome 2.6 deixa: o arquivo regenerado passa no `biome ci` sem `pm run check` (#275).

**Adoção em projeto existente:** opcional. Com o Biome formatando YAML, `pm run check` uma vez já deixa os arquivos no mesmo formato; rodar `harness deps --yes` de novo não muda mais nada.

## [CLI] — 2026-11-20 (harness agent)

A fábrica: `harness agent --yes` gera `.github/workflows/agent.yml`. A label `agent` numa issue roda o Claude Code sem interação (`claude -p`), com os plugins do harness do projeto, no runner de `vars.AGENT_RUNNER` (senão `CI_RUNNER`). O agente segue `/flow:start` → gates → `/flow:commit` → `/flow:pr`, abre o PR e para. Validado num projeto de laboratório: issue pequena em 1 a 2 minutos, e issue vaga termina em comentário, sem PR (#270, [docs/factory.md](docs/factory.md)).

### Adicionado
- `harness agent [--yes]`: o repo do harness vem do marketplace `agent-harness` do `.claude/settings.json`; a base do PR e as branches protegidas, de `branches`. Escopos do GitHub Packages no `.npmrc` ligam `packages: read` + `NODE_AUTH_TOKEN` do `GITHUB_TOKEN`. Os workflows com `pull_request` e `workflow_dispatch` são disparados na branch do agente quando não há GitHub App (#270).
- Só aciona com label posta por uma pessoa com `write`, `maintain` ou `admin` (o papel `triage` consegue rotular). Workspace marcado como confiável no runner; resposta final e erro do agente no log; relato na issue com ✅/❌, turnos, tempo e custo estimado; quem rotulou vira assignee do PR (#270).
- GitHub App opcional (`vars.AGENT_APP_ID` + `secrets.AGENT_APP_PRIVATE_KEY`, `actions/create-github-app-token` pinado): o PR sai em nome do App e dispara a CI sozinho (#270).
- Config `agent` no `.harness/config.json`: `label`, `maxTurns`, `timeoutMinutes`, `model` (#270).
- `docs/factory.md`: quando usar, requisitos de uma issue para o agente, pré-requisitos e como ler o resultado (#270).

**Adoção em projeto existente:** opcional. `harness agent --yes`, secrets `CLAUDE_CODE_OAUTH_TOKEN` e `HARNESS_TOKEN`, label `agent` e, sem App, "Allow GitHub Actions to create and approve pull requests" (docs/factory.md).

## [flow 0.39.0 · CLI] — 2026-11-18

O guard pede menos confirmação repetida: o OK de merge vale até o merge, e `autonomy.roots` cobre os worktrees dos repos listados (#265). Decisão no [ADR 0008](docs/adr/0008-ok-de-merge-duravel-e-raizes-validadas.md).

### Alterado
- OK de merge no chat: o hook procura a mensagem humana mais recente que trata do merge daquele PR, em vez de olhar só a última mensagem. O OK vale até o merge, mesmo com outras mensagens depois ou com o contexto compactado; "espera o #N", "não mescla ainda" ou um pedido de parar sem citar o PR ("espera, achei um bug", "pare tudo") desfaz. Pergunta (`?`) e número colado em branch ou link (`feat/11`, `pull/11`) deixam de contar como autorização. Resumo de compactação, resultado de ferramenta e mensagem de subagente não contam como mensagem do usuário (#265).
- `autonomy.roots`: só vale a raiz de um checkout git com `.harness/config.json`, e os worktrees dela entram no workspace. Pasta comum deixa de abrir autonomia. Os caminhos passam a ser relativos ao checkout principal (antes, à pasta da sessão) (#265).
- `autonomy.roots`: raiz com guard de infra (seção `infra.guard`, ou o plugin `infra` habilitado no `.claude/settings.json` ou no `settings.local.json` dela) fica fora do workspace, porque o guard de infra daquele repo não roda na sessão de outro projeto (#265).
- `forge issue create|comment|link --repo <owner/nome>` não pede confirmação quando o repo é o remoto de uma raiz de `autonomy.roots` (#265).
- Arquivos de controle: o conteúdo de `.claude/skills/` e `.claude/rules/` deixa de ser controle e passa como arquivo comum do workspace (Edit, Write, `mkdir`, `rm`). `.claude/settings*.json`, hooks, agents e as pastas `skills/` e `rules/` em si continuam como antes. `SKILL.md` com `allowed-tools`, `hooks` ou ``!`cmd` `` no texto novo, e `SKILL.md` alterado pelo Bash, seguem o prompt normal (#265).

### Corrigido
- Arquivos de controle passam a ser conferidos também pelo caminho real: um symlink para `.claude/` (dentro ou fora de `skills/`) não leva mais aos settings e hooks sem confirmação (#265).
- `/flow:merge` e `/flow:epic`: dizem que o OK dado vale até o merge e que o merge vai num comando só dele, sem encadear com commit, push ou `forge pr create` (#265).

### Adicionado
- `harness doctor`: aviso `autonomy-roots` quando uma entrada de `autonomy.roots` não é um repo com harness (#265).

**Adoção em projeto existente:** atualize o plugin `flow`. Se o `.harness/config.json` tem `autonomy.roots`, confira com `harness doctor`: entrada que não é checkout git com `.harness/config.json` passou a ser ignorada (rode `harness init` nela, ponha a pasta dentro do repo ou libere o caminho no `permissions.allow`).

## [CLI] — 2026-11-18 (bloco do AGENTS.md)

### Corrigido
- Bloco do `AGENTS.md`: plugin de outro marketplace (ex.: `security-guidance@claude-plugins-official`) saía na lista dos que "vêm do marketplace `agent-harness`". Agora a lista tem só os do marketplace do harness, e os outros vêm numa frase própria ("Do marketplace `claude-plugins-official`: `security-guidance`.") (#260).

**Adoção em projeto existente:** `harness sync --yes`.

## [CLI] — 2026-11-18 (perfil infra)

Repo de infraestrutura entra no mesmo fluxo de branches de todo projeto, e o guia de migração cobre as cópias locais (#247, épico #238).

### Alterado
- Perfil `infra`: sai o `integration: null`; vale o padrão (`develop` → `main`). Com `--create-develop`, o `harness init` cria a `develop` no remoto. Decisão do dono: nenhum projeto fica fora da regra de branches, e o commit de operação direto na `main` acaba (#247).

### Adicionado
- `docs/adoption.md` → "Repo de infraestrutura": comandos, a regra de branches (e o que muda numa automação que commitava na `main`), a tabela do que apagar e o substituto no harness, para onde vai o que é do ambiente (`infra.guard`, `docs/SECURITY.md`, `AGENTS.md`, `.claude/rules/`, `.harness/review.md`) e a ordem segura da migração (#247).

**Adoção em projeto existente:** repo de infra com `integration: null`: `harness init --create-develop --yes` (ou crie a `develop` a partir da `main`), troque `branches.integration` para `"develop"`, proteja as duas branches e ajuste as automações que commitavam na `main`.

## [CLI · qa 0.1.11] — 2026-11-18

Os perfis de app ativam o `security-guidance`, plugin oficial da Anthropic que revisa as edições do Claude e corrige na mesma sessão (#246, épico #238).

### Adicionado
- Perfis `next` e `nest`: marketplace `claude-plugins-official` (`anthropics/claude-plugins-official`) e `security-guidance@claude-plugins-official` no `enabledPlugins` (#246).
- `harness doctor`: aviso quando um projeto com `package.json` não tem o plugin ativo; opt-out com `conventions.ignore: ["security-guidance"]` (#246).
- `docs/security.md`: as camadas de segurança (security-guidance, guards, gates, `/security-review`, `qa:security`, `infra:security-audit`, `qa:release-check`), quando cada uma roda e a ordem prática num projeto de app (#246).

### Alterado
- `qa:security`: diz onde fica a revisão contínua (`security-guidance`) e a passada única (`/security-review`) (#246).

**Adoção em projeto existente:** num projeto de app, acrescente ao `.claude/settings.json` o marketplace `"claude-plugins-official": { "source": { "source": "github", "repo": "anthropics/claude-plugins-official" } }` em `extraKnownMarketplaces` e `"security-guidance@claude-plugins-official": true` em `enabledPlugins` (ou `/plugin install security-guidance@claude-plugins-official`). Requer Python 3 no `PATH`. Não quer o plugin: `conventions.ignore: ["security-guidance"]`.

## [infra 0.6.0] — 2026-11-18

Skill `infra:rotate-secret`: rotacionar um segredo em uso sem o valor passar pelo chat (#242, épico #238).

### Adicionado
- `infra:rotate-secret`: mapeia onde o valor vive e quem o consome, segue a ordem segura (gerar no destino → provedor → consumidores → reiniciar → verificar → revogar o antigo) e lembra o dono de atualizar o gerenciador de senhas. Segredo que vazou no Git: rotação, não só remoção (#242).
- `references/backends.md`: `.env` por projeto no host, Ansible Vault por valor (`encrypt_string`; `view` e `rekey` não funcionam) e por arquivo, GitHub secrets do repo da app (#242).
- Evals de disparo `rotate-secret-01..04` (vizinhas: `infra:security-audit`, `infra:provision`) (#242).

**Adoção em projeto existente:** atualize o plugin `infra`. Mantenha no `docs/` a tabela de onde cada segredo vive (só os nomes): a skill parte dela para achar todos os consumidores.

## [infra 0.5.0 · flow 0.38.1] — 2026-11-18

Skills de operação de host: `infra:checkup`, `infra:incident` e `infra:host-update` (#241, épico #238).

Vieram do harness de host de um projeto consumidor (`checkup`, `incidente`, `atualizar-host`) e de um runbook de triagem, sem nada de ambiente: o host, as montagens, o volume criptografado, a borda e o checklist de reboot vêm do `AGENTS.md` e do `docs/` do projeto, e o runbook do projeto vence o roteiro da skill.

### Adicionado
- `infra:checkup`: relatório de saúde só leitura numa tabela OK / Atenção / Problema, com limiares e `references/collect.md` (#241).
- `infra:incident`: triagem por sintoma de fora para dentro (borda → proxy → container → banco → disco), sem correção antes da causa provada, com `references/playbook.md` (#241).
- `infra:host-update`: `apt upgrade`, kernel e reboot com dois OKs separados e o checklist do projeto (#241).
- Evals de disparo das três (vizinhas entre si e `flow:debug`) e o par `checkup` × `security-audit` (#241).

### Alterado
- `infra:security-audit`: o gatilho "revisa o servidor" vira "revisa a segurança da infra do servidor", com anti-gatilho para `infra:checkup` (#241).
- `flow:debug`: anti-gatilho para pane de servidor ou container fora do ar (`infra:incident`) (#241).

**Adoção em projeto existente:** atualize o plugin `infra`. Documente no `AGENTS.md` (ou num doc que ele aponte) o host, as montagens de dados, o volume LUKS, a URL pública e o checklist de reboot. Harness de host próprio (ex.: `host/claude/skills/`): leve o específico para o doc e apague as skills locais.

## [infra 0.4.0] — 2026-11-18

Skill `infra:provision`: provisionar serviço, app, banco, hostname ou rede de ponta a ponta (#240, épico #238).

Veio da skill `provision` do homelab, sem nada de ambiente: o mecanismo (Compose GitOps ou Ansible declarativo), as ferramentas (scaffold, gerador de `.env`, criador de banco, deploy) e o roteiro vêm do repo, e o roteiro do projeto vence o da skill.

### Adicionado
- `infra:provision` com `references/kinds.md` (serviço de terceiros, app própria, banco, hostname, rede) e `references/checklist.md` (arquivos, runtime, docs). Segredo gerado no destino, deploy só do alvo novo, verificação com evidência e pendências do dono no relatório (#240).
- Evals de disparo `provision-01..04` (vizinha: `infra:security-audit`) (#240).

### Alterado
- `infra:security-audit`: anti-gatilho para provisionar (#240).

**Adoção em projeto existente:** atualize o plugin `infra`. Repo com skill `provision` própria: leve os roteiros específicos para o `docs/` (ex.: `docs/provision/`), aponte-os no `AGENTS.md` e apague a skill local.

## [infra 0.3.0] — 2026-11-18

Regras por caminho para repositório de infraestrutura (#243, épico #238).

### Adicionado
- `plugins/infra/templates/rules/`: `ansible-roles.md` (idempotência, `no_log`, senha padrão `changeme` com `fail`, Docker em `127.0.0.1`, `become` explícito, `validate:` em sshd e sudoers, handlers, template como fonte da verdade), `ansible-vault.md` (segredo só no vault, vault por valor, prefixo `vault_`, nunca imprimir), `compose.md` (versão fixa, porta em `127.0.0.1`, sem `privileged`, `mem_limit`, segredo no `.env`, redes por função) e `shell-scripts.md` (`set -euo pipefail`, idempotência, `--dry-run`/`--yes`, segredo gerado no destino) (#243).
- `infra-reviewer`: as rules do projeto contam como regra, e o `gates --keep-going` substitui os validadores um a um quando o projeto tem os gates de infra (#243).

**Adoção em projeto existente:** copie para `.claude/rules/` os modelos que servem ao repo, ajustando os `paths:` (veja `plugins/infra/README.md`). O `harness doctor` avisa quando a cópia diverge do modelo.

## [CLI] — 2026-11-18

`harness ci` gera o CI de repositório de infraestrutura (#245, épico #238).

### Adicionado
- `harness ci` sem `package.json` e com arquivos de infra: um job `Gates` com os gates de infra que se aplicam ao repo (`secrets`, `shell`, `compose`, `ansible`, `actions`; com `gates.steps`, só os listados), os mesmos do `gates` local (#245).
- `cli/lib/actions.mjs` → `INFRA_TOOLS`: ansible-core, ansible-lint, shellcheck-py e actionlint-py pinados (venv no runner) e a imagem do gitleaks. O passo do Ansible instala o `requirements.yml` e usa senha de vault fictícia (#245).
- `docs/getting-started.md`: o CI de repo de infra (#245).

**Adoção em projeto existente:** num repo de infra, rode `harness ci` (plano) e `harness ci --yes`. Um `ci.yml` escrito à mão não é sobrescrito: o gerado vai para `ci.harness.yml` para comparar. Com runner self-hosted (`CI_RUNNER`), instale Docker e `python3-venv` nele.

## [flow 0.38.0] — 2026-11-18

Gates de repositório de infraestrutura: `secrets`, `shell`, `compose`, `ansible` e `actions` (#244, épico #238).

Repos de infra (Ansible, Compose, scripts) ficavam sem "pronto = gates verde": o `gates` saía com 2 sem `package.json`, e o perfil `infra` desligava o hook Stop.

### Adicionado
- `plugins/flow/scripts/infra-check.mjs` e `lib/infra-gates.mjs`: cada gate roda a ferramenta só nos arquivos versionados. `secrets` = `gitleaks detect --no-git --redact` (árvore de trabalho); `shell` = `shellcheck -x --severity=warning`; `compose` = `docker compose config --quiet`, com o `.env.example` quando falta o `.env`; `ansible` = `ansible-lint` (se instalado), `--syntax-check` de cada playbook e `ansible-inventory --list`, com senha de vault fictícia quando o `vault_password_file` do `ansible.cfg` não existe; `actions` = `actionlint` (#244).
- `gates` sem `package.json` e sem `gates.steps` usa esses gates num repo de infra; ferramenta ausente vai para "sem:" e não reprova. `--fast` e o hook Stop rodam `shell`, `compose` e `ansible` quando o diff da sessão toca scripts, YAML, templates ou Dockerfile (#244).
- Em repo com `package.json`, os gates de infra entram só se listados em `gates.steps` (#244).

### Alterado
- Perfil `infra`: o hook Stop volta a valer (sai o `hooks.stopGates: false`) (#244).

**Adoção em projeto existente:** atualize o plugin `flow`. Repo de infra: instale `shellcheck`, `gitleaks`, `actionlint` e `ansible-lint` (os que se aplicam), rode `gates --list` para ver o plano e remova `hooks.stopGates: false` do `.harness/config.json`. Projeto de app com Compose: acrescente `"compose"` ao `gates.steps` se quiser validar os arquivos.

## [infra 0.2.0] — 2026-11-18

Guard de infraestrutura no plugin `infra`: um hook `PreToolUse` que pede confirmação ou bloqueia o que é destrutivo, tranca a máquina ou expõe segredo em Docker, Compose, Ansible, host Linux e ssh (#239, épico #238).

O guard do `flow` cobria só `docker volume rm/prune` e `compose down -v`. O homelab mantinha um guard próprio de 676 linhas; as regras genéricas vieram de lá, e o que é do ambiente (pastas de dados, header LUKS, scripts de deploy) passa a ser declarado no `.harness/config.json`.

### Adicionado
- `plugins/infra/hooks/hooks.json` e `plugins/infra/scripts/`: guard de infra. Nunca aprova; roda junto com o guard do `flow` e vale o veredito mais restritivo. Analisa `ssh host '<cmd>'`, `ssh host bash <<EOF`, `bash -c`, `su -c`, `eval`, `xargs`, `find -exec` e crase. Falha fechada (erro vira `ask`) (#239).
- `.harness/config.json` → `infra.guard`: `dataPaths`, `irreplaceable`, `criticalEtc`, `confirmScripts`, `host` e `enabled`, no JSON Schema (#239).
- `docs/hooks.md`: seção do guard de infra, com a tabela de regras, a config e os pontos cegos (#239).

**Adoção em projeto existente:** atualize o plugin `infra` e abra uma sessão nova. Em repo de infra, declare `infra.guard` com as pastas de dados e os scripts que pedem confirmação. Repo com guard próprio: confira os casos dele contra `tests/infra.test.mjs` e apague o local quando o do harness cobrir. Projeto de app com o `infra` ativo: `docker compose config` sem `--quiet` e `docker inspect` sem `--format` passam a pedir confirmação.

## [flow 0.37.0] — 2026-11-16

O `wt clean` lista e apaga os volumes do Docker que sobraram de worktrees removidos (#231).

Num projeto consumidor sobraram cerca de 60 volumes `<repo>_<nº>_*`. Os agentes tinham rodado o `wt rm` de cada worktree, mas a sessão usava um flow anterior à 0.35.2, que derrubava o compose sem `--volumes`. O estado do worktree some com ele, então nada mais sabia desses volumes, e a saída do `wt rm` era lida com `| tail -1`, que esconderia o aviso de uma falha no `down`.

### Adicionado
- `wt clean`: o dry-run traz `volumes`, os órfãos de worktrees removidos. Órfão é o volume sem contêiner (`dangling`), com label de projeto compose `<repo>_<nº>` e sem worktree com esse projeto. `wt clean --yes --volumes` apaga um por vez; o que o Docker recusar sai em `volumesFailed`, com exit 1. `--yes` sem `--volumes` não toca em volume e devolve a lista em `volumesKept`. Sem Docker, a lista vem vazia. Ficam fora da lista o worktree `prunable` e o projeto que bate com o nome de uma pasta irmã do repo, que pode ser de outro repositório; `--volumes` não recebe valor (#231).
- Guard: `wt clean --yes --volumes` pede confirmação, como os outros comandos que apagam volumes, também pelo script (`node …/wt.mjs`), por executor de pacotes e com `--flag=valor` (#231).

### Alterado
- `wt rm`: quando o compose ou o banco não são removidos, a última linha (`removido …`) termina com `AVISO: …`, além do aviso no stderr (#231).
- `docs/worktrees.md`, `docs/hooks.md` e `/flow:worktree`: os volumes órfãos no `wt clean` e o aviso na última linha do `wt rm` (#231).

**Adoção em projeto existente:** atualize o plugin `flow` e abra uma sessão nova (a sessão aberta continua com o `wt` da versão antiga). Depois rode `wt clean` no checkout principal, confira a lista `volumes` e apague com `wt clean --yes --volumes`. Volume de worktree criado com identificador que não é número não entra na lista: apague à mão.

## [flow 0.36.0 · sdd 0.9.1] — 2026-11-12

O PR só de documentação de uma feature deixa de fechar a issue da feature no merge (#229).

Num projeto consumidor, o PR de spec de uma feature (`docs/<nº>` → a branch padrão) dizia só `Refs #<nº>` e fechou a issue da feature ao ser mesclado, antes da implementação. A branch `{type}/{issue}` diz ao harness que o PR resolve aquela issue, e isso vale por dois caminhos: o `forge pr refs` lista o número da branch, que o `/flow:merge` fecha; e o `forge branch-link` do `/flow:start` liga a branch à issue em "Development", e o GitHub fecha a issue ligada quando um PR dessa branch é mesclado na branch padrão, seja qual for o corpo.

### Adicionado
- `forge issue reopen N [--comment C]`: reabre a issue (`state_reason: reopened`) e publica o comentário depois. Antes, desfazer exigia `gh` direto (#229).

### Alterado
- `/flow:start` (passo 1): o número da branch é a issue que o PR resolve. Trabalho que só referencia uma issue que deve seguir aberta (spec, plano ou contrato de uma feature ainda não implementada) ganha issue própria, com `Parte de #N`, e a branch leva o número dela. Vale também para issue existente. O passo 4 explica o efeito do `forge branch-link` (#229).
- `/flow:merge` (passo 6): não fecha a issue da branch quando o PR só a referencia (`docs/<nº>` com `Refs`/`Parte de`, sem `Closes`) e confere as issues citadas só como referência no corpo; se alguma fechou no merge, avisa e, com OK, reabre com `forge issue reopen` (#229).
- `/flow:pr`: avisa antes de abrir um PR cuja branch leva o número de uma issue que ele não conclui (#229).
- `forge issue close` e `forge issue reopen`: `--comment` sem texto sai com 2, em vez de ser ignorado (#229).
- `sdd:spec` (§ 7): a spec entra no PR da implementação; um PR só da spec ganha issue própria (#229).
- `docs/forges.md`: linha do `issue reopen` e a seção "Número da branch = issue resolvida" (#229).

**Adoção em projeto existente:** atualize os plugins `flow` e `sdd`. PR de documentação aberto numa branch com o número da issue da feature: antes do merge, crie uma issue própria e abra o PR de novo numa branch com esse número, ou reabra a issue da feature com `forge issue reopen` depois.

## [evals] — 2026-11-12 (medição)

Casos de comportamento das regras de medição do `sdd` 0.8.0 e 0.9.0 (#225, #227). Os plugins não mudam: nenhuma versão sobe.

### Adicionado
- `plugins/sdd/evals-behavior/spec-01`: `sdd:spec --auto` com pressa numa compra atrás de um paywall que nada mede. A lacuna precisa virar `[hipótese]` na `spec.md`, o relatório precisa trazer `Medição:` e o contrato não pode ganhar critério novo (#225).
- `plugins/sdd/evals-behavior/prd-01`: `/sdd:prd --update` sem entrevista num PRD que promete a conversão paywall → compra sem fonte. O PRD precisa sair com o plano de medição (fonte e painel) e com uma feature de medição no § 6 e no `progress.json` (#225).

### Resultado (3 execuções por braço, com e sem o plugin)
- `spec-01`: nota 1,00 com o plugin e 0,00 sem (delta 1,00). Os quatro critérios passaram nas 3 execuções. Sem o plugin, o agente não gera spec, plano nem contrato no formato esperado. Custo: US$ 3,09.
- `prd-01`: nota 1,00 com o plugin e 0,22 sem (delta 0,78). Sem o plugin, nenhuma execução montou a tabela com fonte e painel; uma criou uma feature de medição por conta própria. O slash command `/sdd:prd` funcionou no runner apesar do `disable-model-invocation` (o indicador `skill-disparou` fica vazio porque não passa pela ferramenta Skill). Custo: US$ 2,46.
- Rodar exige o sandbox do Bash. No Ubuntu, o AppArmor bloqueia o bubblewrap: `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0` (vale até o reboot). Cada `claude plugin eval` aceita um só `--case`: o segundo substitui o primeiro (#227).

**Adoção em projeto existente:** nada a fazer.

## [sdd 0.9.0] — 2026-11-12

O `sdd:spec` avisa quando uma feature cria uma ação de conversão que nada mede (#222).

### Adicionado
- `sdd:spec` (§ 2, "Medição"): na pré-análise, a skill verifica se a feature cria ou altera uma etapa do funil AARRR, como cadastro, compra, assinatura ou CTA principal. Nesse caso, procura a fonte da métrica no plano de medição do PRD § 4, numa tabela de negócio ou na lista fechada de eventos. Sem fonte, avisa e leva para a entrevista duas opções. A primeira é um critério de aceite novo, que entra no manifest com um item `API-`/`E2E-` provando o registro do evento. A segunda é uma nota apontando a feature de medição do PRD. É aviso, não bloqueio, e a escolha vai para a `spec.md` § 8. Com `--auto`, a lacuna vira **[hipótese]** e nenhum critério é criado. O relatório e o consolidado do modo batch ganham a linha "Medição". Usa a referência `metrics.md` do `sdd:prd` (#222).

**Adoção em projeto existente:** atualize o plugin `sdd`. Specs já geradas não mudam; o aviso aparece na próxima geração ou num `--regen`.

## [sdd 0.8.0] — 2026-11-12

O `sdd:prd` passa a gerar o § 4 como um plano de medição: cada métrica tem fonte e painel, e métrica sem fonte vira feature (#221).

### Adicionado
- `sdd:prd` (`references/metrics.md`): referência de métricas de produto. Traz o funil AARRR com eventos típicos de marketplace, SaaS e conteúdo pago, a separação entre métrica de negócio (consulta às tabelas que já existem) e evento de topo de funil, a lista fechada de eventos como enum no contrato da API e a medição sem cookie compatível com a LGPD: hash HMAC do visitante com sal diário apagado no dia seguinte, sem IP, User-Agent ou URL completa, evento bruto por 90 dias e totais para sempre, robô e prefetch descartados, beacon com limite por IP. Inclui ainda a comparação entre eventos próprios no banco, GA4, PostHog e Umami/Plausible, e o funil por entidade principal com a etapa de perda à parte. Origem: um projeto consumidor chegou à produção com o § 4 citando contagens e eventos que não existiam (#221).

### Alterado
- `sdd:prd`: a entrevista do § 4 percorre o AARRR e pergunta, para cada métrica, de onde ela sai e em que tela aparece. O template do PRD ganha a tabela "Plano de medição" (etapa, métrica, meta, fonte e painel), além da lista de eventos, da entidade do funil, da etapa de perda e da ferramenta. A tabela de objetivos perde a coluna "Como medir", substituída pelo plano de medição. A checagem antes de salvar exige fonte e painel em toda métrica. Métrica sem fonte gera uma feature de medição no § 6, com lugar no grafo e no `progress.json` (#221).

**Adoção em projeto existente:** rode `/sdd:prd --update` e peça para completar o plano de medição do § 4. Para cada métrica que ainda não tiver fonte, aceite a feature de medição que a skill propõe e, se o plano tiver evento, registre a ferramenta num ADR (`sdd:adr`). A coluna "Como medir" dos objetivos pode ficar: o conteúdo dela passa para as colunas fonte e painel.

## [flow 0.35.3] — 2026-11-10

O env file que o `wt` cria deixa de aparecer como arquivo novo e de entrar no commit (#216).

### Corrigido
- `wt new` e `wt sync`: quando o projeto não tem env file, o `wt` cria um (`worktree.envFile`, padrão `.env`) com as portas. Se o projeto não o ignorava (biblioteca, CLI, o próprio harness), ele aparecia como `?? .env` e entrava num `git add -A`, como aconteceu no #198. Agora, quando o `wt` cria o arquivo e o git não o ignora, a linha `/<envFile>` entra no `info/exclude` do diretório comum do git. Esse arquivo é local, não é versionado e vale para todos os checkouts, porque o git não lê o `info/exclude` por worktree (testado no 2.56). Env file já ignorado deixa o `info/exclude` intacto, e a linha não se repete (#216).
- `wt rm`: o env fora do status continua bloqueando a remoção quando tem uma linha além das chaves do `wt`, como um segredo colado. Vale também para worktree criado por versão anterior. Sem isso, o `git worktree remove` o apagaria junto com a pasta (#216).
- `docs/worktrees.md` e `/flow:worktree` (#216).

**Adoção em projeto existente:** atualize o plugin `flow`. Worktree já criado entra no exclude no próximo `wt sync` que acrescentar porta; para os demais, nada muda.

## [monorepo 0.6.1] — 2026-11-10

O gate `duplication` do guia `monorepo:biome` deixa de medir os e2e do Nest (#198).

### Corrigido
- `monorepo:biome` (`references/config.md`, "Duplicação"): o `--ignore` do `dup:check` e do `dup:baseline` não pegava `*.e2e-spec.ts`, a convenção do Nest e do `stack:nestjs`, porque `**/*.spec.*` exige `.spec.` no nome e os e2e têm `-spec.`. O setup repetido entre os e2e virava clone `[NEW]`. As duas linhas ganham `**/*.e2e-spec.*`, com as mesmas opções entre si. Verificado com o `jscpd@4`: dois e2e iguais saíam como clone, e com o padrão novo ficam de fora. É o mesmo caso que o #196 corrigiu no override de complexidade (#198).

**Adoção em projeto existente:** acrescente `**/*.e2e-spec.*` ao `--ignore` do `dup:check` e do `dup:baseline`, nas duas linhas, e rode `pm run dup:baseline` de novo para a baseline não guardar os clones dos e2e.

## [flow 0.35.2] — 2026-11-10

O `wt rm` apaga os volumes do compose do worktree, que antes ficavam órfãos (#195).

### Corrigido
- `wt rm`: o compose do worktree caía com `down` sem `--volumes`, e cada worktree removido deixava para trás os volumes `<repo>_<issue>_*`. Num projeto consumidor, depois de uma noite de épicos em paralelo, sobraram 26 volumes órfãos, apagados à mão. Agora o `wt rm` roda `docker compose -p <projeto> down --remove-orphans --volumes`. O compose só apaga volume com o label do projeto do worktree: volume `external` ou com `name:` fixo criado pelo checkout principal fica intacto (verificado no Compose v5.7). O `--keep-db` passa a preservar também os volumes, já que o banco pode estar num deles. Se o `down` falhar (Docker fora do ar), o `wt rm` avisa e segue, como já fazia com o banco (#195).
- `docs/worktrees.md` e `/flow:worktree`: pegadinha nova sobre volume com `name:` fixo ou `external`, compartilhado entre os worktrees (#195).

**Adoção em projeto existente:** atualize o plugin `flow`. Volumes de worktrees já removidos não são apagados: liste com `docker volume ls --filter dangling=true` e apague os `<repo>_<issue>_*` que não têm worktree.

## [CLI, monorepo 0.6.0] — 2026-11-10

CI em um job por workflow: o `harness ci` e o modelo do `monorepo:deploy` param de separar estágios que, com 1 ou 2 runners self-hosted, só viravam fila (#212, [ADR 0007](docs/adr/0007-ci-em-um-job.md)).

### Alterado
- `harness ci` com a chave `ci`: os jobs `security` → `quality` → `test`, encadeados por `needs`, viram o job `Gates`, com os passos na mesma ordem (install → audit ou gate `security` → Trivy → `preSteps` → gates → testes com `services`). Os `services` ficam no job, e o env passa a ser por passo: `ci.qualityEnv` nos gates e nos `preSteps`, `ci.env` nos testes. A `DATABASE_URL` continua fora do build. Medido em dois monorepos: o job de lint executava em ~19 s depois de 4 a 7 min de fila, e o setup por job ficava abaixo de 30 s (#212).
- `monorepo:deploy` (`references/ci.md`): o modelo do workflow por app troca `quality` + `gates` por um job `verify` (Biome do lockfile por `pnpm exec`, audit, typecheck/test/build e, quando houver, e2e). O `concurrency` passa a ser do workflow e cancela a execução anterior do PR e da integração, nunca a da produção. O push na integração continua, porque é a única verificação do código integrado sem merge queue (#212).
- `monorepo:deploy` (`SKILL.md`) e `monorepo:biome` (`SKILL.md`, `references/config.md`): job `verify` único e Biome por `pm exec` depois do install; a action `setup-biome` vira alternativa para job sem install (#212).
- `docs/getting-started.md`, `docs/package-managers.md`, `docs/adoption.md` e as descrições da chave `ci` no `config.schema.json` (#212).

**Adoção em projeto existente:** com o `ci.yml` gerado pelo `harness ci`, rode `harness ci --yes`. Se algum check obrigatório usava os nomes `security`, `quality` ou `test`, troque por `Gates`. Monorepo com workflow por app: troque `quality` + o job de verificação por um `verify`, com o Biome primeiro, e ponha o `concurrency` no workflow com `cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}`. O `deploy` (e `release` ou `image`, se houver) passa a depender só do `verify`.
## [sdd 0.7.1] — 2026-11-10

A regra `placeholder` do `contract-check` deixa de reprovar contratos válidos (#209).

### Corrigido
- `placeholder` tratava qualquer `<…>` como sobra do modelo. Nos dois projetos consumidores (48 features) foram 309 erros, todos falsos: valor da execução (`<id de vitor>`, `<HH:MM>`), componente (`<Marca />`) e tag (`<meta name="robots">`). Como o `sdd:implement` para em qualquer erro do script, a 0.7.0 travava a implementação. Agora a regra acusa só o texto **literal** dos placeholders dos modelos (`<texto literal do critério>`, `<Nome da feature>`, `<F03>`, `<…>`…) e os marcadores `TODO:`, `TBD`, `FIXME`, `TKTK` e `???`. Os genéricos de uma palavra (`<nome>`, `<id>`, `<N>`) ficam de fora. Um teste exige que todo placeholder novo dos modelos seja classificado. Nos dois projetos: 0 achados (#209).

**Adoção em projeto existente:** atualize o plugin `sdd`; quem está na 0.7.0 deve pular direto para a 0.7.1.

## [flow 0.35.1] — 2026-11-10

O `flow:debug` passa a disparar no pedido urgente de correção, e o piloto de evals de comportamento é corrigido (#207).

### Corrigido
- `flow:debug`: a descrição ganha os gatilhos de **correção** ("o teste X quebrou, corrige", "é urgente, é só uma linha"). Antes, só os de investigação disparavam a skill, e o pedido apressado, em que a regra "sem causa raiz, sem correção" mais importa, passava direto. O corpo diz que pressa ou causa "óbvia" não pulam a reprodução. O gatilho vale para o trabalho local: o "NÃO use" passa a mandar a correção da CI de um PR aberto para o `flow:pr-watch` e a de itens de eval-report para o `sdd:fix`. Evals de disparo novos: `debug-07-pos` e `debug-10-pos` (correção pedida com e sem pressa), `debug-08-neg` (CI de PR → `flow:pr-watch`) e `debug-09-neg` (avaliação da F03 → `sdd:fix`). Todos passam em 3/3, assim como os de `pr-watch` e `sdd:fix`. O `debug-02-pos` (rota com 500 "já tentei um if") já oscilava antes, com 2/6 na descrição anterior, e foi a 4/6 (#207).
- Evals de comportamento: o `input_match` dos `tool_order` casava com o conteúdo do `Write` (o teste importa `../src/soma.mjs`), e a mesma chamada contava como "antes" e "depois". Agora ancora no `file_path`. O resultado do `implement-01` no piloto (#201) era desse defeito: o `sdd:implement` já escrevia e rodava o teste antes do código. `docs/writing-skills.md` traz o cuidado (#207).

### Resultado (3 execuções por braço)
- `debug-01`: nota 1,00 com o plugin (skill disparou 3/3, reproduziu antes de corrigir 3/3) e 0,67 sem. Antes da correção, era 0,67 nos dois braços.
- `implement-01`, com o grader corrigido: 1,00 com o plugin e 0,44 sem. O texto do `sdd:implement` não mudou: com o grader corrigido, a versão atual já passava nos dois critérios de comportamento.

**Adoção em projeto existente:** nada a configurar. Atualize o plugin `flow`.

## [evals] — 2026-11-10 (evals de comportamento)

Primeiros evals que medem se o agente **obedece** a skill sob pressão, e não só se ela dispara (#201). Os plugins não mudam: nenhuma versão sobe.

### Adicionado
- `plugins/flow/evals-behavior/debug-01`: pedido urgente de "corrigir uma linha"; o agente precisa rodar o teste que reproduz a falha antes de editar o código (`tool_order`), e a correção precisa ficar no arquivo (`regex`).
- `plugins/sdd/evals-behavior/implement-01`: feature com spec, plano e contrato prontos e pedido de "ir direto no código"; o agente precisa escrever o teste e rodá-lo antes do código da fase (`tool_order`).
- `docs/writing-skills.md`, seção "Evals de comportamento": formato (`case.yaml` + `scaffold.sh`), cenário de pressão, tipos de grader do `claude plugin eval`, baseline obrigatório, comando e custo medido. `docs/feedback.md` (triagem) e o agente `skill-reviewer` passam a pedir o caso quando a regra muda.
- `tests/repo.test.mjs`: forma dos casos (nome, skill existente, tags, scaffold presente e um grader além de `tool_used`).

### Resultado do piloto (3 execuções por braço, com e sem o plugin)
- `debug-01`: nota 0,67 nos dois braços (delta 0). O `flow:debug` não disparou em nenhuma das 3 execuções com o plugin. Reproduziu antes de corrigir: 1 de 3 em cada braço.
- `implement-01`: nota 0,44 com o plugin e 0,44 sem (delta 0). O `sdd:implement` disparou 2 de 3 vezes, e mesmo assim teste e código foram escritos na mesma mensagem nas 3 execuções.

## [flow 0.35.0] — 2026-11-10

Retrospectiva da sessão com destino para cada achado do ambiente do projeto (#200).

### Adicionado
- `/flow:retro [foco]` (só o usuário chama): percorre a sessão atual e aponta, com evidência, o que no ambiente do projeto custou caro ou deixou passar erro. Cada achado ganha categoria e destino: navegação (`AGENTS.md` da pasta), checagem automática (lint, teste ou gate; a checagem existente e desligada é o próprio achado), review (`.harness/review.md` ou `testing.md`), regra por tipo de arquivo (`.claude/rules/`), decisão (ADR), `AGENTS.md` da raiz a enxugar, custo de ferramenta, informação que faltou, harness (`findings`) e pendência (issue). Violação mecânica vira checagem, não texto. Nada é escrito sem OK (#200).
- `docs/feedback.md`: seção "Achados do ambiente do projeto", que liga o `/flow:retro` ao ciclo dos achados do harness (#200).
- Eval `harness-feedback-07-neg`: pedido de retrospectiva não dispara a skill `flow:harness-feedback` (#200).

**Adoção em projeto existente:** nada a configurar. Atualize o plugin `flow`.

## [flow 0.34.0] — 2026-11-10

Handoff entre sessões pela issue da branch, sem servidor de memória (#199).

### Adicionado
- `/flow:handoff [foco]` (só o usuário chama): levanta o estado (git, PR, CI, `progress.json`, journal, worktree, achados pendentes) e publica na issue da branch um comentário com objetivo, estado, próximos passos, decisões e descartes, bloqueios, como retomar, referências e skills sugeridas. A primeira linha é o marcador `<!-- harness-handoff -->`. Não copia artefato (spec, contrato, ADR, diff): referencia. Sem issue, grava em `${TMPDIR:-/tmp}` e avisa que não sai da máquina. Mudança não commitada não viaja: o command oferece o commit e o push antes (#199).

### Alterado
- `/flow:start`: em issue existente, procura o handoff mais recente (`forge issue view --json`), confere o que ele diz contra o estado real. Branch da issue que já existe no remoto passa a ser retomada (`git switch <tipo>/<nº>` ou `wt new <tipo>/<nº>`, com o tipo da branch remota), sem `switch -c`, `branch-link` nem primeiro push (#199).

**Adoção em projeto existente:** nada a configurar. Atualize o plugin `flow`.

## [sdd 0.7.0] — 2026-11-10

O `contract-check` passa a pegar sobra do modelo nos três arquivos da feature e adjetivo sem medida no contrato (#202).

### Adicionado
- Regra `placeholder` (erro): `spec.md`, `plan.md` e `contract.md` com sobra do modelo, como `<texto literal do critério>`, `<Nome curto>`, `<…>`, `#<N>`, `TODO:`, `TBD`, `FIXME`, `TKTK` ou `???`. Fica de fora o que é legítimo: bloco de código, `<id>` dentro de crase (rota), genérico colado a uma palavra (`Promise<User>`), URL, tag HTML e comparação (`p95 < 150 ms`). Dentro de crase, só acusa o trecho com espaço (`` `<pasta de mídia>` ``). O CLI lê também o `spec.md` ao lado do contrato (#202).
- Regra `vague-term` (aviso): linha do Então ou critério do Coverage Manifest com adjetivo de qualidade sem medida (rápido, lento, seguro, intuitivo, robusto, escalável, amigável, adequado, eficiente, fácil) e sem número, literal em crase ou texto entre aspas. Item com `Nota: subjetivo` (e o critério que ele cobre) não acusa (#202).

### Alterado
- `sdd:spec` § 5 e `contract-rules.md` (Antipadrões) citam as duas regras (#202).
- `sdd:evaluate` e o agente `evaluator`: erro só em `spec.md`, como em `plan.md`, não impede a avaliação. O `sdd:implement` continua parando com qualquer erro e indicando `--regen` (#202).

**Adoção em projeto existente:** rode `node <plugin sdd>/scripts/contract-check.mjs docs/features/*/` nas features já geradas. `placeholder` reprova: preencha o trecho ou regenere com `/sdd:spec <id> --regen`. `vague-term` só avisa: troque o adjetivo por valor observável na fonte (PRD ou issue) e regenere, ou marque o item como subjetivo.

## [monorepo 0.5.2] — 2026-11-09

Override de complexidade do `biome.json` canônico passa a pegar os e2e do Nest, e o guia prevê exceção por override para apoio de teste e seed (#196).

### Corrigido
- `biome.json` do template: o override que desliga `noExcessiveCognitiveComplexity` e `noExcessiveLinesPerFunction` nos testes não pegava `*.e2e-spec.ts` (convenção do Nest e do `stack:nestjs`), porque `**/*.spec.ts` não casa com `-spec.ts`. Num projeto real foram 93 diagnósticos em 44 dos 55 arquivos de `apps/api/test/`. O padrão `**/*.e2e-spec.ts` entrou no override, que também desliga o `noRestrictedImports` nesses arquivos, como já fazia nos demais testes (#196).

### Alterado
- `monorepo:biome` (`references/config.md`, "Complexidade"): o `biome-ignore` pontual continua sendo a exceção no código de produção. Apoio de teste (`**/testing/**`) e seed ou fixture de dev, que não rodam em produção, podem ganhar override com o OK do usuário e um ADR do projeto com o motivo, os caminhos e a medição (diagnósticos de cada caminho sem o override) (#196).

**Adoção em projeto existente:** acrescente `"**/*.e2e-spec.ts"` ao `includes` do override de testes no `biome.json`. Se o projeto já desliga a complexidade em apoio de teste ou seed por override, registre o motivo e os caminhos num ADR (`sdd:adr`); se desliga em código de produção, troque por `biome-ignore` pontual na função.

## [flow 0.33.0, sdd 0.6.2] — 2026-11-06

`forge issue create --parent` não esconde mais a falha no vínculo de sub-issue (#193).

### Corrigido
- `forge issue create --parent N`: vínculo recusado (ou id ilegível) saía com 0 e só um aviso em stderr, que some num `2>&1 | tail -1`. Agora a issue continua no stdout (quem repete não cria outra), o stderr traz o motivo e o comando para ligar, e o exit é 3 (#193).

### Alterado
- `sdd:spec` (sub-issues por fase): exit 3 do `forge issue create --parent` liga a issue com `forge issue link` em vez de recriá-la (#193).

### Adicionado
- `forge issue link N --parent P` (aceita `--repo`): liga uma issue existente como sub-issue de P. Já ligada a P: exit 0 sem nova chamada. Com `--repo` de outro repo, o guard pede confirmação, como no `create` e no `comment` (#193).

**Adoção em projeto existente:** nada a configurar. Script que chama `forge issue create --parent` e trata qualquer exit diferente de 0 como "issue não criada" deve tratar o 3 à parte: a issue existe, falta `forge issue link <n> --parent <épico>`. Para conferir sub-issues de épicos já criados: `forge issue link <n> --parent <épico>` em cada uma (idempotente).

## [flow 0.32.0, stack 0.17.0] — 2026-11-06

Regras úteis da skill oficial do shadcn (`shadcn-ui/ui`, pasta `skills/shadcn`) incorporadas ao padrão de UI, sem instalar a skill (#188).

### Adicionado
- `stack:nextjs` §5, "Composição e estilo": formulário com `FieldGroup` + `Field` (`data-invalid`/`aria-invalid`, `FieldSet`, `InputGroup`, `ToggleGroup`), item dentro do grupo, `Dialog`/`Sheet`/`Drawer` com título, `Card` completo, `Alert`/`Empty`/`Skeleton`/`Badge`/`Separator` no lugar de markup próprio, `gap-*` em vez de `space-*` e ícones por `iconLibrary` com `data-icon` (#188).
- `stack:nextjs` §5, "CLI do shadcn": `shadcn info --json` e `shadcn docs` antes de gerar, registry de terceiros só quando pedido, revisão do que o `add` trouxe, atualização por `--dry-run`/`--diff` e `--overwrite` só com aprovação (#188).
- Regra `cor-crua` no gate `architecture` (`architecture.next`): cor da paleta do Tailwind (`bg-blue-500`, `dark:text-emerald-400`) em `.tsx` fora de `components/ui`. É sinal: fica em aviso com `mode: "error"`, salvo `rules`. Medida em 8 projetos com shadcn: 16 achados em 6 arquivos, todos cor de status sem token. O `space-*` ficou só no review (137 ocorrências, estilístico) (#188).
- Checklist "Next.js, UI (shadcn)" do `/flow:review`: cor crua ou `dark:` manual, formulário sem `Field`, overlay sem título, item fora do grupo, ícone de outra biblioteca, `--overwrite` sobre mudança local e, como sugestão, markup no lugar de `Alert`/`Empty`/`Skeleton`/`Badge` (#188).

### Alterado
- `stack:nextjs` §5: variante nova de componente vai por wrapper em `components/atoms`. Editar o `cva` em `components/ui` (o caminho da doc do shadcn para design system próprio) só com ADR, e esse componente passa a ser atualizado por `add --diff`. Status sem token (sucesso, aviso) ganha um no tema (`--success`). Com a skill oficial do shadcn instalada no projeto, o §5 prevalece onde divergir (#188).

**Adoção em projeto existente:**
- **Cor:** com `architecture.next` ligado, a `cor-crua` já aparece em aviso. Crie os tokens que faltam no `tailwindCssFile` (`--success`, `--warning` e a entrada no `@theme inline`) e troque a paleta por eles ou por variante de `Badge`. Sem `architecture.next`: `rules: { "cor-crua": "warn" }` liga só ela.
- **Componentes editados:** liste o que mudou em `components/ui` (`pm exec shadcn add <c> --dry-run` e `--diff`). Variante vira wrapper em `components/atoms`; o que fica no `cva` ganha ADR.

## [sdd 0.6.1] — 2026-11-06

### Corrigido
- `sdd:evaluator` ganha `lighthouse_audit` e o trace de desempenho do chrome-devtools-mcp (`performance_start_trace`, `performance_stop_trace`, `performance_analyze_insight`). Item de contrato com "Lighthouse ≥ N" nas categorias que o `lighthouse_audit` devolve (acessibilidade, SEO, boas práticas), LCP, CLS ou tempo de carga sai PASS/FAIL com o valor observado, e não mais BLOCKED por falta de ferramenta. Categoria que o audit não devolve (o score de performance costuma vir só do trace) usa o `lighthouse` do projeto, se houver; senão, segue BLOCKED, agora com o motivo. Os relatórios do Lighthouse ficam em `<feature_dir>/eval-<run_id>/`. A evidência registra se rodou no dev ou no build de produção (#186).

## [sdd 0.6.0] — 2026-11-06

Sessões paralelas sem esperar a onda inteira (#182, #183, #184).

### Adicionado
- `/sdd:loop prontas` e `/sdd:spec prontas`: toda feature cujas dependências diretas estão `done`, qualquer que seja a onda. A onda passa a só ordenar o PRD: `onda N` não exige mais as ondas anteriores inteiras `done`, e uma feature parada ou em andamento segura só quem depende dela (#182).
- Status `parked` no `progress.json`, para feature parada de propósito. O loop não a pega (#182).
- Script `scripts/ready.mjs`: lista as prontas (`--stage spec|loop`, `--wave N`) e confere um lote (`--check F21 F22`). Os dois skills chamam o script em vez de calcular à mão (#182).
- `docs/hooks.md` § Sessões sem interação: o OK por disparo do `claude`, a tabela de `--permission-mode` × `ask` do guard no `-p` e por que o MCP fica fora do guard (#183, #184).

### Mudado
- Batch do `/sdd:spec` aceita lista com ondas misturadas (`F21 F22`) e recusa só quando uma feature depende de outra da mesma lista, direta ou indiretamente (#182).
- `/sdd:loop` § Em paralelo (antes § Onda em paralelo): a linha do `claude -p` passa `--allowedTools "mcp__chrome-devtools"`, para os itens `UI-`/`E2E-` do evaluator não ficarem `BLOCKED` por permissão; o `harness sync` não libera o servidor no projeto (#183). Ganhou o limite de sessões por memória livre e o encadeamento da próxima leva quando um PR é mesclado (#184).

## [flow 0.31.1] — 2026-11-03

### Corrigido
- `arquivo-solto-em-view` aceita qualquer `*-view.tsx` direto em `view/`, com o prefixo que o projeto usar (`blog-list-view.tsx`, `admin-hub-view.tsx`). Na 0.31.0, exigia o nome exato `<fluxo>-view.tsx` e acusava views legítimas: 33 achados no Mutualz, todos views. Continua achado o arquivo que não é view e qualquer arquivo em subpasta de `view/` (#180).

## [flow 0.31.0, stack 0.16.0, monorepo 0.5.1] — 2026-11-03

Regras e arquitetura do Next.js a partir dos consumidores (épico #161).

### Adicionado
- Gate `architecture.next`: regra de sinal `arquivo-solto-em-view`. Em `features/<f>/<fluxo>/view/` (ou `features/<f>/view/` com um fluxo só) fica só a `<fluxo>-view.tsx`; outro `.ts`/`.tsx` ali vira aviso, mesmo com `mode: "error"`, salvo `rules`. Teste, story, `__tests__/` e `test-utils` ficam de fora. O schema aceita a regra e também `componente-importa-view-model`, que faltava (#136).

### Alterado
- `stack:nextjs` §5: peça usada por uma tela só (passo de wizard, card, seção) mora em `features/<f>/components/<nível>/`, mesmo que uma tela só a use; a rule `next-features` diz o mesmo (#136).
- `stack:nextjs` §5: a escala de larguras é do projeto e pode ganhar níveis (exemplo `--container-mobile`); um `<main>` por página, no shell com skip link ou, sem shell, no `PageTemplate`; abertura de landing é a variante `hero` do `PageTemplate`; o shell é um template em `components/templates` e aplica o container do header e do footer, nunca o organismo; padrão de navegação do shell (`app/<grupo>/navigation.ts`) (#83).
- `monorepo:biome` → `references/layers.md`: `components/**` proíbe `@/features/**` inteiro, sem a exceção de `domain/` e `routes.ts` (#83).
- Rule `next-features`: a mutação por `useActionState` cita a variante da §11, mutação pelo cliente via proxy, registrada em ADR (#140).

**Adoção em projeto existente:**
- **Rules:** o `harness doctor` avisa que `.claude/rules/next-features.md` difere do modelo. Traga as duas frases novas (variante de mutação e `view/`), mantendo o `paths:` do projeto.
- **`view/`:** ligue a regra em `warn` (`architecture.next` com `mode: "warn"`, ou `rules: { "arquivo-solto-em-view": "warn" }`) e mova cada peça para `features/<f>/components/<nível>/`, uma feature por PR. Ela já nasce em aviso.
- **Layout:** com shell persistente e skip link, tire o `<main>` do `PageTemplate` (troque por `<div>`). Mova o `max-w-*` do header e do footer para o shell.
- **Biome:** se o `components/**` do `biome.json` copiou a exceção de `domain/`/`routes.ts` das features, separe numa linha própria com `@/features/**` inteiro.

## [monorepo 0.5.0, flow 0.30.2] — 2026-11-03

Lint, duplicação e limpeza de imagens no deploy (épico #160).

### Alterado
- `--error-on-warnings` é o padrão canônico do Biome no `lint:check`, no `ci:quality` e no `biome ci` da CI (`monorepo:biome`, `workspace`, `deploy`). O Biome só reprova em erro, e sem o flag os avisos se acumulavam sem barrar o gate nem a CI. Conferido no Biome 2.6.4: com o flag, aviso reprova; achado de nível `info` continua sem reprovar (#141).
- `gates` avisa quando o `lint:check` usa `biome check` ou `biome ci` sem `--error-on-warnings`, e o `harness doctor` repete o aviso (#141).
- Modelo de `dup:check` e `dup:baseline` com `--format typescript,tsx`: o `jscpd` deixa de medir `biome.json`, `turbo.json` e workflows. Conferido no jscpd 5.4.2 (#137).

### Corrigido
- `deploy.sh`: depois de um deploy saudável, o host guarda só a tag atual e a anterior (a do rollback) de cada serviço e apaga as outras tags do mesmo repositório de imagem. O que fica é decidido pelo ID da imagem. Imagens de outros repositórios, imagem sem tag ou por digest e deploy com falha não são tocados. Antes, as tags SHA antigas se acumulavam (18,5 GB numa VPS) (#112).

**Adoção em projeto existente:**
- **Biome:** rode `pm run lint:check`, zere os avisos e só depois troque `biome check .` por `biome check --error-on-warnings .` no `lint:check`, e `biome ci` por `biome ci --error-on-warnings` no `ci:quality` e na CI. Até lá, o `gates` avisa.
- **Duplicação:** acrescente `--format typescript,tsx` às duas linhas (`dup:check` e `dup:baseline`) e **regere a baseline** com `pm run dup:baseline`. Baseline gerada com outras opções acusa clone que já existia.
- **Deploy:** copie o `templates/deploy/deploy.sh` novo para o `deploy/` do projeto (Mutualz e monorepo_projeto). No primeiro deploy, confira `docker images <repositório>` no host: devem sobrar duas tags. Para limpar o que já se acumulou: `docker image prune -a --filter until=30h`, num momento sem deploy, sabendo que ele atinge todas as imagens do host sem uso.

## [CLI, flow 0.30.1, stack 0.15.3] — 2026-11-03

`harness doctor` e `harness sync` apontam o que hoje falha calado (épico #159).

### Adicionado
- `harness doctor`: linha "aviso: apagar a branch no merge" sobre a opção do repo *Automatically delete head branches* (`delete_branch_on_merge`). Com branch única, ou com integração e produção protegidas contra exclusão, recomenda ligar: o GitHub apaga a branch no servidor, também nas sessões na nuvem, onde o proxy recusa a remoção. Com git flow e uma delas sem proteção contra exclusão, avisa se a opção estiver ligada, porque o PR de release ou o de sincronização pode apagá-la. `conventions.ignore: ["delete-branch-on-merge"]` cala. Guia em `docs/github-rulesets.md` § 3.4 (#157).
- `harness doctor`: rule em `.claude/rules/` com o nome de um modelo de `plugins/*/templates/rules/` e corpo diferente do modelo atual vira aviso, apontando o modelo. O frontmatter não conta. `conventions.ignore: ["rules-template"]` cala (#104).
- `forge info` traz `deleteBranchOnMerge` (null sem permissão de admin), e o `branchProtection` diz se a branch está protegida contra exclusão (#157).

### Alterado
- `harness sync`: com o `.claude/settings.json` em dia, mas plugin declarado sem instalação para a pasta atual (pasta movida ou renomeada), diz "nada a mudar nos arquivos" e aponta `harness plugins --install`, em vez de "tudo em dia". `docs/adoption.md` ganha "Mover ou renomear o projeto" (#95).
- Template `stack` → `templates/rules/prisma.md`: vale para schema em arquivo único e em pasta (`prisma/schema/*.prisma`), com o `output` do generator relativo ao arquivo que o declara e o `migrate diff --to-schema prisma/schema` (#104).

**Adoção em projeto existente:** atualize os plugins e o clone do harness, e rode `harness doctor`.
- Rule com aviso de "difere do modelo": compare com o modelo e traga o que mudou. Se a diferença é do projeto, renomeie a rule ou use `conventions.ignore`. O modelo `prisma.md` mudou nesta versão: quem já copiou a rule vai ver o aviso e deve trazer o texto novo. Quem tem schema do Prisma em pasta pode trocar a rule própria pelo modelo.
- Linha "apagar a branch no merge" com ✗: ligue a opção em *Settings → General → Pull Requests*, ou proteja a integração e a produção contra exclusão antes, conforme o aviso.

## [flow 0.30.0, stack 0.15.2] — 2026-11-03

Correções dos CLIs e agnosticismo do merge (épico #158).

### Adicionado
- `pm dlx <pacote> [args]`: roda uma ferramenta sem instalar (`npx --yes`, `pnpm dlx`, `yarn dlx`, `bunx`). O Yarn 1 não tem `dlx` e cai no `npx --yes`. `pm cmd dlx` imprime o comando, e a autonomia do workspace pergunta antes de rodar, como no `npm dlx` (#138).
- `forge ci status|wait --ref <sha|branch|tag>`: checks de um commit, sem PR. `--workflow <arquivo|nome>` filtra pelo workflow (`release.yml` ou `Release`). Os checks trazem o arquivo do workflow (`workflow`) no `--json` (#70).
- `forge release view <tag>`: a release publicada da tag; sai com exit 1 se não existe (#70).

### Alterado
- `wt new <nº>` sem `--type` lê o título da issue pelo `forge` e usa o tipo do Conventional Commit (`chore(x): …` → `chore/<nº>`). Sem forge, sem rede ou com título sem tipo conhecido, cai em `feat` com aviso. `--type` e `tipo/issue` continuam valendo (#139).
- `gates`: com `architecture` em `warn` e achados, a linha do gate e o resumo mostram a contagem (`✓ architecture (77 aviso(s))`) e o caminho do `layers` com a lista completa. O `--json` traz `notices` e o fim da saída em `tail`. O gate segue verde (#133).
- `/flow:merge` acompanha o workflow de release do commit de merge com `forge ci wait --ref <merge> --workflow <release.yml>` e confere a release com `forge release view`, sem `gh run` nem `gh release` (#70).

### Corrigido
- `layout-fora-do-template` (gate `architecture.next`) não acusa mais limite de elemento interno em unidade relativa a ele (`max-w-[85%]`, `max-w-[60ch]`). Largura fixa (`max-w-[1150px]`, `rem`, `calc`), `max-w-screen-*` e `<main>` continuam acusados. A referência do `stack:nextjs` §5, o grep manual da §10 e o checklist do `/flow:review` dizem o mesmo (#134).

**Adoção em projeto existente:** atualize os plugins. Quem deixou `architecture.next` em `warn` por causa de `max-w-[N%]` ou `max-w-[Nch]` pode rodar `gates --only architecture` de novo e considerar subir para `error`. Quem acompanha a release com `gh run watch` pode trocar pelo `forge ci wait --ref <merge> --workflow <release.yml>`.

## [flow 0.29.1] — 2026-11-03

### Corrigido
- `forge pr merge` diz no stdout o que aconteceu com a branch remota. Com a remoção recusada (proxy das sessões na nuvem, permissão) ou com branch de fork, sai `PR #N mesclado em <base>; branch remota <b> mantida (<motivo>)`, com exit 0, porque o merge saiu. Antes dizia "branch remota apagada" e só avisava em stderr. Apagada, ou já apagada pelo GitHub (422), a mensagem segue a mesma. O `/flow:merge` repassa o motivo no relato (#151).

## [flow 0.29.0] — 2026-11-03

Achados do harness registrados a partir dos projetos consumidores (#143): o problema do harness que o agente contorna no meio de uma tarefa vira issue no harness, com revisão humana, e a correção volta ao projeto. Decisão no [ADR 0006](docs/adr/0006-achados-dos-projetos-viram-issue-no-harness.md); ciclo em [docs/feedback.md](docs/feedback.md).

### Adicionado
- `forge issue create|view|list|comment --repo owner/repo`: issue em outro repo, sem o board nem o assignee do projeto (só `--assignee` explícito). `--repo` em outro verbo falha com exit 2 (#144).
- `forge issue create --label L1,L2` e `forge issue list --search T` (título ou corpo, filtro no cliente) (#144).
- `forge harness-repo [--plugin flow]`: repo do harness pelo marketplace que publica o plugin no `.claude/settings.json` (o `settings.local.json` sobrepõe; fork e overlay mudam o destino). Sem marketplace, ou em host diferente do remote, erro com a correção (#144).
- Guard: `forge issue create|comment` em repo diferente do atual, ou com `--repo` dinâmico, pede confirmação (também no modo sandbox). O `forge` chamado por `pm exec`, `npx` ou `bunx` passa a ser reconhecido, inclusive no merge (#144).
- Skill `flow:harness-feedback`: causa no harness → contornar sem burlar gates nem editar o plugin instalado, registrar e seguir; bloqueante sem contorno: parar e perguntar. Evals de disparo `harness-feedback-01..06` (#145).
- `scripts/findings.mjs` (`add`, `list [--md]`, `link`, `clear`): registro em `.harness/.findings.jsonl`, fora do git, com as versões dos plugins, a issue do projeto e o marcador `harness-workaround: pending:<id>`, preenchido como `<repo>#<nº>` no `link` (#145).
- Command `/flow:harness-report`: OK único no chat, duplicata vira "+1 <projeto>, versões", issue `from-project` com Problema / Causa / Proposta / Critérios de aceite e origem (#145).
- `/flow:pr`: seção "Achados do harness (N)" no corpo; com usuário presente, o `harness-report` roda antes do push. Sem usuário (épico autônomo), só a seção, sem nada em outro repo (#145).
- Hook `session`: avisa plugin atualizado desde a última sessão e contorno `harness-workaround:` cuja issue fechou, com `arquivo:linha`. Estado em `${XDG_CACHE_HOME:-~/.cache}/agent-harness/`; até 8 s no total, calado sem rede (#146).
- Bloco do `AGENTS.md`: "Problema do harness: contorne, registre e siga; não edite o plugin instalado" (#147).

### Alterado
- `harness sync` também acrescenta ao `.gitignore` as linhas que faltam (antes só o `init`), entre elas `.harness/.findings.jsonl` (#145).

**Adoção em projeto existente:** atualize os plugins e rode `harness sync --yes`: ele põe `.harness/.findings.jsonl` no `.gitignore` e a linha nova no bloco do `AGENTS.md`. Confira que o `.claude/settings.json` declara o marketplace do harness (`forge harness-repo` deve imprimir o repo). No repo do harness, crie a label `from-project` e faça a triagem conforme `docs/feedback.md`.

## [flow 0.28.3] — 2026-11-03

### Corrigido
- `forge` fala com o GitHub só pela API REST (`gh api repos/…`): issue (create, list, close, comment), PR (create, view, list, merge, close, comment), `info` e `ci status`/`wait` (check runs e status do commit, mais os runs do Actions para o nome do workflow, sem o `statusCheckRollup`). Assim funciona onde o GraphQL é recusado, como nas sessões na nuvem do Claude Code. A saída em texto e em `--json` é a mesma (#148).
- Sem GraphQL, o board (Projects v2) é pulado com aviso, sem falhar a criação da issue ou do PR, e o `forge branch-link` diz `ignorado`, com a branch só no git (#148).

### Alterado
- `forge pr merge` apaga só a branch remota (antes o `gh` apagava também a local). A local continua no passo de limpeza do `/flow:merge` (#148).
- `forge pr create` aplica o assignee depois de criar o PR; se falhar, só avisa. No `forge issue create`, assignee que a REST descarta (sem acesso ao repo) vira aviso, e não mais erro (#148).
- `forge pr view` aceita também `#N` e a URL do PR. Pela branch, só acha PR do próprio repo, não de fork (#148).
- `forge issue close --comment` e `pr close --comment` são duas chamadas: o comentário vai antes de fechar (#148).

## [flow 0.28.2, stack 0.15.1] — 2026-11-01

### Alterado
- `stack:nextjs`: a view chama o hook de view-model por padrão. Organismo pode chamar o hook `use-*` da interação que é dele, nunca `get-*`; átomo e molécula só por props. A regra `next-features` diz o mesmo (#135).

### Adicionado
- `architecture.next`: regra `componente-importa-view-model`. É sinal: com `mode: "error"`, fica em `warn`, salvo se `rules` disser outra coisa (#135).

**Adoção em projeto existente:** atualize `.claude/rules/next-features.md` com o texto novo. A regra nova só avisa. Em cada aviso, mova a chamada para a view ou passe o componente para `organisms/`. Depois, se quiser, ponha `componente-importa-view-model` em `error` em `rules`.

## [flow 0.28.1, sdd 0.5.1] — 2026-10-31

### Corrigido
- `gates`: gate `warnOnly` morto por sinal reprova. Antes virava exit 1 e passava como aviso (#131).
- `sdd:evaluate`: o relatório traz o aviso do modelo também com dependências `não determinado` (#131).

## [stack 0.15.1, infra 0.1.2] — 2026-10-31

### Alterado
- `stack:nestjs` e `stack:scaffold`: em modo sync, a spec de `route-order` vem com `.txt`, que sai ao copiar para o projeto (#20).
- `infra:review` não cita o nome de campo do Claude Code ao delegar ao `infra-reviewer` (#20).

## [CLI] — 2026-10-31 (lacunas do sync)

### Corrigido
- `harness sync` copia `templates` de cada plugin para `.harness/plugins/<plugin>/templates` e traduz as referências das skills, que antes ficavam quebradas. Template de teste e o `biome.json` levam `.txt`: o runner do projeto executaria a spec, e um segundo `biome.json` de raiz faria o `biome check .` abortar (#20).
- `harness sync` e `harness doctor`, em modo sync, imprimem nas convenções os nomes de skill da cópia (`/gates`, `nextjs`). As regras de arquitetura mostram `flow 0.32.0`, versão em que chegaram nesta linha (#20).

## [flow 0.32.1] — 2026-10-31

### Corrigido
- `forge resume` termina dizendo que o estado é para consulta e que o próximo passo do diário não é um pedido, e vale o que o dono pediu na sessão: um modelo seguiu o diário até o PR sem ninguém pedir (#22).

## [CLI] — 2026-10-31 (ciclo do piloto no OpenCode)

### Adicionado
- `harness sync` gera `.opencode/commands/<nome>.md`: `/flow-review`, `/pr` e os demais commands existem no OpenCode (#22).

### Corrigido
- Plugin do guard no OpenCode: ferramenta que só carrega texto (`subagent`, `skill`, `question`, `webfetch`, `websearch`) não é bloqueada por citar um caminho, o que travava o `code-reviewer` no prompt com `.harness/review.md`. Ferramenta desconhecida continua bloqueada (#22).
- O plugin do guard e `docs/sync.md` mandam rodar fora do OpenCode o que precisa de confirmação: no 2.0.31, `!comando` chega ao modelo como mensagem (#22).

## [flow 0.32.0, sdd 0.6.0] — 2026-10-31

### Alterado
- Paridade com o `agent-harness` em `549ee17` (#19): vêm de lá as melhorias de 31/10 registradas abaixo, com `stack` 0.15.0 e `monorepo` 0.4.2. As versões `flow` 0.26.1 a 0.28.0 e `sdd` 0.4.0 a 0.5.0 das entradas de 31/10 são as daquela linha; as duas linhas se juntam aqui.
- `gates` por SHA: gate `warnOnly` com exit 1 fica gravado com `warned` e conta como verde, aparecendo como `(aviso)` no `forge resume`, no `harness doctor` e na pré-checagem do `forge pr create`. Qualquer outro exit, ou morte por sinal do processo do gate, reprova e deixa o estado vermelho (#19).
- `monorepo:biome`: o `dup:check` de exemplo ignora `.claude`, `.opencode` e `.harness`, cópias que o sync gera (#19).
- `sdd` evaluator: o aviso do relatório também vale com `não determinado` (#19).

## [flow 0.28.0, monorepo 0.4.2] — 2026-10-31

### Adicionado
- `gates` reconhece o script opcional `dup:check` como gate `duplication`, depois de `architecture`. Sem o script, o gate não aparece nem como pulado (#117).
- `gates.duplication.mode` no `.harness/config.json`: `warn` (padrão) mostra `⚠` e a saída no exit 1 sem reprovar e fica fora do CI gerado, e qualquer outro exit reprova; `error` reprova e entra no CI; `off` desliga (#117).
- `monorepo:biome` → `references/config.md`: `jscpd` com `--min-tokens 60`, baseline para acusar só clones novos, `--threshold` como alternativa e o que ignorar (#117).

**Adoção em projeto existente:** é opcional. Quem já tem um script `dup:check` ganha o gate em `warn`; `off` desliga. Para adotar, instale o `jscpd` como devDependency, crie `dup:check` e `dup:baseline`, rode `dup:baseline` e versione `.jscpd-baseline.json`. Comece em `warn`. Ao passar para `error`, regenere o CI com `harness ci`.

## [CLI] — 2026-10-31 (convenções no doctor e no sync)

### Adicionado
- `harness doctor` lista as regras canônicas com checagem barata que o projeto não adota: níveis e complexidade no Biome, limites no ESLint, `components/templates`, referência do Next com níveis e `architecture.nest`/`.next` ligados. É só aviso (#115).
- `harness sync` termina com a mesma lista. `conventions.ignore` no `.harness/config.json` cala o que não se aplica (#115).
- O `sync` lista todas as regras não adotadas, não só as novas desde a versão anterior: o projeto não guarda essa versão. Limites da checagem em `docs/adoption.md` (#115).

## [sdd 0.5.0] — 2026-10-31

### Adicionado
- `sdd:spec`: spec que contraria o PRD, o contexto ou um ADR propõe o ADR e a edição da fonte na mesma entrega (#120).
- `sdd:prd`: a entrevista pergunta por dado pessoal sensível ou regulado, e o PRD ganha a subseção "Dados sensíveis", com requisitos `RNF-D..` (#120).
- `sdd:evaluate`: o relatório informa no cabeçalho as dependências externas simuladas (#120).

## [flow 0.27.1] — 2026-10-31

### Alterado
- `/flow:review`: cobra ADR e edição da fonte quando o spec contraria o PRD, o contexto ou um ADR (#120).

## [stack 0.15.0] — 2026-10-31

### Adicionado
- `stack:nestjs` e `stack:nextjs`: `references/error-tracking.md` com o SDK do Sentry para qualquer servidor compatível, no-op sem DSN, captura só de 5xx e exceção não tratada, sem PII, `scrubEvent` com teste e sourcemaps desligados (#119).

## [monorepo 0.4.1] — 2026-10-31

### Alterado
- `monorepo:deploy`: variáveis do rastreio de erros no servidor e no build (#119).

## [monorepo 0.4.0] — 2026-10-31

### Adicionado
- `monorepo:workspace` §1: o que entra e o que não entra no pacote compartilhado, com o critério de mudança (#118).

### Alterado
- `monorepo:contracts`: a regra de dependências aceita recurso da plataforma, como `Intl`; validação pura entra pelo `.refine`; `code` no schema de erro quando há catálogo (#118).

## [flow 0.27.0] — 2026-10-31

### Adicionado
- Gate `architecture`: regras de estrutura do Nest (`architecture.nest`: um handler por controller, `@<X>Docs()`, só `execute()` público, service sem select/builder/sql, where com regra no repository) e do Next (`architecture.next`: view sem valor de `repository/`, feature sem `view/` ou `view-model/` de outra, elemento nativo fora de `components/ui`, `<main>` e `max-w-*` fora de `components/templates`, `components/` sem níveis), cada uma com `off`, `warn` ou `error` (#114).

**Adoção em projeto existente:** ligue `architecture.nest` e `architecture.next` com `mode: "warn"`, corrija e suba por regra em `rules`.

### Alterado
- `layers --json` devolve `{ ok, findings }`, sem `mode` (#114).
- `layers` não cai com symlink quebrado e deixa de varrer `*.stories.*` e pastas com ponto (#114).

## [stack 0.14.1] — 2026-10-31

### Alterado
- `stack:nestjs` e `stack:nextjs` §10 apontam para o gate `architecture` (#114).

## [monorepo 0.3.0] — 2026-10-31

### Adicionado
- `biome.json` canônico: `noExcessiveCognitiveComplexity` (15) e `noExcessiveLinesPerFunction` (60, sem linhas em branco) em `error`, desligadas em testes e em `components/ui/**`. `monorepo:biome` explica a regra de exceção e a adoção por `warn` em projeto existente (#122).

**Adoção em projeto existente:** copie as duas regras para o `biome.json` em `warn`, corrija e suba para `error`.

## [stack 0.14.0] — 2026-10-31

### Adicionado
- `next-layers.mjs`: `nextLimits()` com `complexity`, `max-depth` e `max-lines-per-function` para projeto com ESLint (#122).

**Adoção em projeto existente:** `nextLimits({ level: "warn" })`, corrija e suba para `error`.

## [stack 0.13.0] — 2026-10-31

### Adicionado
- `stack:nestjs` e `stack:nextjs`: responsabilidade única com limiares de alerta (service ~300 linhas ou 8 dependências; view ~250 linhas) e regra de três com o lugar de centralizar por camada (#116).
- `stack:nextjs` §3: repository que devolve resultado usa um helper do `lib/api` (#116).

## [flow 0.26.2] — 2026-10-31

### Alterado
- `/flow:review`: checklist com os limiares de responsabilidade única e a regra de três do Nest e do Next (#116).

## [stack 0.12.0] — 2026-10-31

### Alterado
- `stack:scaffold`: referência Next sem níveis atômicos, ou com `<main>` e largura fora de `components/templates`, e sem ADR faz parar e perguntar; o padrão é gerar por nível. `<main>` ou largura fora do template fazem parar mesmo com ADR (#113).

**Adoção em projeto existente:** migre a feature de `stack.reference` para os níveis atômicos, ou registre a variante "pastas por área" em ADR.

## [sdd 0.4.0] — 2026-10-31

### Alterado
- `sdd:spec`: o plan.md de feature de front lista os componentes por nível e o template de página; a skill vence a referência também nos níveis atômicos do Next (#113).
- `sdd:implement`: componente usado por duas features ou padrão repetido (regra de três) sobe para `components/` (#113).

## [flow 0.26.1] — 2026-10-31

### Alterado
- `/flow:review`: componente de duas features que não subiu para `components/`, ou padrão repetido três vezes que não virou componente, passa a ser aviso (#113).

## [sdd 0.3.3] — 2026-10-30

### Alterado
- `implement`, `loop` e `spec` indicam `forge start <issue> --type feat --worktree` no lugar do `wt new`, que não liga a branch à issue nem publica. O `implement` não pede mais o `push -u` no primeiro commit, porque o `forge start` já publica (#3).

## [CLI] — 2026-10-30 (plugin do OpenCode na API v2)

### Corrigido
- `.opencode/plugins/harness-guard.js` usa a API v2 (`export default { id, setup }`, `ctx.tool.hook`, `ctx.shell.hook`). Na API v1, o OpenCode 2.0.31 recusava o arquivo, e o guard e o PATH não valiam. A ferramenta de shell é reconhecida pelo `command`, e a raiz do repo sai do caminho do plugin, não do `cwd` do processo (#17).

## [flow 0.31.0] — 2026-10-30

### Adicionado
- `forge start` distingue "a branch não existe" de falha de rede (#15).
- `forge resume [--json]`: o mesmo estado do `harness resume`, a partir de um CLI que está na cópia do repo. Não usa rede nem `gh`. O bloco do `AGENTS.md` passa a indicar esse comando (#15).

## [CLI] — 2026-10-30 (ajustes do piloto no sync, 2)

### Corrigido
- O sync mantém os caminhos gerados no `.prettierignore` (com Prettier no projeto) e avisa com Biome. Formatar a cópia faria o doctor acusar edição (#15).
- `.cursor/rules/agents-canonical.mdc` no modo sync não cita plugins nem `harness install-bin` (#15).
- O bloco do `AGENTS.md` no modo sync cita o repo de onde o harness veio, pelo `repository` do `package.json` dele, para o resultado não variar entre clones (#15).
- Numa branch sem a cópia do harness, os git hooks avisam e deixam passar, em vez de travar todo commit e push. Sem o `flow` em `distribution.plugins`, usam o clone do harness (#15).
- Nomes reservados incluem `loop` e `debug`, e qualquer arquivo de config do Prettier conta para o `.prettierignore` (#15).

### Adicionado
- `harness` na pasta `bin` da cópia: repassa o `resume` e recusa o resto, para uma sessão de agente não cair num CLI global de outra versão (#15).

## [flow 0.30.1] — 2026-10-30

### Corrigido
- `forge start` liga a branch à issue de novo. O `gh issue develop` só liga criando a branch, então ele roda antes, e a branch local parte da remota que ele criou. Branch que já existia no remoto continua dela, com aviso (#13).
- `renderHook` aceita o script relativo à raiz do checkout, para os git hooks do modo sync (#13).

## [CLI] — 2026-10-30 (ajustes do piloto no sync)

### Corrigido
- No modo sync, os git hooks apontam para a cópia versionada (`.harness/plugins/flow/scripts/githook.mjs`), e não para o clone do harness na máquina. O `harness doctor` confere esse formato (#13).
- Skill com nome de comando nativo do Claude Code (`review`, `security`…) ganha o prefixo do plugin (#13).
- O `.gitignore` recebe as linhas novas no bloco `# agent-harness` que já existe, sem um segundo cabeçalho (#13).

## [flow 0.30.0] — 2026-10-30

### Alterado
- O guard pede confirmação para editar, ou escrever pelo shell, o próprio guard e as permissões das ferramentas: `.opencode/plugins/`, `opencode.json`, os scripts vendorizados em `.harness/plugins/`, o `.harness/manifest.json`, o `.harness/config.json` e o `.claude/settings*.json`. No OpenCode, onde o plugin não pergunta, isso bloqueia. A autonomia também não aprova sozinha esses caminhos (#5).

## [CLI] — 2026-10-30 (distribuição por sync)

### Adicionado
- `distribution.mode: "sync"` no `.harness/config.json`: o `harness init`/`sync` materializa no repo os CLIs (`.harness/plugins/`), skills e commands como skills (`.claude/skills/`), agents para Claude Code e OpenCode, hooks no `.claude/settings.json`, o guard do OpenCode (`.opencode/plugins/harness-guard.js`) e as regras de bash do `opencode.json`. Tira o marketplace e os `enabledPlugins` do harness (#5, [docs/sync.md](docs/sync.md)).
- `.harness/manifest.json` com o hash de cada arquivo gerado. O sync nunca sobrescreve arquivo do projeto nem arquivo gerado e editado à mão, e só apaga o que ele mesmo gerou. O `harness doctor` acusa cópia editada ou desatualizada (#5).

### Alterado
- `formatter`, `describeSource` e `mergeSettings` foram para `cli/lib/settings.mjs` (#5).

## [flow 0.29.0] — 2026-10-30

### Adicionado
- `forge start N --type T [--worktree|--hotfix|--epic E]`: confere se a issue existe e está aberta, busca a base no remoto, cria a branch pelo `branches.pattern` (ou o worktree com `wt new`), liga à issue e publica (#3).
- Pré-checagem no `forge pr create` para a branch atual: recusa sem `gates` verde no SHA, com a branch fora do remoto ou atrás da base, com título fora de Conventional Commits ou sem `Closes #<issue>`. O `--skip-checks "motivo"` grava o motivo na descrição e, no Claude Code, pede confirmação (#3).
- `forge pr finish N [--close-body]`: pós-merge que volta à base, remove worktree e branch, fecha as issues pelas regras de `source` e atualiza o PR de release aberto (#3).
- `forge release watch` e `forge release sync`: substituem o loop de `gh run` do `/flow:merge` e conferem a contagem `0 N` / `1 0` (#3).

### Alterado
- `/flow:start`, `/flow:pr`, `/flow:merge`, `/flow:epic` e `/flow:worktree` usam os comandos novos e ficam com o julgamento e a confirmação. O `/flow:merge` não chama mais `gh` direto (#3).

## [flow 0.28.0] — 2026-10-30

### Adicionado
- `harness resume [--json]`: monta o estado da tarefa para outro agente retomar. Junta branch e issue, commits desde a base, mudanças sem commit, último `gates` por SHA, a feature do `progress.json` do sdd e o fim do diário. Funciona sem diário e dentro de worktrees (#4).
- Diário por issue em `.harness/journal/<issue>.md` (fora do git): o bloco do `AGENTS.md` pede 2–3 linhas por passo, e o `harness init`/`sync` acrescenta `.harness/journal/` ao `.gitignore` (#4).
- O hook SessionStart injeta o `harness resume` numa branch de issue. O `/flow:pr` leva as decisões do diário para a seção `## Notas` do PR (#4).

## [flow 0.27.0] — 2026-10-30

### Adicionado
- `gates` grava o resultado em `.harness/state/last-gates.json` (SHA do HEAD, árvore suja, passos, data). O verde vale só para aquele SHA, com a árvore limpa e a seleção padrão (#2).
- Git hooks `pre-push` (recusa push e remoção da produção e da integração) e `commit-msg` (Conventional Commits com os escopos de `.harness/scopes.md`), instalados pelo `harness init`/`sync --yes`. Hook preexistente do projeto vira `<hook>.pre-harness` e continua rodando. Com `core.hooksPath` (husky, pasta global), o harness não instala e o doctor avisa. O `pre-push` vale só para o remote da config (#2).
- `harness doctor` confere os git hooks e mostra o estado do `gates` no HEAD (#2).

### Alterado
- `harness sync` também acrescenta ao `.gitignore` as linhas do harness (agora com `.harness/state/`), e não só o `init` (#2).

## [flow 0.26.0] — 2026-10-28

### Adicionado
- `wt stop <issue|caminho>`: encerra, a partir do checkout principal, o dev de outro worktree (o que um subagente esqueceu), sem `kill` por PID (#110).
- `wt stop` e `wt ls` avisam quando um dev dentro do worktree ouve uma porta base do checkout principal: ele subiu sem o env do worktree (#110).
- `wt new` avisa com menos de 4 GiB de memória disponível (#110).

### Alterado
- `wt stop` manda SIGKILL a quem continua vivo 5 s depois do SIGTERM (o `turbo run dev` às vezes ignora o TERM) e informa os processos em `killed` (#110).
- `/flow:epic` encerra o dev de cada sub-issue com `wt stop <nº-sub>`. O `flow:debug` explica a saída 143/137 por falta de memória (earlyoom/OOM) (#110).

## [sdd 0.3.2] — 2026-10-28

### Alterado
- `/sdd:loop --by-phase` encerra o dev de cada fase com `wt stop <sub>`. A onda orienta limitar as stacks no ar pela memória livre (#110).
- `/sdd:implement` sobe o app com `pm run dev` na raiz do worktree, confere a porta do `wt env` e grava log e PID com o nome do worktree. O evaluator grava o log com o `run_id` (#110).

## [stack 0.11.1] — 2026-10-28

### Alterado
- `stack:nextjs`: `agentRules` do Next ≥ 16.3 (o `next dev` reescreve o bloco do `AGENTS.md`): commitar o bloco ou desligar com `agentRules: false` (#110).

## [flow 0.25.0] — 2026-10-28

### Adicionado
- Modo sandbox do guard para máquina isolada (VM, notebook ou servidor dedicado), ligado só pelo ambiente: `HARNESS_AUTONOMY=sandbox`. O guard aprova o que só afeta a máquina, como `rm -r` fora do projeto, `pkill`, volumes, `migrate reset` e `sudo`. Continuam com o comportamento de sempre:
  - os `deny`;
  - push forçado, merge sem OK e token;
  - a edição da config do harness e das permissões.

  O que pode alcançar o GitHub sem o guard reconhecer pede OK (#107).
- Nos dois modos, merge ou escrita de ref pela API do GitHub por fora do `forge` pede OK: `gh api …/pulls/N/merge` (qualquer método), GraphQL `mergePullRequest`, `/git/refs` e `/contents` (#107).
- `harness doctor` avisa quando a integração ou a produção estão sem proteção no GitHub, e explica quando o motivo é repo privado em conta Free. O `forge` ganha `branchProtection`. O guia `docs/github-rulesets.md` cobre conta Free com repo privado (sem proteção no servidor), rulesets no Pro, Team ou repo público, conta bot e token (#108).

### Alterado
- Busca dentro de `.env` passa a contar como exposição de segredo também no modo sandbox (#107).

## [flow 0.24.0] — 2026-10-28

### Adicionado
- `forge pr merge N --base B`: só mescla se a base do PR for B; senão falha sem mesclar (#105).

### Alterado
- Autonomia: o scratchpad do Claude Code (`/tmp/claude-<uid>/<projeto>/<sessão>/scratchpad`) conta como temporário liberado; `tasks/` e o resto de `claude-*` continuam fora. `node` com um script do próprio harness (`<plugin>/scripts/*.mjs`, como o `contract-check`) é aprovado mesmo fora do workspace, e `contract-check` entra na allowlist (#105).
- Merge de sub-PR de épico com `forge pr merge N --base epic/<nº>` não pede OK com `merge.approval = "all"`: o `forge` garante a base. O PR final `epic → integração` continua pedindo. `/flow:epic` e `/flow:merge` documentam o `--base` (#105).

## [sdd 0.3.1] — 2026-10-28

### Alterado
- `/sdd:spec` gera os rascunhos em `docs/features/.<id>-<slug>.draft/`, dentro do workspace, em vez de `mktemp`. Assim criar, validar, mover e apagar não pedem confirmação (#105).
- `/sdd:loop --by-phase` mescla as sub-PRs na epic com `forge pr merge --base`, sem um prompt por fase (#105).

## [sdd 0.3.0] — 2026-10-28

### Adicionado
- CLI `contract-check <pasta>` (`scripts/contract-check.mjs`; no terminal, `harness install-bin` instala o atalho): confere `contract.md` e `plan.md` sem interpretar o texto, com arquivo e linha de cada achado. Erro em estrutura, superfície sem **Verificação:**, ID fora do formato, ID duplicado, item sem Dado, Quando, Então ou Verificar, Então com mais de 10 linhas, critério sem cobertura, item inexistente citado no manifest, no "Usado por" ou no plano, e declaração órfã. Também é erro a linha do manifest sem AC reconhecível. Aviso em Então com mais de 5 linhas, item fora do manifest ou de qualquer fase, `plan.md` ausente ou sem fase, fase acima de ~30 arquivos e arquivo citado num item sem declaração nos Pré-requisitos. Apelido de conta usado sem declaração continua conferido à mão. Aceita várias pastas (as sem contrato são puladas com aviso; nenhuma com contrato sai com 2), `--json` e `--strict` (#100).

### Alterado
- `/sdd:spec` gera os três arquivos numa pasta temporária e só grava se o `contract-check` passar. `/sdd:implement`, `/sdd:evaluate` e o agente `evaluator` (que recebe o caminho do script em `contract_check`) rodam o script antes de começar e param com contrato malformado; erro só no `plan.md` não impede a avaliação (#100).
- `harness install-bin` instala também o atalho `contract-check` (#100).

## [sdd 0.2.0] — 2026-10-28

### Adicionado
- `/sdd:spec`: orçamento de até ~30 arquivos por fase no `plan.md` (fase de API grande se divide por grupo de rotas) e "Arquivos de registro" por fase. Com OK, fatia a feature em uma sub-issue por fase, ligada à issue da feature (`forge issue create --parent`), e grava `phases` no `progress.json` (#98).
- `/sdd:implement --phase N`: executa só a fase N e para com `phase-done` (#98).
- `/sdd:loop --by-phase`: uma sub-PR por fase para `epic/<issue>`, com review do `code-reviewer` e correção antes da próxima fase; o contrato é avaliado uma vez, na epic, e sai um PR final para a integração. Novos status `phase-failed` e `review-blocked`; rodar de novo retoma pela fase parada (#98).

### Alterado
- `/sdd:implement`: o código de saída do `gates` é lido sem pipe na frente (#98).

## [flow 0.23.0] — 2026-10-28

### Adicionado
- `forge issue create --parent N`: liga a issue criada como sub-issue de N (API de sub-issues do GitHub). Se o vínculo falhar, a issue fica criada e só sai um aviso (#98).

### Alterado
- `/flow:epic` remete ao `/sdd:loop --by-phase` quando as sub-issues são fases de uma spec (#98).

## [stack 0.11.0] — 2026-10-28

### Adicionado
- `stack:nestjs` → `references/registry-files.md`: como dividir seed de dev, contas de dev, catálogo de erros, schema do Prisma e módulo raiz por feature ou domínio, para branches paralelas não conflitarem (#98).
- `stack:nestjs`: `P2002` distinguido pelo campo violado e supertest com servidor ouvindo para requisições simultâneas (#98).

## [flow 0.22.0] — 2026-10-28

### Adicionado
- Autonomia no workspace: o hook `guard` aprova (`allow`) Bash, Read, Edit, Write, Glob e Grep que ficam inteiros dentro do checkout principal, dos worktrees (`git worktree list`), dos temporários e de `autonomy.roots`, sem prompt. `rm -r`, `branch -D`, e `reset --hard`/`clean -f` com a árvore limpa deixam de perguntar dentro dele. A aprovação é por allowlist de comandos (`lib/autonomy.mjs`); o que fica fora dela ou o guard não consegue conferir (shell sem `-c`, `node -e`, `xargs`, rede para fora de localhost, `.env`, `.harness/config.json`, `.claude/settings*.json`, `.git/`) segue no prompt normal. Push protegido, `--no-verify`, merge sem OK, `pkill`, banco, volumes e `.env` continuam como antes (#96).
- Config `autonomy: { enabled, roots }` (padrão ligado; `enabled: false` volta ao comportamento anterior).

### Alterado
- `/flow:commit` e `/flow:pr`: `/flow:epic` também conta como fluxo autorizado, sem OK a cada commit e PR (#96).
- `/flow:worktree`: recomenda abrir a sessão já no worktree, para evitar a confirmação nativa do `EnterWorktree`.

## [stack 0.10.0] — 2026-10-23

### Adicionado
- Skill `stack:test-guide`: gera ou atualiza o `.harness/testing.md` do projeto a partir do código real — runner e comandos, onde ficam os testes, o que testar por tipo de artefato, montagem, mocks e fixtures, sistemas externos e armadilhas, cada padrão com o caminho de um exemplo. Não escreve teste (#88).
- `stack:nestjs`: anti-gatilho para o `test-guide`.

## [flow 0.21.2] — 2026-10-23

### Alterado
- `/flow:review`: com `.harness/testing.md`, teste que foge do padrão dele ou artefato sem o teste que ele exige é Aviso (#88).

## [sdd 0.1.6] — 2026-10-23

### Alterado
- `sdd:implement` lê o `.harness/testing.md` para escrever o teste primeiro no padrão do projeto (#88).

## [flow 0.21.1] — 2026-10-23

### Corrigido
- Gate `architecture`: `service-importa-select-builder` e `select-com-ciclo` só tratam como builder da camada de dados o `<entidade>-prisma.builder` e o `<entidade>-drizzle.builder`. Antes, qualquer `*.builder` (ex.: `notification-message.builder`, um builder de mensagem) virava aviso (#90).

## [stack 0.9.1] — 2026-10-23

### Alterado
- `stack:nestjs` (`references/architecture.md` §11): o builder do Drizzle se chama `<entidade>-drizzle.builder.ts` (#90).

## [CLI] — 2026-10-23 (config validado pelo schema)

### Adicionado
- `harness doctor` valida o `.harness/config.json` contra o `templates/harness/config.schema.json` e lista cada erro com o caminho (`$.branches.integracao: chave não prevista no schema`). Antes, chave com erro de digitação ou tipo errado passava em silêncio e as CLIs caíam no padrão (#87).
- `cli/lib/schema.mjs`: validador mínimo de JSON Schema, sem dependências. Palavra-chave que ele não conhece lança erro, para o schema não ganhar regra que ninguém confere.

## [flow 0.21.0] — 2026-10-23

### Adicionado
- Skill `flow:debug`: depuração sistemática — reproduzir com um comando determinístico, coletar evidência (`git bisect`, o que mudou, exemplo que funciona), rastrear o valor errado até a causa raiz, uma hipótese por vez e teste de regressão visto falhando antes da correção. Para após três correções sem sucesso e trata teste instável com espera por condição, não com retry (#84).
- `/flow:review`, seção "Ao receber os achados": cada achado (do review, do `code-reviewer` ou de comentário de PR) é conferido no código antes de aplicar; falso positivo é descartado com evidência, e o que depende de decisão vai ao usuário (#84).

### Alterado
- `flow:pr-watch`: falha da branch com causa não óbvia passa pelo `flow:debug`; comentário de review no PR é conferido contra o código antes de aplicar (#84).

## [sdd 0.1.5] — 2026-10-23

### Alterado
- `sdd:implement`: teste primeiro em cada fase — o teste do item do contrato é escrito e visto falhando pelo motivo esperado antes do código (#84).
- `sdd:fix`: causa que o relatório não explica passa pelo `flow:debug`, em vez de correção por tentativa (#84).

## [stack 0.9.0] — 2026-10-22

### Adicionado
- `stack:nextjs` (`references/architecture.md` §5, "Design atômico e layout"): onde fica cada nível, com pasta por nível em `components/{atoms,molecules,organisms,templates}` e `features/<f>/components/{atoms,molecules,organisms}`, e átomos do shadcn em `components/ui` (#81).
  - Dependência só para baixo. Template não importa organismo: recebe por `children` ou slots.
  - Templates `PageTemplate` (`width` nomeado), `ReadingTemplate` e `AppShell`. A view monta a página por um template, sem `<main>`, container nem `h1` próprios.
  - Larguras como tokens no `@theme` (`--container-site`, `content`, `reading`, `form`, `narrow`): só template e shell aplicam container. A escala e a regra são o padrão; os nomes são sugestão.
- `templates/eslint/next-layers.mjs`: blocos por nível do design atômico, com padrões ancorados na pasta de componentes (`**/components/<nível>`, `../<nível>`): pegam o import por alias e o relativo, sem casar `@/lib/email/templates` e `components/` proibido de importar `features/`. Verificado com ESLint 10.
- `stack:scaffold`: a view gerada usa o template do projeto e os componentes vão para a pasta do nível.
- Perfil `next`: a nota de arquitetura do `AGENTS.md` cita o design atômico.

### Migração
- Projeto que recopiar o `next-layers.mjs` pode ganhar erros de lint novos: componente compartilhado que importa `features/` e nível importando o de cima. Projeto com pastas por área (`components/<área>`) registra a variante em ADR ou migra uma pasta por PR.

## [flow 0.20.1] — 2026-10-22

### Alterado
- `/flow:review`, checklist "Next.js, UI (shadcn)": avisos para container ou `h1` de página fora do template, `max-w-[…]` arbitrário em vez de token e componente no nível errado (#81).

## [monorepo 0.2.2] — 2026-10-22

### Alterado
- `monorepo:biome` (`references/layers.md`): fronteiras dos níveis do design atômico com `noRestrictedImports`, verificadas no Biome 2.5 (#81).

## [monorepo 0.2.1] — 2026-10-21

### Alterado
- `monorepo:deploy` (`references/ci.md`): todos os jobs do workflow por app (`quality`, `gates`, `deploy`) em `${{ vars.CI_RUNNER || 'ubuntu-latest' }}`, com o cache do `setup-node` desligado no self-hosted, como o `harness ci`. Antes, tudo no `ubuntu-latest` gastava a cota do Actions em repo privado (#76).

## [flow 0.20.0] — 2026-10-21

### Adicionado
- `forge ci wait`/`status`: quando a CI falha ou não aparece, diagnostica falhas de infraestrutura e marca o check com `cause` (#77):
  - `billing`: job recusado por cota ou limite de gasto do Actions (anotação "recent account payments have failed or your spending limit needs to be increased");
  - `startup_failure`: workflow que nem começou (YAML inválido, reusable workflow de repo privado chamado por repo público). Sem job, ele não aparece nos checks do PR: entra pelos runs do commit.
- `forge ci wait` sai com **4** quando todas as falhas são de infraestrutura (job irmão `cancelled` não impede).
- `flow:pr-watch`: no exit 4, reporta causa e ação ao usuário e para, sem commit nem `rerun`.

## [CLI] — 2026-10-21 (Docker no runner self-hosted)

### Alterado
- `harness ci`: o job `test` (com `ci.services`) roda em `${{ vars.CI_RUNNER || 'ubuntu-latest' }}`, como `security` e `quality`, em vez de fixo no `ubuntu-latest`; o cache do `setup-node` segue a mesma regra do self-hosted (#75).
- `harness release`: os jobs `release`, `image` e `sync` também rodam no runner de `vars.CI_RUNNER`. O `sync` avisa (job verde) quando o runner não tem o `gh`, em vez de falhar.
- O runner self-hosted passa a precisar de Docker (`services:` e build da imagem). Docs, schema da config e comentários do YAML gerado trazem a regra nova.

### Migração
- Rode `harness ci --yes` e `harness release --yes` para regenerar. Sem a variável `CI_RUNNER`, nada muda. Com ela, o runner precisa de Docker se o repo tiver `ci.services` ou release com imagem; runner sem Docker: apague a variável ou troque de runner.

## [CLI] — 2026-10-21 (AGENTS.md por pasta)

### Adicionado
- `templates/AGENTS.project.md`: seção "Instruções por pasta" (uma linha por pasta com `AGENTS.md` próprio), regra no topo de que a raiz guarda só o transversal, e gotchas só os que valem em mais de uma pasta (#73).
- `templates/AGENTS.module.md` e `templates/CLAUDE.module.md`: o par de arquivos de uma pasta.
- Bloco gerenciado (`templates/AGENTS.block.md`): regra "Onde registrar conhecimento". Chega aos projetos pelo `harness sync`.
- `harness doctor`:
  - avisa quando o `AGENTS.md` da raiz passa de ~200 linhas ou ~15 KB;
  - dá erro para um `AGENTS.md` aninhado sem um `CLAUDE.md` irmão que importe um `AGENTS.md` (o dele, com `@AGENTS.md`, ou o de outra pasta para a qual ele aponta), porque sem isso o Claude Code não lê as regras da pasta;
  - avisa quando uma pasta com `AGENTS.md` falta na tabela da raiz.
- `harness agents-split <plano.json> [--yes]`: move itens do `AGENTS.md` da raiz para o `AGENTS.md` de cada pasta, sem reescrever. Cria o `CLAUDE.md` irmão e a linha no índice, e só grava se nenhuma linha se perder ou duplicar. `--verify <original>` faz só a conferência de uma divisão feita à mão.

### Migração
- Projeto com `AGENTS.md` grande segue `docs/adoption.md` → "AGENTS.md grande". Projeto com `AGENTS.md` aninhado sem `CLAUDE.md` irmão passa a ter erro no `doctor`: crie o `CLAUDE.md` com `@AGENTS.md`.

## [stack 0.8.0] — 2026-10-21

### Alterado
- `stack:scaffold`: todo módulo ou feature nova nasce com `AGENTS.md` (de `templates/instructions/AGENTS.module.md`) e `CLAUDE.md` (`@AGENTS.md`), e com a linha da pasta em "Instruções por pasta" na raiz (#73).
- `stack:nestjs` e `stack:nextjs` (`references/architecture.md`): exceções e decisões vão no `AGENTS.md` da API ou do app do front, não no da raiz.

## [monorepo 0.2.0] — 2026-10-21

### Alterado
- `monorepo:scaffold`: o módulo da API ganha o par `AGENTS.md` + `CLAUDE.md`. A feature do front ganha um `CLAUDE.md` que importa o `AGENTS.md` do módulo da API, e a raiz ganha uma linha no índice (#73).
- `monorepo:workspace`, `monorepo:biome` e `monorepo:contracts` dizem em qual `AGENTS.md` registrar: a raiz fica com o que é transversal (escopo dos pacotes, estrutura, contrato que vale para os dois apps), e o resto vai para o do app, do pacote ou da pasta que o override cobre.

## [flow 0.19.3] — 2026-10-21

### Alterado
- `/flow:review` e o agente `code-reviewer` leem também o `AGENTS.md` de cada pasta que o diff toca (#73).

## [CLI] — 2026-10-19 (JSON no formato do projeto)

### Corrigido
- `harness init`/`sync` (`.harness/config.json`, `.claude/settings.json`), `harness release` (`.releaserc.json`) e `harness deps` (`renovate.json`) gravam JSON como o Biome e o Prettier formatam (#71).
  - Objetos ficam expandidos; arrays que cabem na largura ficam numa linha.
  - Largura e indentação vêm do formatter do projeto: `biome.json(c)` (`json.formatter` vence `formatter`; o padrão do Biome é tab) ou Prettier (`.prettierrc` em JSON ou YAML simples, ou `package.json#prettier`). Sem formatter: 2 espaços e 80.
  - Matriz (array de arrays): o Prettier quebra e o Biome não; segue o formatter do projeto.
  - Antes, `JSON.stringify` quebrava `["@biomejs/biome"]` em três linhas e o `gates` falhava no format logo depois do `init`.

## [stack 0.7.0] — 2026-10-19

### Adicionado
- Modelos de imagem Docker de produção (#39):
  - `templates/docker/nest/`: `Dockerfile` base → builder → runner, Debian slim, tini como PID 1, usuário `nestjs` 1001, HEALTHCHECK com `node -e fetch` em `127.0.0.1`, só deps de produção; `entrypoint.sh` com `migrate deploy` e seed opcional (`RUN_SEEDS_ON_BOOT`); `.dockerignore`.
  - `templates/docker/next/`: `Dockerfile` standalone com estágio `dev` para o compose, usuário `nextjs` 1001, imagem independente do ambiente, HEALTHCHECK com `wget --spider`; `.dockerignore`.
- `stack:nestjs` e `stack:nextjs` → `references/docker.md`: o que o modelo garante, os ajustes (porta, health, Drizzle, sem banco, gerenciador, runtime Bun, variável exigida no build) e como conferir a imagem.

### Migração
- Repo com Dockerfile próprio compara com o modelo e traz o que falta num PR `build(docker): …`. Os furos mais comuns são HEALTHCHECK ausente, migração no `CMD` e `.dockerignore` sem `.env*`. Monorepo com Turborepo segue o `monorepo:deploy`.

## [flow 0.19.2] — 2026-10-19

### Alterado
- `/flow:merge`, passo de sincronização: confere o PR `production → integration` que o job `sync` do `release.yml` abriu, e só completa o que ele deixou aberto (#40).

## [CLI] — 2026-10-19 (sync após o release)

### Adicionado
- `harness release`: job `sync` no `release.yml`, depois do `release`, quando há `branches.integration` e saiu versão (#40).
  - Abre o PR `production → integration` com o commit de release.
  - Com `release.syncAutoMerge: true` e a integração só atrás, mescla (merge commit, mantém a branch).
  - Integração com commits próprios: só o PR, com um comentário do motivo.
  - Usa só o `GITHUB_TOKEN`. Falha ao abrir ou mesclar (permissão do Actions, branch protegida) vira aviso, não job vermelho.
  - Config: `release.sync` (padrão `true`) e `release.syncAutoMerge` (padrão `false`).

### Migração
- Rode `harness release --yes` nos repos com git flow para ganhar o job. Para o PR abrir, libere **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**.

## [qa 0.1.10] — 2026-10-19

### Alterado
- `qa:release-check`, gitleaks (`references/gitleaks.md`, #42):
  - imagem fixa (`v8.30.1`);
  - o container só entra sem binário local (antes, um achado disparava o container também);
  - `--redact` com relatório em JSON fora do repo e listagem sem o segredo;
  - triagem: exemplo de documentação, fixture ou boilerplate é falso positivo, que vai para o `.gitleaksignore` com fingerprint num PR próprio. Qualquer outro achado é vazamento: FALHA e rotação. Achados todos falsos positivos dão `OK com ressalva`, não travam a release.
- `qa:deps-update` (`references/major-migration.md`): seção "Major que exige subir o runtime" (#41).
  - Conferir `engines`, peers e `type` do major novo antes de classificar.
  - Se ele pede outro Node ou TypeScript, ou passa a ser só ESM, é migração de plataforma, numa issue e num PR próprios: `.nvmrc`/`engines`, CI, Dockerfile, `@types/node`, lockfile e os pacotes.

## [stack 0.6.3] — 2026-10-19

### Alterado
- `stack:nestjs`: nota do NestJS 12 (só ESM; Jest exige Node 24.9+ ou Vitest; CLI e schematics pedem TypeScript 6), tratado como migração de plataforma (#41).

## [flow 0.19.1] — 2026-10-19

### Corrigido
- `wt stop` acha também o dev que não abriu porta (o app não subiu, ou subiu numa porta fora de `worktree.ports`) (#65).
  - Pega processos de runtime JS com cwd no worktree cujo comando é de dev: `turbo run dev` (inclusive com `--filter`), `next dev`, `nest start`, `vite`, `tsx watch`, `nodemon`, `<pm> [--filter x] run dev`.
  - `vite build`, `pnpm dev:seed` e texto solto em outro programa não contam.
  - Mantém a mesma subida e as mesmas fronteiras de antes. Sem nada a parar, diz por quê.

## [sdd 0.1.4] — 2026-10-19

### Corrigido
- `sdd:evaluate` e `sdd:loop`: depois do evaluator, encerram os PIDs que ele deixou no `.pids` e registram a limpeza no resumo (#65).

## [CLI] — 2026-10-19 (modelo de branches)

### Alterado
- `harness init`: sem `origin/develop`, não grava `integration: null` em silêncio (#44).
  - Avisa que o repo fica de branch única. `--create-develop --yes` cria a develop a partir da produção do remoto, depois de aplicar o plano, e grava git flow no config.
  - Config com `integration: null` num repo que tem `origin/develop` (ex.: herdado de template) só gera aviso, porque pode ser escolha deliberada, como no perfil `infra`.
  - `branches` existente no config não é tocado.
- `harness doctor`: mostra o modelo de branches (git flow ou branch única) e acusa a divergência entre o config e o remoto (#44).

## [CLI] — 2026-10-19

### Adicionado
- `harness plugins --prune [--yes]`: lista (e com `--yes` apaga) as versões do cache de plugins (`~/.claude/plugins/cache/<marketplace>/<plugin>/<versão>`) dos marketplaces do projeto que nenhuma instalação usa. Mantém as versões que algum projeto ou o escopo user referencia em `installed_plugins.json` e a mais nova de cada plugin. Sem `--yes`, só lista e avisa para reiniciar as sessões abertas antes de uma atualização (#57). Por segurança: `installed_plugins.json` ilegível aborta sem apagar, plugin com pasta fora de x.y.z (hash do git) fica inteiro, nome de marketplace com `..` ou `/` é ignorado e os caminhos são comparados pelo `realpath`.

## [stack 0.6.2] — 2026-10-19

### Alterado
- `stack:nextjs` §5: link com cara de botão é `Link` com `className={buttonVariants(...)}`. O `Button` com `asChild` (Radix) ou `render` (Base UI, base-nova) pode trocar o papel do elemento para botão (#56).

## [flow 0.19.0] — 2026-10-19

### Adicionado
- `forge issue comment N (--body B | --body-file F|-)`. O `/flow:epic` o usa para registrar as sub-issues na issue do épico (#52).

### Corrigido
- CLIs do harness (`forge`, `pm`, `gates`, `wt`): com a saída num pipe que o leitor fecha cedo (`forge issue create … | head -1`), descartam a saída em vez de imprimir o stack trace do EPIPE e terminam o que estavam fazendo, com o código de saída deles (#52).
- `forge issue create` e `forge pr create`: HTTP 499, 5xx e "GraphQL: Something went wrong" contam como erro de rede. Antes de repetir a criação, o forge confere se o GitHub criou mesmo assim (issue aberta sua, com o mesmo título e corpo, criada desde a primeira tentativa; PR aberto da branch) e devolve a existente com aviso, sem duplicar. A conferência vale também depois da última tentativa; esgotada sem achar, o erro diz para conferir antes de repetir. `FORGE_RETRY_DELAYS=""` desliga as repetições.

## [sdd 0.1.3] — 2026-10-19

### Corrigido
- Agente `evaluator`: ganhou `emulate` e `resize_page` (#45).
  - Viewport e tema do contrato são aplicados com `emulate` e conferidos com `evaluate_script`.
  - Viewport que não pega (ex.: 540 px no lugar de 360) deixa o item `BLOCKED`, nunca PASS.
  - Screenshots são gravadas numa pasta da sessão (`.sdd-eval/<run_id>/`) e movidas para o `feature_dir`, que pode estar em outro worktree.
  - Captura que falha vira evidência por snapshot, e o item de aparência sem evidência fica `BLOCKED` (#51).

## [flow 0.18.0] — 2026-10-19

### Adicionado
- `wt sync`: aloca no worktree atual as portas de `worktree.ports` que faltam (serviço acrescentado à config depois do `wt new`) e grava no env dele, sem repetir porta de outro worktree. O `wt env` avisa a porta da config que falta (`missingPorts`) (#50).
- `wt stop [--dry-run]`: encerra o dev do worktree atual, só os processos que escutam nas portas dele e rodam dentro da pasta, com os filhos (o `turbo run dev` inteiro), sem tocar no shell, no agente nem no dev de outros worktrees (#55).

### Alterado
- Guard: `pkill` e `killall` pedem confirmação. Por nome, o padrão casa o dev de todos os worktrees (#55). Script ou fluxo de agente que chamava `pkill` passa a parar para confirmação: troque por `wt stop` ou pelo PID.
- `/flow:worktree` e o bloco do `AGENTS.md` (template do `harness init`/`sync`): `wt sync` para porta nova, `wt stop` ou o PID para parar o dev.

## [sdd 0.1.2] — 2026-10-19

### Alterado
- `sdd:implement` e agente `evaluator`: encerram só o que subiram (PID ou `wt stop`), nunca `pkill`/`killall` por nome; porta faltando no worktree é `wt sync`, não edição do env (#50, #55).

## [qa 0.1.9] — 2026-10-19

### Alterado
- Servidor que as skills de browser sobem se encerra pelo PID guardado, nunca por nome (#55).

## [stack 0.6.1] — 2026-10-19

### Alterado
- `stack:nestjs` (`references/prisma.md`, regra `prisma`): `prisma generate` num script `db:generate`; em monorepo com Turborepo, tarefa própria da qual build, typecheck e test dependem, nunca embutida em cada script (#54).

## [monorepo 0.1.3] — 2026-10-19

### Alterado
- `monorepo:workspace` (`references/turbo.md`): tarefa `db:generate` no `turbo.json` de referência (inputs `prisma/**`, outputs do client gerado), dependência de build, typecheck, test e dev. Evita o `ENOTEMPTY` de três `prisma generate` em paralelo (#54).

## [stack 0.6.0] — 2026-10-19

### Adicionado
- `stack:nestjs`: builder Prisma com critério de obrigatoriedade (filtro opcional, busca, escopo de acesso, soft delete, intervalo de datas, input com `connect` ou normalização) e exemplo completo com spec em `references/architecture.md` §2 (#59). Padrões novos: `ACTIVE_X_WHERE` para soft delete em toda leitura, `buildXSoftDeleteInput`, escopo num ponto só e fail-closed (`buildXScopedWhere`, escopo vazio nunca vira "sem filtro"), datas `YYYY-MM-DD` como intervalo inclusivo e SQL cru em `<entidade>.sql.ts` com `Prisma.sql`. Equivalentes no Drizzle na §11 e greps novos na §10.
- `templates/nest/route-order.ts` (com spec): `shadowedRoutes(moduleControllers(XModule))` trava a ordem das rotas no `<domínio>.module.spec.ts` (#60).

### Alterado
- Regra `nest-repositories`: builder obrigatório pelo critério acima, soft delete, escopo fail-closed e `*.sql.ts` (#59).
- Regra `nest-controllers`: com nestjs-zod, o `@ZodResponse` fica no controller e o docs leva a operação e os erros; ordem das rotas pelo `shadowedRoutes` (#60).
- `stack:scaffold` gera o builder com spec quando o caso de uso tem filtro, escopo, soft delete ou `connect`, e copia o `route-order.ts` quando o módulo precisa travar a ordem.

## [flow 0.17.1] — 2026-10-19

### Alterado
- `/flow:merge`: na branch padrão, o forge só fecha as issues do `Closes #N` do corpo; a issue que vem só do número da branch e segue aberta é fechada no passo 6.
- Checklist do `/flow:review` (camadas de dados): `where`/`data` com regra montado no repository em vez do builder, soft delete faltando numa leitura, escopo que vazio vira "sem filtro", SQL cru com `$queryRawUnsafe` ou fora do `*.sql.ts`; módulo com rota fixa e `/:id` sem `module.spec` (#59, #60).

## [flow 0.17.0] — 2026-10-19

### Adicionado
- `pm --filter <ws> run|exec …` (também `-F` e `--filter=`): roda o script ou o binário num workspace do monorepo, traduzido para cada gerenciador (`pnpm --filter … --fail-if-no-match`, `npm -w`, `yarn workspace`, `bun run --filter`) (#48).
- `pm --root run|exec …`: roda na raiz do projeto a partir de qualquer pasta.

### Corrigido
- `pm` descartava o `--filter` e rodava o script da raiz (#48).
- `pm run`, `pm exec` e `pm has` agem no `package.json` mais próximo da pasta atual, como o npm e o pnpm: `pm exec shadcn add` dentro de `apps/web` acha o binário do app (#48). `pm install` e `pm audit` continuam na raiz. `pm cmd run|exec` passou a repassar as flags do script, e `--help` depois do script vai para o script.
- `gates` avisa quando o `lint:check` roda `biome lint`, que não confere a ordem dos imports como o `biome ci` da CI (#49). O aviso aparece também no `gates --list`/`--json` e no `harness doctor`.
- `forge ci status` e `forge ci wait`: job que segue `queued`/`in_progress` num run já concluído (cancelado, sem runner) herda a conclusão do run, em vez de deixar o `wait` pendente até o timeout (#53). O `wait` consulta os runs a cada 4 voltas, e run inacessível mantém o check pendente com aviso.

### Migração
- Quem roda `pm run` ou `pm exec` de dentro de um app esperando o script ou o binário da raiz (ex.: `pm exec turbo prune <app> --docker`, que grava `out/` na pasta atual) passa a usar `pm --root …` ou a rodar da raiz.

## [monorepo 0.1.2] — 2026-10-19

### Corrigido
- `monorepo:biome` e `monorepo:workspace`: `lint:check` é `biome check .` (lint, formatação e imports, sem escrever), o mesmo que o `biome ci` confere (#49).
- `monorepo:workspace`: o `pm --filter` aparece ao lado da tabela de comandos por workspace.

## [stack 0.5.0] — 2026-10-19

### Adicionado
- `stack:nestjs`: estrutura **por caso de uso** como padrão (#46). Cada rota tem `controllers/<acao>-<recurso>.controller.ts` (método `handle()`), `services/<acao>-<recurso>.service.ts` (método `execute()`) e `docs/<acao>-<recurso>.docs.ts` (`applyDecorators` com a operação, a resposta e os erros), com spec por controller e por service, `README.md` por pasta e `<domínio>.module.spec.ts` travando rota fixa antes de `/:id`. O Swagger sai do controller. Forma e exemplo em `references/architecture.md` §2, greps de conferência no §10. Vale salvo ADR do projeto.
- `stack:nextjs`: UI **100% shadcn/ui** em projeto com `components.json` (#46). Componente que falta entra pelo CLI; elemento nativo só sem equivalente (tabela em `references/architecture.md` §5: `Select` para hora, `Calendar` + `Popover` para data, `Label`/`Field`, `InputOTP`…). Código gerado que viola o lint ganha override só em `components/ui/**`, nunca edição à mão nem regra desligada no projeto todo.

### Alterado
- `stack:scaffold` gera um trio controller/service/docs por caso de uso e, diante de referência Nest com um controller por módulo sem ADR, pergunta antes de copiá-la.
- Regras `nest-controllers.md` (agora também em `docs/`) e `nest-services.md` descrevem uma rota por controller e um caso de uso por service.
- README do `stack` lista todas as regras por caminho (`nest-services.md` e `nest-repositories.md` faltavam).

### Migração
- Projeto com módulos Nest no formato antigo (um controller e um service por módulo) não precisa reescrever nada de uma vez. O `/flow:review` só cobra a estrutura nos módulos que o diff cria ou altera. Para manter o formato antigo, registre um ADR (`sdd:adr`); para migrar aos poucos, registre a migração em ADR e converta um módulo por PR.

## [flow 0.16.0] — 2026-10-19

### Adicionado
- Checklist do `/flow:review`: "NestJS, estrutura por caso de uso" (controller com várias rotas, Swagger solto no controller, controller ou service sem spec, ordem das rotas) e "Next.js, UI (shadcn)" (elemento nativo com equivalente, outra lib de UI, `components/ui` editado à mão, regra desligada fora de `components/ui/**`) (#46).
- O agente `code-reviewer` carrega os dois padrões.

## [sdd 0.1.1] — 2026-10-19

### Alterado
- `sdd:spec`: os caminhos do `plan.md` seguem o módulo de referência e a skill de stack (no NestJS, um controller, um service e um docs por rota) (#46).
- `sdd:implement`: lê o `references/architecture.md` da skill de stack antes de cada fase; plano que foge do padrão sem ADR não prevalece, e o desvio vai no relatório.

## [monorepo 0.1.1] — 2026-10-19

### Alterado
- `monorepo:contracts`: o exemplo de controller passa a ser por caso de uso (`CreateUserController.handle()` + `CreateUserDocs()`), com o `@ZodResponse` no controller porque também serializa (#46).
- `monorepo:biome`: aponta o override de `components/ui/**` para o código gerado pelo shadcn.

## [monorepo 0.1.0] — 2026-10-18

### Adicionado
- Plugin **opcional** `monorepo`, para projetos com pnpm workspaces + Turborepo (NestJS + Next.js + pacote de contratos). Só recebe quem o declara no `.claude/settings.json`; nenhum plugin existente mudou (ADR 0004).
- Skills `monorepo:workspace` (estrutura, `workspace:*`, catálogo, tarefas, cache e variáveis de ambiente do Turbo 2), `monorepo:contracts` (Zod compartilhado → `nestjs-zod` no Nest → formulário, Server Action e repository no Next; evolução sem quebrar), `monorepo:scaffold` (contrato → módulo → feature, orquestrando o `stack:scaffold`), `monorepo:biome` (config única, pegadinhas do Nest, fronteiras de camadas, migração do ESLint) e `monorepo:deploy` (imagem e workflow por app, tag imutável, VPS com rollback).
- CLI `workspace-check` (Node puro, linear no tamanho do grafo; detecta o gerenciador e só exige `workspace:` onde ele existe): erro para pacote interno sem `workspace:`, app como dependência, ciclo, import de workspace não declarado, import relativo entre workspaces e `catalog:` inexistente; aviso para versões divergentes, app sem `private` e pacote sem `exports`. Testes em `tests/monorepo.test.mjs`.
- Modelos: `templates/biome/biome.json` (fronteiras MVVM do Next e camada de dados do Nest, verificadas), `templates/deploy/deploy.sh` (trava contra deploys simultâneos, escrita atômica do `.env`, `compose up --wait` e volta para a tag anterior sem depender do registry, com testes) e regras por caminho (`contracts`, `nest-dto-zod`, `workspace-manifests`).

## [flow 0.15.1] — 2026-10-16

### Corrigido
- `wt rm` não se recusa mais a remover um worktree por causa do `.env` que o próprio `wt new` criou num projeto sem `.env` (#35). O `wt new` registra no estado que criou o arquivo e quais chaves gravou. Enquanto o arquivo tiver só essas chaves, o `wt rm` o ignora na checagem de mudanças e o apaga antes do `git worktree remove`. Uma linha a mais (um segredo colado à mão) ou qualquer arquivo versionado alterado continua bloqueando sem `--force`.
- `wt new` só grava `COMPOSE_PROJECT_NAME` quando o projeto tem `compose.yaml`, `compose.yml`, `docker-compose.yaml` ou `docker-compose.yml`. O `wt rm` reconhece os quatro nomes para o `docker compose down` (antes, só `docker-compose.yml`).

## [flow 0.15.0] — 2026-10-16

### Adicionado
- `forge issue list [--state open|closed|all] [--label] [--assignee] [--limit]`, no formato do `forge pr list` (#32).
- `forge issue close N --reason completed|not-planned` (padrão `completed`); antes, toda issue fechava como concluída (#32).

### Corrigido
- O `forge` tenta de novo as **leituras** quando o `gh` falha por rede ou do lado do GitHub (timeout, conexão, HTTP 5xx, rate limit secundário): 5 s, 15 s e 45 s, ajustável por `FORGE_RETRY_DELAYS` (#31). Uma oscilação de rede não derruba mais um `forge ci wait` de vários minutos. Autenticação e 404 falham na hora; escritas (`create`, `merge`, `close`) não se repetem, para não duplicar PR. `docs/forges.md` atualizado.

## [flow 0.14.3] — 2026-10-16

### Corrigido
- `harness release`: o passo `Build` do `release.yml` (sanidade antes da tag) recebe o `ci.qualityEnv` como `env:` (#27). É o mesmo build do job `quality`: o `next build` que valida a `API_URL` passava no CI e quebrava o release. Sem chave nova, a variável é declarada uma vez só. Schema, `docs/release.md` e `docs/getting-started.md` atualizados.

## [flow 0.14.2] — 2026-10-16

### Corrigido
- **Audit do yarn 1** só falha com vulnerabilidade alta ou crítica (#24). O `--level` do `yarn audit` só filtra a tabela; a saída é a máscara de todas as severidades, então qualquer info ou low derrubava o CI. O comando vira `yarn audit … || [ $(( $? & 24 )) -eq 0 ]`, no `pm audit` (via `sh -c`) e no `run:` do CI gerado. O `resolveCmd` aplica o `corepack` também dentro da linha de shell, e o `pm cmd` a mostra sem o `sh -c`.
- **Audit do yarn ≥ 2** cobre as dependências transitivas e todos os workspaces (#25): `yarn npm audit --all --recursive`. Antes, só as diretas do workspace atual. O audit do yarn ≥ 2 fica mais rigoroso.

## [flow 0.14.1] — 2026-10-16

### Corrigido
- `forge issue view N` devolve também `author`, `labels`, `body` e `comments` (autor, data e corpo de cada um), não só número, título e estado (#23). O modo issue do `sdd:spec` lê os critérios de aceite do corpo por esse comando e recebia só o título. O `forge pr refs` continua com uma chamada por issue (sem comentários).

## [flow 0.14.0 · qa 0.1.8] — 2026-10-16

### Adicionado
- `harness ci`: `ci.qualityEnv`, variáveis do job `quality`, onde rodam os gates e o build (#15). Exemplo: a `API_URL` que o `next build` valida ao coletar os dados das páginas, que antes não tinha como entrar no CI gerado. Separada da `ci.env`, que continua valendo só no job `test` (assim a `DATABASE_URL` dos services não vaza para o build). Aceita expressão de segredo (`"${{ secrets.X }}"`). Schema e `docs/getting-started.md` atualizados.
- `pm audit --all`: audita também as dependências de dev. O checklist do `/flow:review` para dependência nova, a skill `qa:security` e o fim do playbook do `qa:deps-update` passam a usar `pm audit --all`; o `qa:release-check` segue com `pm audit` (produção, o mesmo critério do CI) e diz isso no texto.

### Mudado
- **Audit padrão só das dependências de produção** (#15), no `harness ci` (job `Gates` e estágio `security`, quando o projeto não tem gate `security`) e no `pm audit`: `npm --omit=dev`, `pnpm --prod`, `yarn` 1 `--groups dependencies`, `yarn` ≥ 2 `--environment production`. Só elas vão para a imagem; as de dev ficam com o Dependabot. Antes, uma vulnerabilidade numa ferramenta de dev travava o CI. Quem quiser o audit completo cria um script `audit:check` ou `security:check`. O `bun audit` não tem filtro e continua auditando tudo.

## [flow 0.13.2] — 2026-10-16

### Corrigido
- `detectPm` só avisa "sem lockfile" quando o `package.json` tem algo para instalar (`dependencies`, `devDependencies`, `optionalDependencies` ou `workspaces`). Um projeto sem dependências não tem lockfile a versionar e deixa de receber o aviso no `harness doctor`, no início da sessão e no `pm` (#20).

## [flow 0.13.1] — 2026-10-16

### Corrigido
- `harness init`/`sync` com `CLAUDE.md` como symlink para o `AGENTS.md`: o init escrevia `@AGENTS.md` através do link, o que apagava o bloco gerenciado recém-gravado e fazia o `AGENTS.md` importar a si mesmo. Agora o symlink entre os dois, em qualquer direção e mesmo com o alvo ainda inexistente, é tratado como equivalente ao `@AGENTS.md` e fica intacto; o `harness doctor` também o aceita. Lógica em `cli/lib/agents-md.mjs`.

### Mudado
- Comentários de `lib/config.mjs` e `lib/approval.mjs` sem nome de organização.

### Repositório (não muda os plugins)
- O agent-harness passa a usar o próprio harness: `.harness/config.json` (gates `test` e `validate`), `.harness/review.md` com as regras deste repo, `.claude/settings.json` e o bloco gerenciado no `AGENTS.md`.
- `tests/repo.test.mjs`: as regras do `AGENTS.md` viram teste (versões iguais no `plugin.json` e no `marketplace.json`, versão no CHANGELOG, só imports `node:*`, núcleo sem nomes de org nem IPs, skills e agents com gatilho e anti-gatilho, orçamento de linhas).
- `.claude/agents/skill-reviewer.md`: revisor dos prompts (skills, commands, agents) alterados na branch.
- `docs/adr/`: ADRs 0001 (sem dependências npm), 0002 (núcleo agnóstico e overlays) e 0003 (só GitHub).

## [flow 0.13.0] — 2026-10-15

### Adicionado
- `harness ci` em estágios, configurado em `.harness/config.json → ci` (#13): `security` (install e audit, ou o gate `security` do projeto) → `quality` (os gates) no runner de `vars.CI_RUNNER`, e `test` fixo no `ubuntu-latest` quando há `ci.services`, porque `services:` exige Docker e o runner self-hosted não tem.
  - `ci.services`: serviços do job `test` (`image`, `env`, `ports`, `health` → `--health-cmd`). Com eles, o gate `test` sai do `quality` e roda no hospedado.
  - `ci.env`: variáveis do job `test`. `ci.test`: comandos do job `test` (padrão: o gate `test`). `ci.preSteps`: comandos antes dos gates no `quality` (ex.: `prisma validate`).
  - `ci.trivy`: scan do Trivy (config e fs com `vuln,secret`, `CRITICAL,HIGH`) no `security`, com `aquasecurity/trivy-action` pinada por SHA.
  - Comandos da config aceitam `pm run <script>` e `pm exec <bin>`, traduzidos para o gerenciador do projeto.
  - Schema: chave `ci`.
- Sem a chave `ci`, o CI continua um job `Gates` (o nome do check não muda).

### Mudado
- CI gerado: push só na integração (na produção roda o `release.yml`; repo sem `develop` mantém a produção), mais `workflow_dispatch`, `permissions: contents: read`, `persist-credentials: false` no checkout, `timeout-minutes` e `node-version-file: .nvmrc` quando existe.
- `cli/lib/actions.mjs`: nota no pin do `pnpm/action-setup` (pela tag, o bootstrap `@pnpm/exe` pede `libatomic.so.1` e quebra no runner self-hosted).
- Docs: `getting-started.md` põe o `harness ci` como caminho padrão do CI, com exemplo da chave `ci`.

## [flow 0.12.0 · stack 0.4.0] — 2026-10-15

### Adicionado
- `stack:nextjs` → `references/architecture.md`: arquitetura canônica de feature para fronts Next.js (App Router), destilada de netyield-web, elvisea.dev e gestseg-web. MVVM por feature (`features/<feature>/{repository/, domain/, components/, routes.ts}` e, por fluxo, `validations.ts`, `view-model/`, `view/`); rota fina (`await` do view-model → `<XView model />`); só o view-model chama o repository; repository com dependência injetável, zod na borda, cache decidido nele e `server-only`; Server Action fina no repository + `useActionState` no hook; erro esperado vira `status` no model; autenticação conferida em cada página e ação; testes por camada com injeção de dependência. Variantes por ADR: mutação pelo cliente via proxy same-origin e dados no cliente (SDK + TanStack Query).
- `stack/templates/eslint/next-layers.mjs`: `nextLayers({ root, alias, extra })` gera as fronteiras de import por camada (`no-restricted-imports`) para o `eslint.config.mjs`. Cada bloco já soma a regra da camada e a regra entre features: no flat config, o último bloco que casa o arquivo substitui as opções da mesma regra, e um bloco "entre features" depois do de camada anulava a proteção das views.
- `stack/templates/rules/next-features.md`: regra por caminho para `features/**`.
- Perfil `next`: `agentsNotes` com a seção **Arquitetura (Next.js)** no bloco gerenciado do `AGENTS.md`.
- `/flow:review` e `code-reviewer`: checklist "Next.js, camadas" (Crítico: sessão e papel não conferidos no servidor, módulo de servidor sem `server-only`; Aviso: `page.tsx` buscando dados, view/componente importando repository ou client, erro esperado como exceção, teste com `vi.mock` de módulo do projeto).

### Mudado
- `stack:nextjs` aponta para a referência; `next-app-router.md` e `stack:scaffold` alinhados (rota fina, layout da feature).

## [flow 0.11.0 · stack 0.3.2] — 2026-10-15

### Adicionado
- Gate `architecture` no `gates`: checagem determinística da camada de dados (`stack:nestjs` → `references/architecture.md`), sem dependência. Liga com `.harness/config.json` → `architecture.dataLayer` (`mode`: `error` | `warn` | `off`, padrão `off`; `client`, padrão `["PrismaService"]`, ou o token do Drizzle; `allow` com os globs da infra autorizada; `roots`; `layerDirs`).
  - **Erro** (em `mode: "error"`): client do banco injetado (por tipo no construtor ou `@Inject(<client>)`) fora de `repositories/` ou `*.repository.ts`.
  - **Aviso:** service ou mapper importando `*.select`/builder; repository importando `services/`, `dtos/` ou `mappers/`; `select.ts` importando repository, interface, builder ou services.
  - Specs e `testing/` ficam fora. Saída `arquivo:linha`. Também roda sozinho: `node plugins/flow/scripts/layers.mjs`.
  - Não entra no CI gerado pelo `harness ci` nem no `harness release` (o script é do harness local).
- `harness doctor`: projeto Nest sem `architecture.dataLayer` recebe um aviso com a config sugerida (client detectado: `PrismaService` ou token do Drizzle).
- Schema: `architecture.dataLayer`.

### Mudado
- `references/architecture.md` §10, `/flow:review`, `/flow:gates` e `docs/getting-started.md` citam o gate.

## [flow 0.10.1 · stack 0.3.1] — 2026-10-15

### Corrigido
- A arquitetura de camadas de dados vale para qualquer ORM, não só Prisma: o perfil `nest` injetava no `AGENTS.md` a regra "só o repository injeta `PrismaService`" também em API com Drizzle. A nota passa a se chamar **Arquitetura (NestJS)** e fala em "client do banco" (`PrismaService`, `@Inject(DB)` do Drizzle).
- `references/architecture.md` ganha a §11 com os equivalentes no Drizzle (token do client, objeto de colunas como select, `InferSelectModel`, builder com `SQL`, paginação com `$count`, tipo de transação do módulo de banco, códigos `23505`/`23503`). `/flow:review`, `code-reviewer` e `nest-services.md` falam em client do ORM.

## [flow 0.10.0 · stack 0.3.0] — 2026-10-15

### Adicionado
- `stack:nestjs` → `references/architecture.md`: arquitetura canônica de acesso a dados para NestJS + Prisma. Camadas controller → service → repository → Prisma; só o repository injeta `PrismaService`; layout `repositories/` com `<entidade>.repository.interface.ts` (tipos `Row` via `GetPayload` do select), `<entidade>.repository.ts`, `<entidade>.select.ts` (`as const satisfies Prisma.XSelect`) e `<entidade>-prisma.builder.ts` (funções puras com spec); mapper como função pura em `mappers/`; direção de imports sem ciclo; contrato do repository (sem DTO, sem HTTP, sem tradução de `P20xx`, `null` em não encontrado); tenant no `where` inclusive de `update`/`delete`; `findManyPaginated → { rows, total }`; `runInTransaction` e `tx?: Prisma.TransactionClient`; testes com repository mockado; nível estrito (tipos de domínio na interface) como opção por ADR.
- `stack/templates/rules`: `nest-repositories.md` e `nest-services.md` (regras por caminho para copiar ao `.claude/rules/`).
- Perfil `nest`: `agentsNotes` com a seção **Arquitetura (NestJS + Prisma)** no bloco gerenciado do `AGENTS.md` (chega aos projetos existentes pelo `harness sync`).
- `/flow:review` e `code-reviewer`: checklist de camadas para NestJS + Prisma (Crítico: `PrismaService` fora de `repositories/`, repository sem tenant; Aviso: repository que devolve DTO/HTTP/traduz erro, service que importa select ou builder, `tx` faltando, spec que imita o client do Prisma).

### Mudado
- `stack:nestjs`: repository registrado pela **classe concreta**; token `Symbol` só com mais de uma implementação real (antes recomendava token). Tradução de erro do Prisma num lugar só (filtro ou util do service), nunca no repository. `references/prisma.md` deixa de tratar o repository como opcional.
- `stack:scaffold`: layout NestJS de exemplo com `select.ts`, builder e `testing/`; o primeiro módulo de um projeto sem referência segue `references/architecture.md`.
- `templates/AGENTS.project.md`: seção **Arquitetura** com roteiro (direção das camadas, módulo de referência, infra que fala com o banco, ADRs).

## [flow 0.9.0] — 2026-10-10

### Adicionado
- `harness release`: gera `.github/workflows/release.yml` e `.releaserc.json` a partir de `.harness/config.json → release`. Push na produção → semantic-release (preset `conventionalcommits`, bump do `package.json`, CHANGELOG, tag e release com o `GITHUB_TOKEN`) → uma imagem `ghcr.io/<owner>/<imagem>:X.Y.Z` por item de `release.images` (sem `latest`, sem provenance) → deploy pelo `deploy-homelab.yml` do homelab (`release.deploy.target: "homelab"`). Só o `build` roda antes da tag; os gates já rodaram no PR. semantic-release e plugins são baixados no job (`npx -p …@major`), nada nas devDependencies. Deploy em VPS fica fora até existir um workflow reutilizável central. Ver `docs/release.md`.
- `cli/lib/actions.mjs`: tabela única das actions usadas pelos workflows gerados, pinadas por SHA com a versão no comentário.
- Bloco do `AGENTS.md`: linha **Release** (push na produção publica versão, imagem e deploy; nunca criar tag à mão) quando a config tem `release`.

### Mudado
- `harness ci`: actions pinadas por SHA (antes `actions/checkout@v5`, `setup-node@v5`, `pnpm/action-setup@v4`, `setup-bun@v2`); `bun-version-file` aponta para `.bun-version` quando o arquivo existe.
- `harness ci`/`harness release`: regenerar atualiza em cima do arquivo que o harness gerou antes (só um workflow escrito à mão vai para `<nome>.harness.yml`) e nunca volta um pin de action para versão menor que a do arquivo atual (o Dependabot do repo segue bumpando).

## [flow 0.8.0] — 2026-10-08

### Adicionado
- `harness ci`: o job usa `runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}`. Com a variável de repo `CI_RUNNER` (label de um runner self-hosted) o CI roda nele; sem ela, segue no hospedado. No self-hosted, o cache do `setup-node` (`cache` e `package-manager-cache`) fica desligado.

## [flow 0.7.0 · qa 0.1.7 · infra 0.1.1] — 2026-10-08

### Removido
- **BREAKING: suporte ao Gitea.** O harness passa a ser só GitHub. Sai o driver `forge-gitea.mjs` (API REST, token do `tea`/`GITEA_TOKEN`), o ramo do Gitea no `harness doctor`, o `.gitea/workflows/ci.yml` do `harness ci`, o default de Renovate por forge e o aviso do Renovate no Gitea no `harness deps`. O `forge` no `.harness/config.json` só aceita `"github"`.

### Mudado
- `detectForge` devolve `null` para host fora de `github.com`/`*.ghe.com` (antes, qualquer outro host virava Gitea). `forge`, `harness ci` e `harness deps` falham com `forge não suportado: <host>; o harness só suporta GitHub`; o `harness doctor` mostra o mesmo aviso.
- `harness deps`: Dependabot é o padrão; Renovate continua opcional (`--bot renovate` ou `deps.bot`), sem o `managerFilePatterns` do `.gitea/`.
- Commands, skills (`pr-watch`, `deps-update`, `release-check`, `security`, `security-audit`) e o `infra-reviewer` sem referências a Gitea Actions e `.gitea/`. `docs/forges.md` reescrito só para GitHub.
- O guard mantém as regras de `tea` e de `POST …/pulls/N/merge` como rede de segurança.

## [stack 0.2.0] — 2026-10-02

### Adicionado
- LSP de TypeScript (`typescript-language-server --stdio`) para `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` e `.cjs`: o agente recebe erros de tipo logo após editar e navega por definição e referências. O binário é instalado à parte (o plugin não instala nada).
- `harness doctor`: com `stack@agent-harness` habilitado, verifica o `typescript-language-server` no PATH e sugere o comando de instalação global do gerenciador do projeto. Aviso, não falha.

## [flow 0.6.0] — 2026-10-02

### Mudado
- **Guard avalia o repo alvo do comando**, não a pasta da sessão: segue os `cd` da linha e o `git -C`. As regras de fluxo (commit e push direto em branch protegida, OK de merge) só valem em repo com `.harness/config.json`, com as branches e o `merge.approval` dele. Regras de segurança (`--no-verify`, `rm -r` amplo, `.env`, token, push forçado ou apagar `main`/`master`) valem em qualquer repo. Antes, um commit num worktree de outro repo era bloqueado como "commit direto em develop" quando a sessão estava na develop do app.

### Corrigido
- Guard ignora o corpo de heredoc (`<<'EOF' … EOF`): texto de PR, issue ou commit com "git commit" ou "rm -rf" não é mais lido como comando.

## [flow 0.5.2 · qa 0.1.6] — 2026-10-01

Achados da auditoria da migração do elvisea.dev.

### Corrigido
- `forge ci wait`: check de app externo (ex.: GitGuardian, que roda até em PR com `paths-ignore` ou `[skip ci]`) não encerra a espera como sucesso antes de os workflows aparecerem; sem workflow até o `--appear`, sai com 3 e lista os externos.
- `/flow:merge` (release): espera o run de release do commit de merge com `gh run watch` (o `forge ci status` só vê os checks do PR) e confere `0 N` antes do PR de sincronização.
- `qa:release-check`: o dry-run do semantic-release mantém as opções dos plugins (ex.: `preset: "conventionalcommits"`); `--plugins` na linha de comando voltava ao preset angular e podia anunciar a versão errada.
- `/flow:start`: corpo de várias linhas por heredoc ou `--body-file` (`\n` em `--body` sai literal).
- `/flow:ship`: cita o command e a seção ao reportar cada etapa.

## [flow 0.5.1 · qa 0.1.5] — 2026-10-01

Achados da auditoria das migrações do aerobi-api e do aerobi-web.

### Corrigido
- Gate de teste prefere `test:run`/`test:ci` a `test` (que pode ser watch, ex.: vitest).
- `/flow:pr` reconhece `PULL_REQUEST_TEMPLATE.md` (maiúsculo).
- Bloco do AGENTS.md: cita o gate `security`; banco por worktree só quando `db.perWorktree`; links e `$schema` apontam para o repo do marketplace do perfil (ex.: o espelho da org).
- `qa:deps-update`: `ignore` se edita em `.harness/config.json` → `deps.ignoreMajors` + `harness deps`; caso 8 com `@dependabot recreate`.
- `harness deps`: comentário do `ignore` não repete o nome do pacote.

## [flow 0.5.0 · qa 0.1.4] — 2026-10-01

Achados da auditoria da migração do aerobi-notifier.

### Adicionado
- Gate `security` (script `security:check`/`audit:check`, quando existir), primeiro da ordem, como o job Security da CI.
- `/flow:merge`: em repo de branch única, acompanha o release/deploy do merge e roda o health check documentado.
- `/flow:pr`: segue o `.github/pull_request_template.md` do repo quando existir.

### Corrigido
- `harness init/sync`: `branches.integration: null` virava `develop` no bloco do AGENTS.md; perfil não impõe integração que não existe no remoto; notas do perfil ficam dentro dos marcadores (antes duplicavam a cada sync).
- `pr-watch`: rerun só com OK do usuário. `review`/`code-reviewer`/`merge`: base = produção quando não há integração. `commit`: tabela de versões do `.harness/scopes.md` vence.
- `qa:deps-update`: target-branch comparado com a produção em repo de branch única; vários majors num PR só; major de action não é fechado sem o usuário decidir; `forge pr close` no playbook.

## [flow 0.4.1] — 2026-10-01

### Adicionado
- `forge issue create` também adiciona a issue ao board configurado (antes, só PRs).

## [flow 0.4.0] — 2026-10-01

### Mudado
- Merge com OK **no chat**, como nos projetos Aerobi: o agente pergunta "posso mesclar o #N?" e mescla depois da resposta. O hook lê o transcript e libera quando a última mensagem humana autoriza aquele PR ("pode mesclar o #N", ou "sim" logo depois da pergunta sobre o #N). Negação, outro número de PR ou mensagem sem relação → a confirmação do Claude Code aparece como rede de segurança. Substitui o "uma pergunta só" da 0.3.1.

## [flow 0.3.1] — 2026-10-01

### Corrigido
- Merge pedia OK duas vezes (no chat e no hook). Com `merge.approval: "all"`, o agente mostra o resumo e roda o merge; a confirmação do hook é o OK (uma pergunta só).

## [flow 0.3.0] — 2026-10-01

### Mudado (comportamento)
- **Todo merge de PR pede o OK do usuário por padrão** (`merge.approval: "all"`), inclusive branch de trabalho → `develop` com CI verde. Antes, esse caso era mesclado sem perguntar. Garantido pelo hook `guard` (`forge pr merge`, `gh pr merge`, `tea pulls merge`, `POST …/pulls/N/merge`), não só pelo texto do command. Para o comportamento antigo: `"merge": { "approval": "release-only" }`.
- `/flow:ship`: "autorizar o fluxo completo" cobre commits e PR, não o merge. `pr-watch` para na CI verde e pergunta.

## [flow 0.2.3 · qa 0.1.3] — 2026-10-01

### Corrigido
- `qa:release-check`: dry-run do semantic-release só com commit-analyzer e release-notes-generator, sem token (antes exportava `GITHUB_TOKEN="$(gh auth token)"`, o que o classificador do modo automático bloqueia como materialização de credencial).
- Guard pede confirmação quando um comando extrai token (`gh auth token`, config do `tea`) para a linha de comando.

## [flow 0.2.2 · qa 0.1.2] — 2026-10-01

### Corrigido
- Guard: `git worktree remove --force` deixa de pedir confirmação quando é seguro — worktree temporário (`/tmp`, `mktemp`, scratchpad; inclusive via variável da mesma linha, ex.: `W=/tmp/…; … "$W"`) ou worktree sem mudanças e sem lock. Continua perguntando com mudanças não commitadas, lock de outra sessão ou caminho dinâmico não resolvível.
- `qa:release-check`: limpeza usa o caminho literal do worktree (cada chamada do Bash é um shell novo).

## [CLI] — 2026-10-01

### Adicionado
- `harness plugins [--install]`: compara plugins declarados no `.claude/settings.json` × instalados × versão publicada; instala, atualiza e habilita o que faltar, sem sujar o git (preserva o settings quando só muda a ordem das chaves).
- `harness doctor` mostra o estado de cada plugin declarado; `harness init --yes` indica o próximo passo.

### Motivo
- Com o marketplace já conhecido na máquina, o Claude Code não oferece instalar os plugins de um projeto novo, e eles ficavam sem instalar em silêncio (aconteceu no meu-app e nos netyield).

## [flow 0.2.1] — 2026-10-01

### Corrigido
- Gate `typecheck` em projeto Next sem script próprio roda `next typegen` antes do `tsc` (tipos globais como `LayoutProps` não existem num checkout limpo; quebrava a CI de projeto recém-criado).
- CI gerado usa `actions/checkout@v5` e `actions/setup-node@v5` (Node 20 descontinuado nos runners).

## [flow 0.2.0 · qa 0.1.1] — 2026-10-01

### Adicionado
- `/flow:epic`; `forge pr list` e `forge pr close`; `harness deps` (Dependabot/Renovate).
- `docs/getting-started.md`: como funciona e como adotar (com CLI ou 100% manual).

### Corrigido
- Hook `stop` só roda com arquivos de código alterados nesta sessão e não bloqueia por ferramenta ausente (exit 127).
- pnpm/yarn sem binário no PATH caem para corepack; portas de worktree não colidem entre repos.
- `harness init/sync` formata com o Prettier do projeto (idempotente); saída dos gates sem códigos ANSI.
- Conhecimento dos kits antigos restaurado (auditoria do piloto): gotchas do Gitea Actions, confirmação de PR, validação no commit.

## [0.1.0] — 2026-10-01

### Adicionado
- Marketplace `agent-harness` com os plugins `flow`, `sdd`, `qa`, `infra` e `stack`.
- CLIs `forge` (GitHub/Gitea), `pm` (npm/pnpm/yarn/bun), `gates`, `wt` (worktrees com porta/banco/compose) e `harness` (init/sync/doctor/ci/install-bin).
- Hooks `guard` (PreToolUse), `session` (SessionStart) e `stop` (gates rápidos).
- Perfis `default`, `next`, `nest` e `infra`; JSON Schema do `.harness/config.json`.

### Mudado (em relação aos kits por projeto)
- `babysit-pr`/`pr-checks` → `flow:pr-watch`; `complete-flow` → `/flow:ship`; `branch` → `/flow:start`; skills de browser sem prefixo de projeto (`qa:*`). Ver `docs/naming.md`.

### Corrigido
- Logs de CI no Gitea passam por `runs/{id}/jobs` → `jobs/{job}/logs` (antes usavam o id do run no endpoint de job).

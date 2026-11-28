# Alvo das skills de browser

Vale para `smoke`, `perf`, `errors` e `seo`. Nada aqui é fixo de um projeto: a URL, a porta e o comando de build saem da configuração e do gerenciador de pacotes.

## 1. URL do app em desenvolvimento

Em ordem:

1. `--base <url>` passado nos argumentos.
2. `app.url` em `.harness/config.json`:

   ```bash
   jq -r '.app.url // empty' .harness/config.json 2>/dev/null
   ```

3. Porta do worktree atual: `wt env` devolve `ports.PORT` quando o worktree foi criado pelo `wt new`. A URL é `http://127.0.0.1:<PORT>`.
4. `PORT` no env file do projeto (`.env.local` em Next.js, `.env` nos demais).
5. Nenhuma das anteriores: **pergunte** ao usuário. Não chute `3000`.

Antes do loop, faça um `curl -s -o /dev/null -w '%{http_code}' <url>`. Sem resposta, avise que o dev server precisa estar de pé (`pm run dev`) e pare. **Nunca** reinicie nem mate o dev server do usuário. O servidor que a skill subir (§ 2) se encerra pelo PID guardado, nunca com `pkill`/`killall` por nome, que derruba o dev de outros worktrees.

## 2. Build de produção (para medir de verdade)

Use quando a skill pedir build de produção (performance, SEO, verificação antes de release). O dev server não minifica, não faz prerender completo e injeta HMR.

1. Escolha uma porta livre, sem fixar número:

   ```bash
   P=$(node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
   ```

2. Build com o gerenciador do projeto: `pm run build`.
3. Suba o servidor de produção, **em segundo plano** (`run_in_background`):
   - **Next.js com `output: "standalone"`** (confira em `next.config.*`):

     ```bash
     cp -r .next/static .next/standalone/.next/static
     [ -d public ] && cp -r public .next/standalone/public
     (cd .next/standalone && PORT=$P HOSTNAME=127.0.0.1 node server.js)   # bun: troque `node` por `bun`
     ```

     Use o runtime do projeto: com `pm which` = bun, rode `bun server.js` (o mesmo da imagem `oven/bun`). As variáveis de ambiente que o servidor exige para subir vêm do `.harness/qa.md` § Build de produção.

   - **Next.js sem standalone:** `PORT=$P pm run start` (ou `pm exec next start -p $P -H 127.0.0.1`).
   - **Outro framework:** o script `start` do `package.json` com `PORT=$P`. Se o projeto documentar outro jeito (AGENTS.md, README), siga o documento.
   - Variáveis que o app exige para subir (ex.: URL da API, transporte de e-mail em modo console, chaves de serviços externos em modo fake) vêm do `.harness/qa.md` § Build de produção, do `AGENTS.md` ou do `.env.example`. Nunca use credencial real de produção.
4. Espere responder: `until curl -sf -o /dev/null http://127.0.0.1:$P; do sleep 1; done` (com limite de tempo).
5. Teste em `http://127.0.0.1:$P`.
6. **Encerre no fim**, mesmo com falha: mate o processo que você iniciou (pelo id do comando em segundo plano ou `kill <pid>`). Não use `fuser -k` em porta que você não abriu.

## 3. Produção ou staging remoto

Só com URL dada pelo usuário ou documentada no projeto. Em ambiente remoto:

- nada de ações que gravam dados (enviar formulário, criar registro, pagar);
- nada de carga ou varredura agressiva;
- auditoria de performance em produção é legítima e costuma dar números mais realistas.

## 4. Rotas

Em ordem:

1. Rotas passadas nos argumentos.
2. Lista do projeto, se houver: `.harness/qa.md` (seção "Rotas") ou a seção de QA/rotas do `AGENTS.md`.
3. Descoberta:
   - Next.js App Router: `find app -name 'page.*' -not -path '*/node_modules/*'` e converta o caminho em rota (remova grupos `(x)`, troque `[slug]` por um valor real tirado do conteúdo, dos `generateStaticParams` ou do banco de seed);
   - Pages Router: `pages/**`;
   - `sitemap.xml` do app, quando existir.
4. Sempre inclua uma rota inexistente (ex.: `/__qa-404__`), que deve mostrar a página 404.

Rotas autenticadas só entram se o usuário confirmar que há sessão ativa no Chrome controlado pelo MCP. Sem sessão, elas redirecionam para o login e o teste não diz nada.

## 5. Viewports e temas

| Nome     | `emulate.viewport`       | Observação                                    |
| -------- | ------------------------ | --------------------------------------------- |
| mobile   | `400x860x2,mobile,touch` | mobile-first: onde mais quebra                |
| estreito | `320x640x2,mobile,touch` | reflow da WCAG 1.4.10, alvo e fonte (`smoke`) |
| desktop  | `1280x900x1`             |                                               |

Tema: se o app tiver modo escuro (classe `dark`, script de tema no layout raiz, `prefers-color-scheme` no CSS, `next-themes`, seletor de tema), teste `colorScheme` `light` e `dark`. Sem modo escuro, só `light`, e diga isso no relatório.

## 6. Evidência

- Screenshots e traces vão para o diretório de rascunho da sessão (scratchpad) ou um `mktemp -d`, **nunca** dentro do repositório.
- Nomeie como `<rota-sanitizada>-<viewport>-<tema>.png`, para comparar execuções.
- Abra uma aba nova (`new_page`); não reaproveite as abas do usuário. Feche a aba no fim (`close_page`).

---
name: errors
description: Diagnostica erros de uma página com chrome-devtools-mcp — coleta erros e avisos do console, requisições com falha (4xx/5xx, bloqueadas, canceladas, CORS), reproduz a ação que causa o erro, cruza com o log do servidor e aponta a causa provável no código. Use quando pedirem para "ver os erros da página", "checar o console", "por que essa tela dá erro", "a API está falhando" ou quando o usuário colar um aviso do navegador. NÃO use para varrer todas as rotas (use qa:smoke) nem para lentidão (use qa:perf).
argument-hint: "<rota ou URL> [ação para reproduzir] [--base <url>]"
---

# Erros de página

Encontra a causa, não só o sintoma. **Não aplica correção sem o usuário pedir.** Ferramentas: MCP `chrome-devtools` (`mcp__chrome-devtools__*`).

## Alvo

- Rota relativa: prefixe com a URL do app, resolvida como em [../smoke/references/target.md](../smoke/references/target.md) § 1 (`--base`, `app.url`, `wt env`, senão pergunte). Não reinicie o dev server do usuário.
- Sem rota: pergunte qual página inspecionar.
- APIs que o front consome: descubra a URL base nas variáveis públicas do env (`NEXT_PUBLIC_*`, `VITE_*`) ou na config do cliente HTTP. Não assuma porta.

## Passos

1. **Abrir** a página numa aba nova (`new_page`) e esperar estabilizar (`wait_for` quando houver conteúdo dinâmico).
2. **Console:** `list_console_messages` com `error`, `warn` e `issue`; `get_console_message` para a pilha completa dos relevantes.
3. **Rede:** `list_network_requests`. Para cada 4xx/5xx, bloqueio (CORS, mixed content, CSP) ou cancelamento relevante, `get_network_request` com cabeçalhos e corpo.
4. **Reproduzir** quando o erro depende de interação: `take_snapshot`, depois `click`, `fill` ou `press_key` pelo `uid`, e colete console e rede de novo.
   - Não clique em nada que abra `alert`/`confirm`, faça pagamento, envie e-mail real ou apague dados.
   - Em ambiente remoto, só leitura.
5. **Mobile:** se o erro foi relatado no celular, repita com `emulate` `400x860x2,mobile,touch`.
6. **Servidor:** erro de renderização, Server Action ou rota de API aparece no terminal do servidor (Next, Nest). Se você não tem o terminal, peça o trecho ao usuário. Em container, `docker compose logs --tail 200 <serviço>`.
7. **Localizar** a causa no código pela mensagem exata (Grep). Quando o aviso vier do framework (Next, React), confira a doc da versão instalada (`node_modules/next/dist/docs/`, ou Context7) antes de concluir.
8. Consulte os casos conhecidos em [references/known-issues.md](references/known-issues.md) e as notas do projeto (`AGENTS.md`, `.harness/review.md`).

## Relatório

- **Resumo:** N erros de console, M falhas de rede.
- **Console:** mensagem, origem (`arquivo:linha` quando houver) e causa provável.
- **Rede:** método, URL, status e o que o corpo da resposta indica.
- **Diagnóstico:** hipótese de causa raiz, com a evidência que a sustenta, o arquivo e a proposta de correção. Separe o que foi **confirmado** (reproduzido) do que é **suspeita**.
- Ruído descartado (extensões do Chrome, HMR) em uma linha.

## Notas

- 401/403 em chamadas de API costumam ser sessão ou token: confirme se o usuário está logado na sessão do MCP antes de culpar o código.
- 5xx da API: o erro está no backend. Aponte o repositório e o endpoint, e peça o log do servidor.
- 404 de asset só em produção (container): confira se o Dockerfile copia `.next/static` e `public/` para o standalone.

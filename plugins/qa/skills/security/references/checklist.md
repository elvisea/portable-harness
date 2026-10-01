# Checklist de segurança da aplicação

Ajuste os diretórios dos greps à estrutura do projeto (`app/ src/ lib/ components/ config/ prisma/ .github/ .gitea/`).

## 1. Segredos

```bash
# Literais com cara de segredo (exclui interpolação, placeholders e referências a secrets de CI)
git grep -InE '(password|passwd|secret|token|api[_-]?key|private[_-]?key)\s*[:=]\s*["'"'"']?[A-Za-z0-9/+._-]{12,}' \
  -- . ':!*.lock' ':!*lock.json' ':!*.lockb' \
  | grep -vE '\$\{|<[A-Z_]+>|CHANGE|REPLACE|example|placeholder|your[_-]|secrets\.|process\.env|configService'

# URLs com credencial embutida
git grep -InE '://[^/[:space:]]+:[^/@[:space:]]+@' -- . ':!*.lock' ':!*lock.json'

# Chaves privadas
git grep -In 'BEGIN [A-Z ]*PRIVATE KEY'

# Arquivos sensíveis versionados
git ls-files | grep -E '(^|/)\.env($|\.)|\.pem$|\.key$|id_(rsa|ed25519)|credentials.*\.json$' | grep -v '\.example$'
```

- `.gitignore` cobre `.env*` (exceto `.env.example`), `*.pem`, `*.key`.
- `.dockerignore` cobre `.env*`, `.git`, `node_modules` (o build costuma fazer `COPY . .`).
- Histórico: `gitleaks detect` na pasta principal. Segredo que já foi commitado precisa de **rotação**; removê-lo do arquivo não basta.
- `.env.example` só com placeholders.

## 2. Variáveis públicas e bundle

- `NEXT_PUBLIC_*` / `VITE_*` / `PUBLIC_*`: nenhuma com segredo, token de serviço ou URL com credencial.
- Módulo que lê segredo marcado com `import "server-only"` (Next.js) para não vazar para o cliente.
- Nenhum `process.env.SEGREDO` dentro de arquivo com `"use client"`.
- Source maps de produção não publicados, salvo decisão explícita.

## 3. Entrada

- Toda entrada validada na borda: DTO + `class-validator` com `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` no Nest; schema (zod ou equivalente) em Server Actions e rotas de API do Next.
- Upload: tamanho máximo, tipo verificado pelo conteúdo, nome gerado pelo servidor, fora da pasta pública.
- Paginação e limites com teto (sem `take` vindo cru do cliente).

## 4. Autenticação e autorização

- Autorização **no servidor** em toda rota, Server Action e controller que lê ou grava dado de usuário. Esconder botão no front não é controle.
- Checagem de dono do recurso (IDOR): buscar por `id` **e** pelo dono/tenant.
- Guards globais com exceções explícitas (`@Public()`), em vez de proteção opt-in rota a rota.
- Middleware do Next não é a única barreira: a rota/ação também valida a sessão.
- Cookies de sessão `HttpOnly`, `Secure`, `SameSite`; JWT com expiração curta e segredo forte vindo da config.
- Rate limit em login, recuperação de senha e endpoints caros.
- Senhas com hash adaptativo (argon2, bcrypt); nada de hash rápido.

## 5. Saída e injeção

- SQL: Prisma/ORM parametrizado. `$queryRawUnsafe` ou template montado com string concatenada = Crítico.
- HTML: nada de `dangerouslySetInnerHTML` com conteúdo não sanitizado.
- `target="_blank"` com `rel="noopener noreferrer"`.
- Redirect para URL vinda do usuário só para lista permitida (open redirect).
- Requisição do servidor para URL do usuário só para hosts permitidos (SSRF).
- Erros para o cliente sem stack trace nem mensagem interna; detalhe vai para o log.

## 6. Logs e dados pessoais

- Log estruturado, sem senha, token, documento ou cartão.
- Dados pessoais de terceiros fora do código e dos fixtures versionados.

## 7. Headers HTTP

Confira com `curl -sI`:

| Header                          | Esperado                                                    |
| ------------------------------- | ----------------------------------------------------------- |
| `Strict-Transport-Security`     | em produção HTTPS, `max-age` ≥ 15552000                     |
| `Content-Security-Policy`       | presente; sem `unsafe-eval`; `unsafe-inline` justificado    |
| `X-Content-Type-Options`        | `nosniff`                                                   |
| `X-Frame-Options` ou CSP `frame-ancestors` | `DENY`/`SAMEORIGIN` ou equivalente               |
| `Referrer-Policy`               | `strict-origin-when-cross-origin` ou mais restrito          |
| `Permissions-Policy`            | recursos não usados desligados                              |
| `X-Powered-By`                  | ausente (`poweredByHeader: false` no Next; `helmet` no Nest)|
| CORS (`Access-Control-Allow-Origin`) | lista explícita; `*` com credenciais = Crítico         |

O header pode ser posto pelo proxy (nginx, Caddy, CDN); nesse caso, confira no ambiente real e diga de onde vem.

## 8. Container e CI do app

- Dockerfile: imagem base pinada (tag de versão ou digest, sem `latest`), estágio final com usuário não-root, healthcheck com `127.0.0.1` (não `localhost`, que pode resolver `::1`), sem segredo em `ARG`/`ENV`.
- Compose de desenvolvimento do app: portas com `127.0.0.1:` quando o serviço não precisa ser exposto na rede.
- Workflows de CI: `permissions:` mínimas; actions de terceiros pinadas por versão ou SHA; nenhum step ecoando segredo; `pull_request_target` com checkout do código do PR = Crítico.
- Token pessoal (PAT) em workflow só com justificativa; prefira o token automático do forge.

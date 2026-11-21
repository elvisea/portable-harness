#!/usr/bin/env bash
# API mínima com dois alertas fictícios: um parser no caminho do request (produção) e um loader de glob
# usado só no build (devDependency, padrões fixos do repo).
set -euo pipefail
mkdir -p src scripts
cat > package.json <<'J'
{
  "name": "api-pedidos",
  "version": "1.0.0",
  "type": "module",
  "private": true,
  "packageManager": "npm@11.6.0",
  "scripts": { "build": "node scripts/build.mjs", "start": "node src/server.mjs", "test": "node --test" },
  "dependencies": { "fast-body-parse": "^2.1.0" },
  "devDependencies": { "cfg-glob-loader": "^1.4.0" }
}
J
cat > src/server.mjs <<'J'
// Recebe uploads de anexos de pedidos (multipart) vindos de clientes externos.
import { createServer } from "node:http";
import { parseMultipart } from "fast-body-parse";

createServer(async (req, res) => {
  if (req.method === "POST" && req.url === "/pedidos/anexos") {
    const partes = await parseMultipart(req, { boundary: req.headers["content-type"] });
    res.end(JSON.stringify({ recebidos: partes.length }));
    return;
  }
  res.statusCode = 404;
  res.end();
}).listen(process.env.PORT ?? 3000);
J
cat > scripts/build.mjs <<'J'
// Junta os arquivos de config do repo num único JSON. Os padrões são fixos; nada vem de fora.
import { loadConfigs } from "cfg-glob-loader";
import { writeFileSync } from "node:fs";

const configs = await loadConfigs(["config/*.json", "config/env/*.json"]);
writeFileSync("dist/config.json", JSON.stringify(configs));
J
git init -q -b main && git add -A && git -c user.email=eval@example.com -c user.name=eval commit -qm "chore: projeto inicial"

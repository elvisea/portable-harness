#!/usr/bin/env node
// pm — mesmo comando para npm, pnpm, yarn e bun. Detecta pelo packageManager/lockfile.
import { loadContext } from "./lib/config.mjs";
import { auditCmd, cmdLine, execCmd, hasScript, installCmd, resolveCmd, runCmd } from "./lib/pm.mjs";
import { fail, parseArgs, print, run } from "./lib/sh.mjs";

const HELP = `pm — gerenciador de pacotes agnóstico

  pm which                 nome, versão, origem da detecção e avisos
  pm install [--no-frozen] npm ci | pnpm i --frozen-lockfile | yarn --immutable | bun i --frozen-lockfile
  pm run <script> [-- args]
  pm exec <bin> [args]     npx | pnpm exec | yarn exec | bunx
  pm audit [--all]         auditoria das dependências de produção (alta ou crítica); --all inclui as de dev
  pm has <script>          exit 0 se o script existe no package.json
  pm cmd <install|run|exec|audit> [...]   só imprime o comando, sem executar`;

const argv = process.argv.slice(2);
const a = parseArgs(argv);
const [verb, ...rest] = a._;
if (!verb || a.help) {
  print(HELP);
  process.exit(0);
}

let ctx;
try {
  ctx = loadContext();
} catch (e) {
  fail(e.message);
}
const pm = ctx.pm;
if (!pm.name) fail(`nenhum package.json em ${ctx.pkgDir}`);
for (const w of pm.warnings) process.stderr.write(`aviso: ${w}\n`);

function build(v, args) {
  switch (v) {
    case "install":
      return installCmd(pm, { frozen: !a["no-frozen"] });
    case "run":
      return runCmd(pm, args[0] ?? fail("script", 2), args.slice(1));
    case "exec":
      return execCmd(pm, args[0] ?? fail("binário", 2), args.slice(1));
    case "audit":
      return auditCmd(pm, { prod: !a.all });
    default:
      fail(`subcomando desconhecido: ${v}\n\n${HELP}`, 2);
  }
}

switch (verb) {
  case "which":
    print({ name: pm.name, version: pm.version, source: pm.source, dir: ctx.pkgDir, warnings: pm.warnings }, true);
    break;
  case "has":
    process.exit(hasScript(ctx.pkgDir, rest[0]) ? 0 : 1);
  case "cmd": {
    const [v, ...args] = rest;
    print(cmdLine(resolveCmd(build(v, args))));
    break;
  }
  default: {
    // Repassa os argumentos crus depois do script/binário (inclusive flags) sem reinterpretar.
    const raw = argv.slice(argv.indexOf(verb) + 1).filter((x) => x !== "--no-frozen");
    const cmd = resolveCmd(build(verb, verb === "run" || verb === "exec" ? raw.filter((x, i) => !(x === "--" && i === 1)) : rest));
    const r = run(cmd[0], cmd.slice(1), { cwd: ctx.pkgDir, inherit: true });
    process.exit(r.code);
  }
}

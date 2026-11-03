#!/usr/bin/env node
// pm — mesmo comando para npm, pnpm, yarn e bun. Detecta pelo packageManager/lockfile.
import { loadContext } from "./lib/config.mjs";
import { auditCmd, cmdLine, dlxCmd, execCmd, hasScript, installCmd, packageDirFor, resolveCmd, runCmd } from "./lib/pm.mjs";
import { fail, parseArgs, print, run } from "./lib/sh.mjs";

const HELP = `pm — gerenciador de pacotes agnóstico

  pm which                 nome, versão, origem da detecção e avisos
  pm install [--no-frozen] npm ci | pnpm i --frozen-lockfile | yarn --immutable | bun i --frozen-lockfile
  pm run <script> [-- args]
  pm exec <bin> [args]     npx | pnpm exec | yarn exec | bunx
  pm dlx <pacote> [args]   baixa e roda sem instalar: npx --yes | pnpm dlx | yarn dlx | bunx (Yarn 1: npx --yes)
  pm --filter <pkg> run|exec …   no pacote <pkg> do workspace (repita para mais de um; yarn: um só)
  pm --root run|exec …           na raiz do projeto, de qualquer pasta (ex.: turbo prune)
  pm audit [--all]         auditoria das dependências de produção (alta ou crítica); --all inclui as de dev
  pm has <script>          exit 0 se o script existe no package.json
  pm cmd <install|run|exec|dlx|audit> [...]   só imprime o comando, sem executar

run, exec e has agem no package.json mais próximo da pasta atual (dentro do projeto), como o
npm e o pnpm fazem num workspace; com --filter ou --root, a partir da raiz do projeto.`;

// --filter/-F, --root e --help só antes do script ou binário: o que vem depois é repassado cru.
const argv = [];
const filter = [];
let root = false;
let help = false;
const pkgName = (v) => (v && !v.startsWith("-") ? v : fail("--filter sem pacote", 2));
for (let i = 2; i < process.argv.length; i++) {
  const x = process.argv[i];
  const pos = argv.filter((y) => !y.startsWith("-"));
  const beforeTarget = pos.length < (pos[0] === "cmd" ? 3 : 2);
  if (!beforeTarget) argv.push(x);
  else if (x === "--filter" || x === "-F") filter.push(pkgName(process.argv[++i]));
  else if (x.startsWith("--filter=")) filter.push(pkgName(x.slice("--filter=".length)));
  else if (x === "--root") root = true;
  else if (x === "--help" || x === "-h") help = true;
  else argv.push(x);
}
const a = parseArgs(argv);
const [verb, ...rest] = a._;
if (!verb || help) {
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
if (filter.length && !["run", "exec", "cmd"].includes(verb)) fail("--filter vale só para run e exec", 2);
const local = packageDirFor(process.cwd(), ctx.pkgDir);
// Com --filter, o gerenciador escolhe o pacote a partir da raiz do workspace; --root força a raiz.
const cwd = filter.length || root ? ctx.pkgDir : local;

function build(v, args) {
  if (filter.length && v !== "run" && v !== "exec") fail("--filter vale só para run e exec", 2);
  try {
    return command(v, args);
  } catch (e) {
    fail(e.message, 2);
  }
}

function command(v, args) {
  switch (v) {
    case "install":
      return installCmd(pm, { frozen: !a["no-frozen"] });
    case "run":
      return runCmd(pm, args[0] ?? fail("script", 2), args.slice(1), { filter });
    case "exec":
      return execCmd(pm, args[0] ?? fail("binário", 2), args.slice(1), { filter });
    case "dlx":
      return dlxCmd(pm, args[0] ?? fail("pacote", 2), args.slice(1));
    case "audit":
      return auditCmd(pm, { prod: !a.all });
    default:
      fail(`subcomando desconhecido: ${v}\n\n${HELP}`, 2);
  }
}

// Em run, exec e dlx, repassa os argumentos crus depois do script/binário (inclusive flags) sem reinterpretar.
function argsOf(v, from, parsed) {
  if (v !== "run" && v !== "exec" && v !== "dlx") return parsed;
  const raw = argv.slice(argv.indexOf(v, from) + 1).filter((x) => x !== "--no-frozen");
  return raw.filter((x, i) => !(x === "--" && i === 1));
}

switch (verb) {
  case "which":
    print({ name: pm.name, version: pm.version, source: pm.source, dir: ctx.pkgDir, package: local, warnings: pm.warnings }, true);
    break;
  case "has":
    process.exit(hasScript(local, rest[0]) ? 0 : 1);
  case "cmd": {
    const v = rest[0];
    print(cmdLine(resolveCmd(build(v, argsOf(v, argv.indexOf(verb) + 1, rest.slice(1))))));
    break;
  }
  default: {
    const cmd = resolveCmd(build(verb, argsOf(verb, 0, rest)));
    // install e audit agem no projeto inteiro; run, exec e dlx, no pacote.
    const r = run(cmd[0], cmd.slice(1), { cwd: ["run", "exec", "dlx"].includes(verb) ? cwd : ctx.pkgDir, inherit: true });
    process.exit(r.code);
  }
}

// Git hooks do harness: a regra crítica vale no git, para qualquer agente e no terminal (ADR 0013).
// pre-push recusa push na produção/integração; commit-msg exige Conventional Commits com os escopos do projeto.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./sh.mjs";

export const HOOKS = ["pre-push", "commit-msg"];
export const MARK = "# agent-harness: hook gerado";
// O hook que o projeto já tinha é preservado com este sufixo e roda depois do do harness.
export const CHAINED = ".pre-harness";
export const TYPES = ["feat", "fix", "perf", "refactor", "test", "docs", "style", "chore", "ci", "build", "revert"];

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "githook.mjs");
const ZERO = /^0+$/;

/** Branches em que nunca se dá push direto: produção e integração da config. */
export function protectedBranches(branches = {}) {
  return [...new Set([branches.production ?? "main", branches.integration].filter(Boolean))];
}

/**
 * Escopos da tabela do `.harness/scopes.md` (primeira coluna, entre crases). `null` = não conferir:
 * arquivo ausente, tabela vazia ou com a linha `…` (lista aberta para módulos e features do projeto).
 */
export function parseScopes(md) {
  if (!md) return null;
  const scopes = [];
  for (const line of md.split("\n")) {
    const m = line.match(/^\|\s*`([^`]+)`\s*\|/);
    if (!m) continue;
    if (/^(…|\.\.\.)$/.test(m[1].trim())) return null;
    scopes.push(m[1].trim());
  }
  return scopes.length ? scopes : null;
}

// Mensagens que o próprio git gera: merge, revert e fixup!/squash!/amend!.
const GIT_GENERATED = /^(Merge (branch|branches|remote-tracking branch|tag|commit|pull request) |Merge '|Revert "|(fixup|squash|amend)! )/;

/** Devolve o motivo da recusa ou null. `commentChar` = core.commentChar (o hook recebe a mensagem com os comentários). */
export function checkCommitMsg(text, scopes = null, commentChar = "#") {
  const subject = (text ?? "").split("\n").find((l) => l.trim() && !l.startsWith(commentChar))?.trim() ?? "";
  if (!subject) return "mensagem de commit vazia";
  if (GIT_GENERATED.test(subject)) return null;
  const m = subject.match(/^([a-z]+)(?:\(([^)]+)\))?(!)?: \S/);
  if (!m) return `"${subject}" não segue Conventional Commits: tipo(escopo): descrição`;
  if (!TYPES.includes(m[1])) return `tipo "${m[1]}" desconhecido; use um de: ${TYPES.join(", ")}`;
  if (m[2] && scopes && !scopes.includes(m[2])) return `escopo "${m[2]}" fora do .harness/scopes.md; use um de: ${scopes.join(", ")}`;
  return null;
}

/**
 * Linhas do stdin do pre-push: `<ref local> <sha local> <ref remota> <sha remota>`. Recusa criar, atualizar
 * (com ou sem --force) e apagar branch protegida no remoto. Devolve o motivo ou null.
 */
export function checkPush(stdin, protectedList) {
  for (const line of (stdin ?? "").split("\n")) {
    const [, localSha, remoteRef] = line.trim().split(/\s+/);
    const branch = remoteRef?.match(/^refs\/heads\/(.+)$/)?.[1];
    if (!branch || !protectedList.includes(branch)) continue;
    const what = ZERO.test(localSha ?? "") ? "apagar" : "push direto em";
    return `${what} ${branch} é recusado: mudanças entram por PR (forge pr create)`;
  }
  return null;
}

/**
 * core.hooksPath configurado (husky, pre-commit, lefthook, pasta global): a pasta é de outra ferramenta ou de
 * outros repos, e o harness não instala nada nela.
 */
export function foreignHooksPath(root) {
  const r = run("git", ["config", "--get", "core.hooksPath"], { cwd: root });
  return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

/** Pasta de hooks do repo, a mesma em todos os worktrees. */
export function hooksDir(root) {
  const r = run("git", ["rev-parse", "--git-path", "hooks"], { cwd: root });
  if (r.code !== 0) return null;
  const p = r.stdout.trim();
  return isAbsolute(p) ? p : resolve(root, p);
}

/**
 * Wrapper em sh: roda o githook.mjs do harness e, se passar, o hook que o projeto já tinha. `script` absoluto
 * aponta para o clone do harness (modo plugins); relativo, para a cópia versionada no repo (modo sync), achada
 * pela raiz do checkout: vale em qualquer máquina, caminho e worktree.
 */
export function renderHook(name, script = SCRIPT) {
  const q = isAbsolute(script) ? `'${script.replace(/'/g, `'\\''`)}'` : `"$(git rev-parse --show-toplevel)/${script}"`;
  const chained = `"$(dirname "$0")/${name}${CHAINED}"`;
  // Sem a cópia nesta branch (ainda não recebeu o sync), .git/hooks é o mesmo de todas as branches: bloquear
  // aqui travaria todo commit nela. Avisa e segue, porque a proteção volta quando a cópia chega por merge.
  const missing = isAbsolute(script)
    ? `[ -f ${q} ] || { echo "harness: ${script} não existe; rode harness sync --yes" >&2; exit 1; }`
    : `[ -f ${q} ] || { echo "aviso: harness: esta branch ainda não tem ${script}; hook ${name} do harness não rodou" >&2; exit 0; }`;
  const body =
    name === "pre-push"
      ? `input=$(cat)\nprintf '%s\\n' "$input" | node ${q} ${name} "$@" || exit $?\n[ -x ${chained} ] && { printf '%s\\n' "$input" | ${chained} "$@" || exit $?; }`
      : `node ${q} ${name} "$@" || exit $?\n[ -x ${chained} ] && { ${chained} "$@" || exit $?; }`;
  return `#!/bin/sh
${MARK} por \`harness init\`/\`harness sync\`; não edite. O hook anterior do projeto, se havia, está em ${name}${CHAINED}.
${missing}
${body}
exit 0
`;
}

/** Instala (ou atualiza) os hooks. Hook alheio vira `<nome>.pre-harness` e continua rodando. */
export function installHooks(root, { script = SCRIPT, dryRun = false } = {}) {
  const hooksPath = foreignHooksPath(root);
  if (hooksPath) return [{ name: "pre-push, commit-msg", action: "skip", reason: `core.hooksPath=${hooksPath}` }];
  const dir = hooksDir(root);
  if (!dir) return [];
  const out = [];
  for (const name of HOOKS) {
    const file = join(dir, name);
    const want = renderHook(name, script);
    const cur = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (cur === want) continue;
    const foreign = cur !== null && !cur.includes(MARK);
    // Outra ferramenta regenerou o hook depois do encadeamento: não sobrescreve nenhum dos dois.
    if (foreign && existsSync(file + CHAINED)) {
      out.push({ name, file, action: "conflict", reason: `${name} e ${name}${CHAINED} são do projeto: junte à mão e apague um deles` });
      continue;
    }
    out.push({ name, file, action: cur === null ? "create" : foreign ? "chain" : "update" });
    if (dryRun) continue;
    mkdirSync(dir, { recursive: true });
    if (foreign) renameSync(file, file + CHAINED);
    writeFileSync(file, want);
    chmodSync(file, 0o755);
  }
  return out;
}

/** Linha do plano do `harness init`/`sync`. */
export function hookLine({ name, action, reason }) {
  if (reason) return `aviso: hooks ${name} não instalados (${reason})`;
  const verb = { create: "criar", update: "atualizar", chain: "encadear" }[action];
  return `${`hook ${verb}`.padEnd(9)} ${name}${action === "chain" ? ` (o atual vira ${name}${CHAINED})` : ""}`;
}

/** Para o doctor: [{ name, ok, detail }] de cada hook. */
export function hooksStatus(root, script = SCRIPT) {
  const hooksPath = foreignHooksPath(root);
  if (hooksPath) return [{ name: "aviso: git hooks do harness", ok: false, detail: `core.hooksPath=${hooksPath} é de outra ferramenta: chame ${script} pre-push|commit-msg de lá (docs/hooks.md)` }];
  const dir = hooksDir(root);
  return HOOKS.map((hook) => {
    const name = `git hook ${hook}`;
    const file = dir && join(dir, hook);
    const cur = file && existsSync(file) ? readFileSync(file, "utf8") : null;
    if (!cur) return { name, ok: false, detail: "ausente: rode harness sync --yes" };
    if (!cur.includes(MARK)) return { name, ok: false, detail: `${file} é do projeto: rode harness sync --yes (ele passa a rodar depois do do harness)` };
    if (cur !== renderHook(hook, script)) return { name, ok: false, detail: "desatualizado: rode harness sync --yes" };
    return { name, ok: true, detail: existsSync(file + CHAINED) ? `encadeia ${hook}${CHAINED}` : "" };
  });
}

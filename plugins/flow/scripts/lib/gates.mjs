// Resolve a lista de gates (checagens determinísticas) a partir do package.json e do .harness/config.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execCmd, readPackageJson, runCmd } from "./pm.mjs";
import { run } from "./sh.mjs";
import { structureOn } from "./structure.mjs";
import { INFRA_GATES, INFRA_ORDER, detectInfraGate } from "./infra-gates.mjs";

// Para cada gate, os nomes de script aceitos, em ordem de preferência.
export const CANDIDATES = {
  security: ["security:check", "audit:check"],
  format: ["format:check", "prettier:check", "fmt:check", "check:format"],
  lint: ["lint:check", "lint"],
  duplication: ["dup:check"],
  typecheck: ["typecheck", "type-check", "types", "tsc", "check:types"],
  // test:run/test:ci rodam uma vez; "test" às vezes é watch (vitest), por isso vem por último.
  test: ["test:unit", "test:run", "test:ci", "test"],
  build: ["build"],
};
export const ORDER = ["security", "format", "lint", "architecture", "duplication", "typecheck", "test", "build"];

// Gate embutido: roda o layers.mjs do próprio harness pelo node, sem depender de binário no PATH.
const LAYERS = join(dirname(fileURLToPath(import.meta.url)), "..", "layers.mjs");
// Gate `security` embutido quando há deps.auditIgnore e o projeto não tem script: o `pm audit` com as exceções.
const PM = join(dirname(fileURLToPath(import.meta.url)), "..", "pm.mjs");

const NPM_PLACEHOLDER_TEST = /no test specified/;
const MUTATING = /--fix\b|--write\b|(^|\s)-w(\s|$)/;
// `biome lint` não confere a ordem dos imports (assist); o `biome ci` da CI confere.
const BIOME_LINT_ONLY = /\bbiome\s+lint\b/;
// O Biome só reprova em erro: sem --error-on-warnings, aviso de lint passa no gate e na CI e se acumula.
const BIOME_CHECK = /\bbiome\s+(check|ci)\b/;
const ERROR_ON_WARNINGS = /--error-on-warnings\b/;

/**
 * Achados de um `layers` que passou (exit 0), lidos do resumo "layers: N erro(s), M aviso(s)". Em modo warn,
 * achado marcado erro também não falha, então os dois contam. Sem o resumo, 0.
 */
export function layersFindings(output) {
  const m = String(output).match(/^layers: (\d+) erro\(s\), (\d+) aviso\(s\)/m);
  return m ? Number(m[1]) + Number(m[2]) : 0;
}

/**
 * Devolve [{ name, cmd: [bin, ...args], source }]. Gates ausentes são omitidos com motivo em `skipped`;
 * gate que pode passar onde a CI falha entra com aviso em `warnings`.
 * cfg.steps (opcional) substitui a detecção: itens "nome-do-gate", "script:<nome>" ou { name, run: [..] }.
 * architecture (opcional): `.harness/config.json → architecture`; com dataLayer, nest ou next em error|warn, entra
 * o gate `architecture`. Sem a chave, o gate não aparece nem como pulado.
 * duplication (opcional): script `dup:check`; sem ele, só aparece como pulado se estiver em cfg.steps.
 * Sem package.json e sem cfg.steps, valem os gates de infra (INFRA_ORDER, em infra-gates.mjs).
 * cfg.duplication.mode: warn (padrão) marca o gate com `warnOnly`: exit 1 lista os clones sem reprovar, e o gate fica
 * fora do CI gerado. error reprova; off desliga. `script:dup:check` em cfg.steps ignora o mode.
 * auditIgnore (opcional): `.harness/config.json → deps.auditIgnore`. Com exceções e sem script de security, o gate
 * `security` vira o `pm audit` do harness, que as aplica e falha com exceção vencida. Script próprio continua valendo.
 */
export function resolveGates(dir, pm, cfg = {}, architecture = null, { infraDetect = detectInfraGate, auditIgnore = null } = {}) {
  const hasPkg = Boolean(readPackageJson(dir));
  const pkg = readPackageJson(dir) ?? { scripts: {} };
  const scripts = pkg.scripts ?? {};
  const gates = [];
  const skipped = [];
  const warnings = [];

  const fromScript = (name, script) => ({ name, cmd: runCmd(pm, script), source: `script ${script}` });

  const detect = (name) => {
    // Gates de infra (secrets, shell, compose, ansible, actions): padrão em repo sem package.json; em repo com
    // package.json, só quando listados em gates.steps. Ferramenta ausente: pulado com aviso, não falha.
    if (INFRA_GATES.has(name) && !scripts[name]) {
      const r = infraDetect(name, dir);
      if (r?.skip) skipped.push({ name, reason: r.skip });
      return r?.gate ?? null;
    }
    if (name === "architecture") {
      const on = ["dataLayer", "nest", "next"].filter((k) => (architecture?.[k]?.mode ?? "off") !== "off" || (k !== "dataLayer" && structureOn(architecture?.[k])));
      if (!on.length) return null;
      const mode = on.some((k) => architecture[k].mode === "error" || Object.values(architecture[k].rules ?? {}).includes("error")) ? "error" : "warn";
      return { name, cmd: [process.execPath, LAYERS], display: `layers (${mode})`, source: on.map((k) => `architecture.${k}`).join(" + "), countWarnings: layersFindings };
    }
    const dupMode = cfg.duplication?.mode ?? "warn";
    if (name === "duplication" && dupMode === "off") return null;
    if (name === "duplication" && !["warn", "error"].includes(dupMode)) warnings.push(`gates.duplication.mode "${dupMode}" é inválido: vale warn`);
    const names = CANDIDATES[name] ?? [name];
    const usable = (s) => scripts[s] && !(name === "test" && NPM_PLACEHOLDER_TEST.test(scripts[s]));
    // Gate nunca altera arquivos: script com --fix/--write (ex.: "lint" padrão do NestJS) não serve.
    const mutating = names.filter((s) => usable(s) && MUTATING.test(scripts[s]));
    const script = names.find((s) => usable(s) && !MUTATING.test(scripts[s]));
    if (script) {
      if (name === "lint" && BIOME_LINT_ONLY.test(scripts[script])) {
        warnings.push(`"${script}" roda \`biome lint\`, que não confere a ordem dos imports como o \`biome ci\`: troque por \`biome check --error-on-warnings .\``);
      }
      if (name === "lint" && BIOME_CHECK.test(scripts[script]) && !ERROR_ON_WARNINGS.test(scripts[script])) {
        warnings.push(`"${script}" roda o Biome sem --error-on-warnings: aviso de lint não reprova o gate nem a CI. Zere os avisos e use \`biome check --error-on-warnings .\``);
      }
      if (name === "security" && Array.isArray(auditIgnore) && auditIgnore.length) {
        warnings.push(`"${script}" não lê deps.auditIgnore: as exceções valem no \`pm audit\` e no passo Audit do CI gerado. Troque o script pelo \`pm audit\` ou aplique as exceções nele`);
      }
      if (name === "duplication" && dupMode !== "error") return { ...fromScript(name, script), warnOnly: true };
      return fromScript(name, script);
    }
    if (name === "security" && Array.isArray(auditIgnore) && auditIgnore.length && !mutating.length) {
      return { name, cmd: [process.execPath, PM, "audit"], display: "pm audit (deps.auditIgnore)", source: "pm audit com deps.auditIgnore" };
    }
    if (mutating.length) {
      skipped.push({ name, reason: `"${mutating[0]}" altera arquivos (${scripts[mutating[0]].match(MUTATING)[0]}); crie um ${names[0]} sem ele` });
      return null;
    }
    if (name === "typecheck" && existsSync(join(dir, "tsconfig.json"))) {
      const tsc = execCmd(pm, "tsc", ["--noEmit", "-p", "tsconfig.json"]);
      // Next ≥ 15.5 gera tipos globais (LayoutProps, PageProps, rotas tipadas) em .next/types:
      // sem `next typegen` antes, o tsc falha num checkout limpo (CI).
      const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
      if (deps.next) {
        const typegen = execCmd(pm, "next", ["typegen"]);
        const line = `${typegen.join(" ")} && ${tsc.join(" ")}`;
        return { name, cmd: ["sh", "-c", line], display: line, steps: [typegen, tsc], source: "next typegen + tsc --noEmit (sem script; sugestão: script typecheck)" };
      }
      return { name, cmd: tsc, source: "tsc --noEmit (sem script)" };
    }
    if (name === "duplication" && !cfg.steps) return null;
    skipped.push({ name, reason: `nenhum script entre ${(CANDIDATES[name] ?? [name]).join(", ")}` });
    return null;
  };

  const steps = cfg.steps ?? (hasPkg || pm?.name ? ORDER : INFRA_ORDER);
  for (const s of steps) {
    if (typeof s === "object") gates.push({ name: s.name, cmd: s.run, source: ".harness/config.json" });
    else if (s.startsWith("script:")) gates.push(fromScript(s.slice(7), s.slice(7)));
    else {
      const g = detect(s);
      if (g) gates.push(g);
    }
  }
  for (const extra of cfg.extra ?? []) {
    const [bin, ...args] = Array.isArray(extra) ? extra : extra.split(/\s+/);
    gates.push({ name: bin, cmd: execCmd(pm, bin, args), source: ".harness/config.json extra" });
  }
  return { gates, skipped, warnings };
}

/** Filtra por --fast / --only / --skip. */
export function selectGates(gates, { fast, only, skip, fastList = ["typecheck"] }) {
  let out = gates;
  if (fast) out = out.filter((g) => fastList.includes(g.name));
  if (only) out = out.filter((g) => only.includes(g.name));
  if (skip) out = out.filter((g) => !skip.includes(g.name));
  return out;
}

// ---------- estado por SHA ----------
// O último resultado do gates fica em .harness/state/last-gates.json do worktree (fora do git). Ele vale para o
// SHA em que rodou: commit novo, árvore suja na hora da execução ou seleção parcial não contam como verde.
// Gate warnOnly com exit 1 fica `ok` com `warned`: conta como verde e continua visível; qualquer outro exit reprova.
export const STATE_FILE = join(".harness", "state", "last-gates.json");

// Pastas locais do harness (fora do git): não contam como mudança, mesmo antes de o .gitignore ganhá-las.
export const LOCAL_PATHS = [".harness/state", ".harness/journal", ".screens"];

/** SHA do HEAD e mudanças sem commit (linhas do `git status --porcelain`), sem as pastas locais do harness. */
export function headState(root) {
  const sha = run("git", ["rev-parse", "HEAD"], { cwd: root });
  const st = run("git", ["status", "--porcelain", "--untracked-files=normal", "--", ".", ...LOCAL_PATHS.map((p) => `:(exclude)${p}`)], { cwd: root });
  const changes = st.code === 0 ? st.stdout.split("\n").filter(Boolean) : [];
  return { sha: sha.code === 0 ? sha.stdout.trim() : null, dirty: changes.length > 0, changes };
}

/** Grava o resultado. `complete` = seleção padrão (sem --fast/--only/--skip), verde ou vermelha. */
export function writeGatesState(root, { ok, complete, results, head = headState(root), now = new Date() }) {
  const file = join(root, STATE_FILE);
  // Seleção parcial (o `gates --fast` do Stop hook) não apaga o resultado completo do mesmo SHA.
  const prev = readGatesState(root);
  if (!complete && prev?.complete && prev.sha === head.sha) return prev;
  mkdirSync(dirname(file), { recursive: true });
  const state = { sha: head.sha, dirty: head.dirty, ok, complete, results: results.map(({ name, ok, warned, code, secs }) => ({ name, ok, ...(warned && { warned }), code, secs })), at: now.toISOString() };
  writeFileSync(file, JSON.stringify(state, null, 2) + "\n");
  return state;
}

export function readGatesState(root) {
  try {
    return JSON.parse(readFileSync(join(root, STATE_FILE), "utf8"));
  } catch {
    return null;
  }
}

/** Situação do gates para o SHA atual: green | red | stale | dirty | partial | missing. */
export function gatesStatus(state, sha) {
  if (!state) return { status: "missing", detail: "gates nunca rodou neste worktree" };
  const short = (s) => (s ?? "?").slice(0, 7);
  if (state.sha !== sha) return { status: "stale", detail: `último gates em ${short(state.sha)}, HEAD em ${short(sha)}` };
  if (!state.ok) return { status: "red", detail: `falhou: ${state.results.filter((r) => !r.ok).map((r) => r.name).join(", ")}` };
  if (state.dirty) return { status: "dirty", detail: "rodou com mudanças não commitadas: commite e rode de novo" };
  if (!state.complete) return { status: "partial", detail: `só ${state.results.map((r) => r.name).join(", ")}` };
  return { status: "green", detail: `${state.results.map((r) => `${r.name}${r.warned ? " (aviso)" : ""}`).join(", ")} (${state.at})` };
}

/** Para o harness doctor: { name, ok, detail }. Gates fora do verde no HEAD é aviso, não erro. */
export function gatesCheck(root) {
  const { status, detail } = gatesStatus(readGatesState(root), headState(root).sha);
  return { name: status === "green" ? "gates verde no HEAD" : `aviso: gates ${status} no HEAD`, ok: status === "green", detail };
}

// Marcas fortes de falha dos runners (vitest/jest, node:test, tap, tsc, turbo, pytest). Ficam de fora "failed" e
// "error" soltos, que aparecem em resumo de sucesso ("0 failed") e em log de teste que passou.
const FAILURE_LINE = /(^\s*(FAIL|✖|×|not ok)\b|^\s*✗ |AssertionError|\berror TS\d+|^\s*ERROR\b|^\s*E\s{2,}|Traceback \(most recent|^\s*\S*Error: |\b[1-9]\d* (failed|failing)\b)/;

/**
 * Corte da saída de um gate que falhou: as últimas `tail` linhas e, antes delas, as últimas `hits` linhas de
 * falha do trecho omitido (o teste que quebrou costuma ficar no meio, antes do resumo do turbo) (#234).
 */
export function failureExcerpt(output, { tail = 60, hits = 20 } = {}) {
  const lines = output.trim().split("\n");
  if (lines.length <= tail) return { text: lines.join("\n"), omitted: 0, failures: [] };
  const head = lines.slice(0, -tail);
  const found = head.map((l, i) => `${i + 1}: ${l}`).filter((_, i) => FAILURE_LINE.test(head[i]));
  const failures = found.slice(-hits);
  const more = found.length > hits ? [`  … mais ${found.length - hits} antes, no log`] : [];
  const middle = failures.length
    ? [`[linhas de falha no trecho omitido]`, ...more, ...failures.map((l) => `  ${l}`), `[últimas ${tail} linhas]`]
    : [`[… ${head.length} linha(s) omitida(s); últimas ${tail}]`];
  return { text: [...middle, ...lines.slice(-tail)].join("\n"), omitted: head.length, failures };
}

// Resolve a lista de gates (checagens determinísticas) a partir do package.json e do .harness/config.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execCmd, readPackageJson, runCmd } from "./pm.mjs";
import { run } from "./sh.mjs";
import { structureOn } from "./structure.mjs";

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

const NPM_PLACEHOLDER_TEST = /no test specified/;
const MUTATING = /--fix\b|--write\b|(^|\s)-w(\s|$)/;
// `biome lint` não confere a ordem dos imports (assist); o `biome ci` da CI confere.
const BIOME_LINT_ONLY = /\bbiome\s+lint\b/;

/**
 * Devolve [{ name, cmd: [bin, ...args], source }]. Gates ausentes são omitidos com motivo em `skipped`;
 * gate que pode passar onde a CI falha entra com aviso em `warnings`.
 * cfg.steps (opcional) substitui a detecção: itens "nome-do-gate", "script:<nome>" ou { name, run: [..] }.
 * architecture (opcional): `.harness/config.json → architecture`; com dataLayer, nest ou next em error|warn, entra
 * o gate `architecture`. Sem a chave, o gate não aparece nem como pulado.
 * duplication (opcional): script `dup:check`; sem ele, só aparece como pulado se estiver em cfg.steps.
 * cfg.duplication.mode: warn (padrão) marca o gate com `warnOnly`: exit 1 lista os clones sem reprovar, e o gate fica
 * fora do CI gerado. error reprova; off desliga. `script:dup:check` em cfg.steps ignora o mode.
 */
export function resolveGates(dir, pm, cfg = {}, architecture = null) {
  const pkg = readPackageJson(dir) ?? { scripts: {} };
  const scripts = pkg.scripts ?? {};
  const gates = [];
  const skipped = [];
  const warnings = [];

  const fromScript = (name, script) => ({ name, cmd: runCmd(pm, script), source: `script ${script}` });

  const detect = (name) => {
    if (name === "architecture") {
      const on = ["dataLayer", "nest", "next"].filter((k) => (architecture?.[k]?.mode ?? "off") !== "off" || (k !== "dataLayer" && structureOn(architecture?.[k])));
      if (!on.length) return null;
      const mode = on.some((k) => architecture[k].mode === "error" || Object.values(architecture[k].rules ?? {}).includes("error")) ? "error" : "warn";
      return { name, cmd: [process.execPath, LAYERS], display: `layers (${mode})`, source: on.map((k) => `architecture.${k}`).join(" + ") };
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
        warnings.push(`"${script}" roda \`biome lint\`, que não confere a ordem dos imports como o \`biome ci\`: troque por \`biome check .\``);
      }
      if (name === "duplication" && dupMode !== "error") return { ...fromScript(name, script), warnOnly: true };
      return fromScript(name, script);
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

  const steps = cfg.steps ?? ORDER;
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
export const LOCAL_PATHS = [".harness/state", ".harness/journal"];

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

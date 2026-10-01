// Resolve a lista de gates (checagens determinísticas) a partir do package.json e do .harness/config.json.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { execCmd, readPackageJson, runCmd } from "./pm.mjs";

// Para cada gate, os nomes de script aceitos, em ordem de preferência.
export const CANDIDATES = {
  security: ["security:check", "audit:check"],
  format: ["format:check", "prettier:check", "fmt:check", "check:format"],
  lint: ["lint:check", "lint"],
  typecheck: ["typecheck", "type-check", "types", "tsc", "check:types"],
  // test:run/test:ci rodam uma vez; "test" às vezes é watch (vitest), por isso vem por último.
  test: ["test:unit", "test:run", "test:ci", "test"],
  build: ["build"],
};
export const ORDER = ["security", "format", "lint", "typecheck", "test", "build"];

const NPM_PLACEHOLDER_TEST = /no test specified/;
const MUTATING = /--fix\b|--write\b|(^|\s)-w(\s|$)/;

/**
 * Devolve [{ name, cmd: [bin, ...args], source }]. Gates ausentes são omitidos com motivo em `skipped`.
 * cfg.steps (opcional) substitui a detecção: itens "nome-do-gate", "script:<nome>" ou { name, run: [..] }.
 */
export function resolveGates(dir, pm, cfg = {}) {
  const pkg = readPackageJson(dir) ?? { scripts: {} };
  const scripts = pkg.scripts ?? {};
  const gates = [];
  const skipped = [];

  const fromScript = (name, script) => ({ name, cmd: runCmd(pm, script), source: `script ${script}` });

  const detect = (name) => {
    const names = CANDIDATES[name] ?? [name];
    const usable = (s) => scripts[s] && !(name === "test" && NPM_PLACEHOLDER_TEST.test(scripts[s]));
    // Gate nunca altera arquivos: script com --fix/--write (ex.: "lint" padrão do NestJS) não serve.
    const mutating = names.filter((s) => usable(s) && MUTATING.test(scripts[s]));
    const script = names.find((s) => usable(s) && !MUTATING.test(scripts[s]));
    if (script) return fromScript(name, script);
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
  return { gates, skipped };
}

/** Filtra por --fast / --only / --skip. */
export function selectGates(gates, { fast, only, skip, fastList = ["typecheck"] }) {
  let out = gates;
  if (fast) out = out.filter((g) => fastList.includes(g.name));
  if (only) out = out.filter((g) => only.includes(g.name));
  if (skip) out = out.filter((g) => !skip.includes(g.name));
  return out;
}

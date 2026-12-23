// Linhas que o harness garante no .gitignore do projeto (acrescenta as que faltam, nunca remove).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { relevantAdapters, skillHomes } from "./adapters/index.mjs";
import { VENDOR } from "./adapters/shared.mjs";

export const WANT = [".claude/worktrees/", ".claude/settings.local.json", ".harness/state/", ".harness/journal/", ".harness/.findings.jsonl", "/.screens/"];

/** Caminhos gerados no modo sync: formatá-los faria o doctor acusar edição à mão. */
export function formatIgnore(chosen) {
  const adapters = relevantAdapters(chosen);
  return [...skillHomes(adapters).map((h) => h.dir), ...adapters.flatMap((a) => a.generated), VENDOR, ".harness/manifest.json"];
}

/** Conteúdo novo de um arquivo de ignore com as linhas de `want`, ou null se já tem tudo. */
export function ensureLines(root, file, want) {
  const f = join(root, file);
  const cur = existsSync(f) ? readFileSync(f, "utf8") : "";
  const missing = want.filter((w) => !cur.split("\n").some((l) => l.trim() === w));
  if (!missing.length) return null;
  // Bloco do harness que já existe: as linhas novas entram no fim dele, sem um segundo cabeçalho.
  const lines = cur.split("\n");
  const at = lines.findIndex((l) => l.trim() === "# agent-harness");
  if (at >= 0) {
    let end = at + 1;
    while (end < lines.length && lines[end].trim() && !lines[end].startsWith("#")) end++;
    lines.splice(end, 0, ...missing);
    return lines.join("\n");
  }
  return `${cur ? cur.replace(/\n*$/, "\n\n") : ""}# agent-harness\n${missing.join("\n")}\n`;
}

export const gitignoreLines = (root) => ensureLines(root, ".gitignore", WANT);

/** O projeto usa Prettier? Config, ignore próprio ou dependência no package.json. */
export function usesPrettier(root) {
  if (readdirSync(root).some((f) => /^(\.prettierignore|\.prettierrc(\..+)?|prettier\.config\..+)$/.test(f))) return true;
  try {
    const p = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    return Boolean(p.prettier || p.devDependencies?.prettier || p.dependencies?.prettier);
  } catch {
    return false;
  }
}

export const usesBiome = (root) => ["biome.json", "biome.jsonc"].some((f) => existsSync(join(root, f)));

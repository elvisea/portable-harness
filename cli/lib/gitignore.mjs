// Linhas que o harness garante no .gitignore do projeto (acrescenta as que faltam, nunca remove).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const WANT = [".claude/worktrees/", ".claude/settings.local.json", ".harness/state/", ".harness/journal/"];

/** Conteúdo novo do .gitignore, ou null se já tem tudo. */
export function gitignoreLines(root) {
  const f = join(root, ".gitignore");
  const cur = existsSync(f) ? readFileSync(f, "utf8") : "";
  const missing = WANT.filter((w) => !cur.split("\n").some((l) => l.trim() === w));
  if (!missing.length) return null;
  return cur.replace(/\n*$/, "\n") + "\n# agent-harness\n" + missing.join("\n") + "\n";
}

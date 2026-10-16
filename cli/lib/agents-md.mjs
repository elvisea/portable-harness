// AGENTS.md e CLAUDE.md do projeto: o bloco gerenciado entre marcadores e o vínculo CLAUDE.md → AGENTS.md.
import { lstatSync, readlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export const BEGIN = "<!-- BEGIN:agent-harness";
export const END = "<!-- END:agent-harness -->";

/** Substitui o bloco gerenciado no AGENTS.md existente, ou o acrescenta ao fim. */
export function agentsMd(existing, block) {
  if (!existing) return null;
  const i = existing.indexOf(BEGIN);
  const j = existing.indexOf(END);
  if (i >= 0 && j > i) return existing.slice(0, i) + block.trimEnd() + existing.slice(j + END.length);
  return existing.trimEnd() + "\n\n" + block;
}

/**
 * CLAUDE.md e AGENTS.md como o mesmo arquivo via symlink (em qualquer direção, mesmo com o alvo ainda
 * inexistente) equivalem ao @AGENTS.md; escrever no CLAUDE.md sobrescreveria o AGENTS.md.
 */
export function claudeIsAgents(root) {
  const claude = join(root, "CLAUDE.md");
  const agents = join(root, "AGENTS.md");
  return (isSymlink(claude) || isSymlink(agents)) && linkTarget(claude) === linkTarget(agents);
}

/** Destino de um nível do symlink, ou o próprio caminho. */
const linkTarget = (p) => (isSymlink(p) ? resolve(dirname(p), readlinkSync(p)) : p);

export function isSymlink(p) {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

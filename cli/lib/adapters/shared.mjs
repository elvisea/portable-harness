// O que o núcleo do sync e os adapters usam em comum. Nada aqui é de um agente específico.

/** Pasta da cópia do harness no projeto. */
export const VENDOR = ".harness/plugins";
/** Skills num lugar só: Claude Code, OpenCode e Cursor leem daqui. */
export const SKILLS_DIR = ".claude/skills";

/** Frontmatter `---` do início: { head: linhas, body }. */
export function splitFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  return m ? { head: m[1].split("\n"), body: text.slice(m[0].length) } : { head: [], body: text };
}

// O que o núcleo do sync e os adapters usam em comum. Nada aqui é de um agente específico.

/** Pasta da cópia do harness no projeto. */
export const VENDOR = ".harness/plugins";

/** Valor de uma chave do frontmatter em uma linha só; junta o texto em bloco (`>` e `|`). */
export function headValue(head, key) {
  const at = head.findIndex((l) => l.startsWith(`${key}:`));
  if (at < 0) return null;
  const inline = head[at].slice(key.length + 1).trim();
  if (!/^[>|][+-]?$/.test(inline)) return inline;
  const rest = head.slice(at + 1);
  const end = rest.findIndex((l) => /^\S/.test(l));
  return rest.slice(0, end < 0 ? undefined : end).map((l) => l.trim()).filter(Boolean).join(" ");
}

/**
 * Hooks no formato evento → entradas (Claude Code e Codex). Os do projeto no mesmo evento ficam; os do harness,
 * reconhecidos por `mark` no comando, são trocados. A limpeza passa por todos os eventos: plugin que saiu do perfil
 * não deixa hook apontando para script apagado.
 */
export function mergeHooks(cur = {}, hooks, mark) {
  const merged = {};
  for (const [event, entries] of Object.entries(cur)) {
    // Hook a hook: o do projeto pode dividir a mesma entrada (matcher) com o do harness.
    const own = entries.flatMap((e) => {
      const kept = (e.hooks ?? []).filter((h) => !mark.test(h.command ?? ""));
      return kept.length === (e.hooks ?? []).length ? [e] : kept.length ? [{ ...e, hooks: kept }] : [];
    });
    if (own.length || !entries.length) merged[event] = own;
  }
  for (const [event, entries] of Object.entries(hooks)) merged[event] = [...(merged[event] ?? []), ...entries];
  return merged;
}

/** Frontmatter `---` do início: { head: linhas, body }. */
export function splitFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  return m ? { head: m[1].split("\n"), body: text.slice(m[0].length) } : { head: [], body: text };
}

// Proteção dos arquivos do próprio guard e das permissões (Claude Code, OpenCode e Codex): alterá-los pede confirmação.
import { resolve } from "node:path";
import { GUARD_FILE, GUARD_PATH_IN_TEXT, SKILL_FILE, skillGrants } from "./autonomy.mjs";

// Editar o guard ou as permissões das ferramentas desliga ou muda a proteção. Sem esta regra, o OpenCode
// deixaria passar: lá, o que o guard não decide não cai num prompt nativo como no Claude Code.
const DESTRUCTIVE = /(^|[\s;&|(])(rm|mv|truncate|chmod|chown|ln|tee|unlink|shred)(\s|$)|(^|[\s;&|(])(sed|perl)\s+(-[a-zA-Z]*i|--in-place)|(^|[\s;&|(])git\s+(checkout|restore|rm|mv|clean|stash)\b|(^|[\s;&|(])(node|python3?|deno|bun|perl|ruby)\s+-[a-zA-Z]*[ec]\b/;
const COPY_INTO = /(^|[\s;&|(])(cp|rsync|install)\s[^;&|]*\s(['"]?)[^\s'"]*(\.opencode|\.codex|opencode\.jsonc?|\.harness(?!\/(journal|state)\b)|\.claude\/settings)[^\s'"]*\3\s*($|[;&|])/;

/** O comando escreve, apaga ou move um arquivo do guard? Ler (cat, grep, jq, `2>/dev/null`) não conta. */
export function writesGuardFile(command) {
  if (!GUARD_PATH_IN_TEXT.test(command)) return false;
  for (const m of command.matchAll(/(?:^|[^<0-9&>])>>?\s*(['"]?)([^\s'";&|]+)\1/g)) if (GUARD_PATH_IN_TEXT.test(` ${m[2]}`)) return true;
  return DESTRUCTIVE.test(command) || COPY_INTO.test(command);
}

export function guardFileVerdict(toolName, input, ctx) {
  const target = ["Edit", "Write", "MultiEdit", "NotebookEdit"].includes(toolName) ? input.file_path ?? input.notebook_path : null;
  if (target && GUARD_FILE.test(resolve(ctx.cwd ?? ctx.root ?? "/", target))) return { decision: "ask", guard: true, reason: `alterar ${target} muda o guard ou as permissões das ferramentas (o harness sync é quem gera)` };
  if (toolName === "Bash" && writesGuardFile(input.command ?? "")) return { decision: "ask", guard: true, reason: "o comando escreve, apaga ou move um arquivo do guard ou das permissões das ferramentas" };
  return null;
}

/** Edit/Write num SKILL.md cujo texto novo concede ferramenta ou executa comando (o resto do SKILL.md é instrução). */
export function skillWriteGrants(toolName, input, abs) {
  if (toolName === "Read" || !SKILL_FILE.test(abs)) return false;
  const texts = [input.content, input.new_string, input.new_source, ...(Array.isArray(input.edits) ? input.edits.map((e) => e?.new_string) : [])];
  return texts.some((x) => skillGrants(x));
}

// Aprovação de merge pelo chat: o hook lê o transcript da sessão e verifica se a ÚLTIMA mensagem
// humana autoriza o merge daquele PR. Assim o OK fica só no chat (como nos projetos Aerobi) e o hook
// continua garantindo que ele existiu; sem OK, a confirmação do Claude Code aparece como rede.
import { existsSync, readFileSync } from "node:fs";

const NEGATIVE = /\b(n[aã]o|no|nope|espera|espere|aguarde|aguarda|cancela|cancele|pare|stop|ainda n[aã]o)\b/i;
const MERGE_WORD = /\b(mescl\w*|merge\w*|merj\w*|integr\w*)\b/i;
const AFFIRMATIVE = /^\s*(sim|s|ok|okay|pode|pode sim|yes|y|manda|vai|claro|aprovado|autorizo|confirmo|go|segue|beleza|blz)\b/i;

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.filter((c) => c?.type === "text").map((c) => c.text ?? "").join("\n");
  return "";
}

/** Última mensagem humana e o último texto do assistente antes dela. */
export function lastExchange(rows) {
  let human = null;
  let assistantBefore = "";
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (!human && r.type === "user" && !r.isMeta && !r.isSidechain) {
      const isHuman = r.origin ? r.origin.kind === "human" : typeof r.message?.content === "string";
      const t = textOf(r.message?.content).trim();
      if (isHuman && t) human = t;
      continue;
    }
    if (human && r.type === "assistant") {
      const t = textOf(r.message?.content).trim();
      if (t) {
        assistantBefore = t;
        break;
      }
    }
  }
  return { human, assistantBefore };
}

/** A mensagem humana autoriza o merge do PR `n`? */
export function approves({ human, assistantBefore }, n) {
  if (!human || !n) return false;
  const text = human.replace(/<[^>]+>/g, " ");
  if (NEGATIVE.test(text)) return false;
  const nums = [...text.matchAll(/#?\b(\d{1,6})\b/g)].map((m) => m[1]);
  if (nums.length && !nums.includes(String(n))) return false; // falou de outro PR
  const askedAboutThis = MERGE_WORD.test(assistantBefore) && new RegExp(`#${n}\\b`).test(assistantBefore);
  if (MERGE_WORD.test(text) && (nums.includes(String(n)) || askedAboutThis)) return true;
  if (AFFIRMATIVE.test(text) && text.length <= 80 && askedAboutThis) return true;
  return false;
}

export function readTranscript(path) {
  if (!path || !existsSync(path)) return [];
  const rows = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {}
  }
  return rows;
}

export function prNumberFromMerge(joined) {
  return joined.match(/\bpr\s+merge\s+#?(\d+)/)?.[1] ?? joined.match(/\b(?:pulls?|pr)\s+merge\s+#?(\d+)/)?.[1] ?? joined.match(/\/pulls\/(\d+)\/merge/)?.[1] ?? null;
}

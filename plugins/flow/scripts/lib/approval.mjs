// Aprovação de merge pelo chat: o hook lê o transcript da sessão e procura, da mensagem humana mais nova
// para a mais antiga, a primeira que trata do merge daquele PR. Se ela autoriza, o OK vale até o merge,
// mesmo com outras mensagens depois; se manda esperar ou cancelar, não vale. Assim o OK fica só no chat
// e o hook continua garantindo que ele existiu; sem OK, a confirmação do Claude Code aparece como rede.
import { existsSync, readFileSync } from "node:fs";

const NEGATIVE = /\b(n[aã]o|no|nope|espera|espere|aguarde|aguarda|cancela|cancele|pare|stop|ainda n[aã]o)\b/i;
const MERGE_WORD = /\b(mescl\w*|merge\w*|merj\w*|integr\w*)\b/i;
const AFFIRMATIVE = /^\s*(sim|s|ok|okay|pode|pode sim|yes|y|manda|vai|claro|aprovado|autorizo|confirmo|go|segue|beleza|blz)\b/i;

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.filter((c) => c?.type === "text").map((c) => c.text ?? "").join("\n");
  return "";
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

const isHumanRow = (r) => r.type === "user" && !r.isMeta && !r.isSidechain && !r.isCompactSummary && (r.origin ? r.origin.kind === "human" : typeof r.message?.content === "string");

/** Trocas da sessão, da mais nova para a mais antiga: cada mensagem humana e o último texto do assistente antes dela. */
export function exchanges(rows) {
  const out = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    if (!isHumanRow(rows[i])) continue;
    const human = textOf(rows[i].message?.content).trim();
    if (!human) continue;
    let assistantBefore = "";
    for (let j = i - 1; j >= 0 && !assistantBefore; j--) {
      if (isHumanRow(rows[j]) && textOf(rows[j].message?.content).trim()) break;
      if (rows[j].type === "assistant" && !rows[j].isSidechain) assistantBefore = textOf(rows[j].message?.content).trim();
    }
    out.push({ human, assistantBefore });
  }
  return out;
}

/** A mensagem manda esperar ou cancelar o merge do PR `n` (ou todo merge, sem citar número)? */
export function revokes({ human, assistantBefore }, n) {
  const text = (human ?? "").replace(/<[^>]+>/g, " ");
  if (!NEGATIVE.test(text)) return false;
  const nums = [...text.matchAll(/#?\b(\d{1,6})\b/g)].map((m) => m[1]);
  if (nums.includes(String(n))) return true;
  if (nums.length) return false; // falou de outro PR
  const askedAboutThis = MERGE_WORD.test(assistantBefore ?? "") && new RegExp(`#${n}\\b`).test(assistantBefore ?? "");
  return MERGE_WORD.test(text) || askedAboutThis;
}

/**
 * O usuário autorizou o merge do PR `n` nesta sessão e não voltou atrás depois? A troca mais nova que trata
 * do PR decide. Não há corte no último merge: PR já mesclado falha no `forge pr merge` (não está aberto).
 */
export function approvedIn(rows, n) {
  if (!n) return false;
  for (const ex of exchanges(rows)) {
    if (approves(ex, n)) return true;
    if (revokes(ex, n)) return false;
  }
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

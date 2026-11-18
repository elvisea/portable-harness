// Aprovação de merge pelo chat: o hook lê o transcript da sessão e procura, da mensagem humana mais nova
// para a mais antiga, a primeira que trata do merge daquele PR. Se ela autoriza, o OK vale até o merge,
// mesmo com outras mensagens depois; se manda esperar ou cancelar, não vale. Assim o OK fica só no chat
// e o hook continua garantindo que ele existiu; sem OK, a confirmação do Claude Code aparece como rede.
import { existsSync, readFileSync } from "node:fs";

const NEGATIVE = /\b(n[aã]o|no|nope|nem|nunca|never|don'?t|do not|espera|espere|aguarde|aguarda|cancela|cancele|pare|stop|ainda n[aã]o)\b/i;
// Pedido de parar, sem dizer o quê: desfaz o OK de merge mesmo sem citar o PR ou a palavra merge. Na dúvida,
// revoga: o custo é uma confirmação a mais; o contrário é um merge depois de o usuário mandar parar.
const HALT = /\b(esper[ae]\w*|aguard[ae]\w*|cancel[ae]\w*|pare|parar|para tudo|stop|hold|wait|segura\w*|desist\w*|esquece (isso|o merge|o pr)|deixa (aberto|quieto|pra l[aá]|para l[aá])|mudei de ideia|volta atr[aá]s|ainda n[aã]o|not yet|abort\w*)\b|^\s*antes\b/i;
// Números soltos da mensagem (PRs). Não conta o que vem colado em caminho ou nome: feat/11, pull/11, v1.2, node22.
const numbersIn = (text) => [...text.matchAll(/(?<![\w/.-])#?(\d{1,6})(?![\w/.-]*\w)/g)].map((m) => m[1]);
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
  if (NEGATIVE.test(text) || HALT.test(text)) return false;
  if (text.includes("?")) return false; // pergunta ("será que posso mesclar o #11?") não é autorização
  const nums = numbersIn(text);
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

/**
 * A mensagem desfaz o OK do PR `n`? Sim com um pedido de parar ("espera", "cancela", "pare tudo"), citando o PR
 * ou sem número nenhum, e com uma negativa ("não", "don't") que cita o PR ou fala de merge. Um "não" sobre outro
 * assunto ou sobre outro PR não desfaz.
 */
export function revokes({ human, assistantBefore }, n) {
  const text = (human ?? "").replace(/<[^>]+>/g, " ");
  const halt = HALT.test(text);
  if (!halt && !NEGATIVE.test(text)) return false;
  const nums = numbersIn(text);
  if (nums.includes(String(n))) return true;
  if (nums.length) return false; // falou de outro PR
  if (halt) return true; // "espera, achei um bug", "pare tudo": vale para todo merge pendente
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

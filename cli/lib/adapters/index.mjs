// Adapters do modo sync (ADR 0014): um módulo por agente, todos com o mesmo contrato. O núcleo (../distribute.mjs)
// não cita agente: percorre os adapters escolhidos em `distribution.targets`. Agente novo = módulo novo + uma linha
// em ADAPTERS, o id no config.schema.json e, no guard, os caminhos de `protectedPaths` (tests/adapters.test.mjs cobra).
import { claude } from "./claude.mjs";
import { codex } from "./codex.mjs";
import { opencode } from "./opencode.mjs";

/**
 * @typedef {{ status: "supported" | "unsupported" | "unassessed", evidence?: string, note?: string }} Capability
 * @typedef {object} Adapter
 * @property {string} id  valor em distribution.targets
 * @property {string} name  nome para as pessoas
 * @property {boolean} byDefault  entra sem `distribution.targets`; agente novo começa em false, para o sync não mudar projeto que não pediu
 * @property {string | null} testedWith  versão do agente em que as evidências foram colhidas
 * @property {string} where  onde ficam os arquivos dele, para o bloco do AGENTS.md
 * @property {{ dir: string, mention: string }} skills  pasta em que ele acha as skills e o sinal que as chama (`/ship`, `$ship`)
 * @property {string | null} pathVia  o que põe os CLIs no PATH da sessão
 * @property {string[]} generated  caminhos gerados que o formatador do projeto deve ignorar
 * @property {string[]} protectedPaths  arquivos que desligariam a proteção: o guard pede confirmação para mudá-los
 * @property {string[]} [reserved]  nomes de comandos nativos: a skill com um deles ganha o prefixo do plugin
 * @property {Record<string, Capability>} capabilities  uma entrada por chave de CAPABILITIES
 * @property {(c: { name: string, description: string, body: string }) => [string, string]} [command]
 * @property {(a: { name: string, text: string }) => [string, string]} [agent]  text no formato do Claude Code
 * @property {(o: { plugins: string[], copied: Map<string, { content: string | Buffer }>, config: object }) => [string, string][]} [files]
 *   arquivos próprios (plugin do guard, por exemplo); `copied` é o que o núcleo já gerou e `config`, o .harness/config.json
 * @property {{ path: string, bothModes?: boolean, merge: (cur: object, o: { harness: string, plugins: string[] }) => object }} [config]
 *   bothModes: o arquivo também existe no modo plugins; o sync o ajusta mesmo sem o agente nos alvos
 */

/**
 * O que um agente pode oferecer ao harness, por nível: ler as instruções, rodar as ferramentas e estar sujeito à
 * proteção. Ler o AGENTS.md não é estar protegido. Chave nova aqui obriga todos os adapters a se posicionarem.
 */
export const CAPABILITIES = {
  skills: { level: "instruções", label: "Skills do harness" },
  commands: { level: "instruções", label: "Commands disparados pelo usuário" },
  agents: { level: "instruções", label: "Subagents (`code-reviewer`, `evaluator`)" },
  session: { level: "instruções", label: "Contexto no início da sessão" },
  cliPath: { level: "ferramentas", label: "CLIs no PATH da sessão" },
  guard: { level: "proteção", label: "Guard no shell e na edição de arquivos" },
  confirm: { level: "proteção", label: "Confirmação do usuário pedida pelo guard" },
  stopGates: { level: "proteção", label: "Gates rápidos ao encerrar" },
  nativeDeny: { level: "proteção", label: "Bloqueio pelas permissões nativas" },
};

export const ADAPTERS = [claude, opencode, codex];

/** Problemas de um adapter em relação ao contrato (vazio = ok). Suportada sem evidência é palpite, e não passa. */
export function adapterProblems(a) {
  const out = [];
  for (const k of ["id", "name", "where"]) if (typeof a[k] !== "string" || !a[k]) out.push(`${k} ausente`);
  if (typeof a.byDefault !== "boolean") out.push("byDefault ausente");
  if (!a.skills?.dir || !a.skills?.mention) out.push("skills ausente (dir e mention)");
  for (const k of ["generated", "protectedPaths"]) if (!Array.isArray(a[k])) out.push(`${k} ausente`);
  for (const k of Object.keys(CAPABILITIES)) {
    const c = a.capabilities?.[k];
    if (!c) out.push(`capacidade ${k} não declarada (na dúvida, unassessed)`);
    else if (!["supported", "unsupported", "unassessed"].includes(c.status)) out.push(`capacidade ${k}: status inválido (${c.status})`);
    else if (c.status === "supported" && !c.evidence) out.push(`capacidade ${k}: supported sem evidence`);
    else if (c.status !== "supported" && !c.note) out.push(`capacidade ${k}: ${c.status} sem note`);
  }
  for (const k of Object.keys(a.capabilities ?? {})) if (!(k in CAPABILITIES)) out.push(`capacidade desconhecida: ${k}`);
  return out;
}

/**
 * Adapters cujos nomes reservados e caminhos gerados valem num projeto: os padrão e os escolhidos. Os padrão entram
 * mesmo fora dos alvos, para o nome da skill não mudar quando o projeto troca de alvo; um agente novo, só se pedido.
 */
export const relevantAdapters = (chosen = [], registry = ADAPTERS) => registry.filter((a) => a.byDefault || chosen.includes(a));

/** Pastas de skills de um conjunto de adapters, sem repetir. */
export const skillHomes = (adapters) => [...new Map(adapters.map((a) => [a.skills.dir, a.skills])).values()];

/** Lacunas de um agente, em uma linha, para o doctor. */
export function gapsLine(a) {
  const by = (s) => Object.entries(CAPABILITIES).filter(([k]) => a.capabilities[k].status === s).map(([, { label }]) => label.replaceAll("`", ""));
  const parts = [["não suporta", by("unsupported")], ["não avaliado", by("unassessed")]].filter(([, xs]) => xs.length).map(([l, xs]) => `${l}: ${xs.join("; ")}`);
  return `${a.name}${a.testedWith ? ` (testado na ${a.testedWith})` : ""}: ${parts.join(" | ") || "sem lacunas declaradas"}`;
}

const LABEL = { supported: "suportada", unsupported: "não suportada", unassessed: "não avaliada" };

/** Matriz em Markdown: `harness adapters` e docs/adapters.md. */
export function renderMatrix(adapters = ADAPTERS) {
  const row = (cells) => `| ${cells.join(" | ")} |`;
  const notes = adapters.flatMap((a) => [
    "", `### ${a.name}`, "", `Versão testada: ${a.testedWith ?? "não registrada"}. Alvo \`${a.id}\`${a.byDefault ? ", ligado por padrão" : ""}.`, "",
    ...Object.entries(CAPABILITIES).map(([k, { label }]) => {
      const c = a.capabilities[k];
      return `- **${label}** (${LABEL[c.status]}): ${[c.evidence, c.note].filter(Boolean).join(". ")}.`;
    }),
  ]);
  return [
    row(["Nível", "Capacidade", ...adapters.map((a) => a.name)]),
    row(["---", "---", ...adapters.map(() => "---")]),
    ...Object.entries(CAPABILITIES).map(([k, { level, label }]) => row([level, label, ...adapters.map((a) => LABEL[a.capabilities[k].status])])),
    ...notes,
  ].join("\n");
}

// Regras do contract.md (skills/spec/references/contract-rules.md) que dá para conferir sem interpretar o texto.
// Funções puras: recebem o conteúdo dos arquivos e devolvem achados { level, file, line, rule, message }.

export const SURFACES = ["API", "JOB", "UI", "E2E"];
export const PHASE_FILE_BUDGET = 30;
const ID = /^[A-Z][A-Z0-9]*-[A-Z][A-Z0-9_]*-\d{2}$/;
const FIELDS = ["Dado", "Quando", "Então", "Verificar"];
const PREREQ_KINDS = ["Estado", "Fixtures"];

export const RULES = {
  structure: "seções obrigatórias (Pré-requisitos, Gates, Coverage Manifest) e ao menos uma superfície",
  "surface-verification": "toda superfície começa com **Verificação:**",
  "item-id": "ID no formato <PREFIXO>-<CAPACIDADE>-<NN>, prefixo igual ao da superfície",
  "item-duplicate": "IDs únicos no arquivo",
  "item-fields": "todo item tem Dado, Quando, Então e Verificar",
  "item-then-size": "Então com até ~5 linhas, nunca mais de 10",
  "manifest-row": "toda linha do manifest tem AC único e ao menos um item em Coberto por (portão de cobertura)",
  "manifest-unknown": "todo item citado no manifest existe",
  "manifest-orphan": "todo item aparece no manifest",
  "manifest-real-only": "nenhum critério coberto só por itens [provedor-real] (opcionais, não bloqueiam a avaliação)",
  "real-with-script": "aviso: item [provedor-real] não tem linha Roteiro (ele roda sem o modelo falso)",
  "prereq-used-by": "todo Usado por cita itens que existem",
  "prereq-orphan": "toda declaração de Estado ou Fixtures é usada por algum item",
  "prereq-undeclared": "aviso: arquivo citado no Dado, no Quando ou no Roteiro e ausente dos Pré-requisitos (apelido de conta: confira à mão)",
  "plan-unknown": "todo item citado no plan.md existe",
  "plan-missing": "existe plan.md com fases e todo item aparece em alguma delas",
  "plan-budget": `fase com até ~${PHASE_FILE_BUDGET} arquivos (conta o número declarado em "Arquivos (~N)" ou os caminhos da linha)`,
  placeholder: "spec.md, plan.md e contract.md sem sobra literal dos modelos (<texto literal do critério>, <Nome da feature>, <F03>…) nem TODO:, TBD, FIXME, TKTK, ???",
  "ui-a11y": "aviso: contrato com itens UI- sem os itens UI-A11Y- do bloco Acessibilidade e mobile (contract-rules.md § Feature com tela)",
  "vague-term": "aviso: linha do Então ou critério do manifest com adjetivo sem medida (rápido, seguro, intuitivo…) e sem número nem literal",
};

// Sobra de modelo: o texto literal de um placeholder dos modelos da spec (skills/spec/references/ e
// templates/sdd/). Em contrato real, `<…>` também é notação de valor da execução (`<id de ana>`, `<HH:MM>`),
// componente (`<Marca />`) e tag (`<meta name="robots">`), então só o placeholder distinto do modelo conta.
// Os genéricos de uma palavra (`<nome>`, `<id>`) ficam de fora: se confundem com variável. O teste
// tests/sdd.test.mjs confere que todo placeholder dos modelos está numa das duas listas.
export const TEMPLATE_PLACEHOLDERS = [
  "<Componente>",
  "<F01, F02 | nenhuma>",
  "<F03>",
  "<Nome curto>",
  "<Nome da feature>",
  "<O que será implementado e por quê, em termos técnicos. 2 a 4 parágrafos. Não repita o PRD: cite a seção.>",
  "<base da API>",
  "<caminho de fixtures do projeto>",
  "<capacidade>",
  "<dado que F05 vai usar>",
  "<dado vindo de F01: campos principais>",
  "<dependências de features (F01 pronta), libs novas, variáveis de ambiente>",
  "<entrada inválida, concorrência, timeout, dado ausente>",
  "<nome e o que faz. Omita a seção se a feature não toca dados.>",
  '<o que fazer, 1 a 3 frases, sem código. Referencie a spec: "ver spec § 4".>',
  "<o que fica funcionando ao fim desta fase, em 1 a 2 frases.>",
  "<o que fica para outra feature ou versão, com o ID quando houver>",
  "<o que se aceita>",
  "<pasta de mídia>",
  "<rede, sandbox ou mock exigidos por algum item. Omita a subseção se não houver.>",
  "<regra com número concreto>",
  "<resposta, mensagem, estado final>",
  "<rótulos e mensagens que o contrato verifica>",
  "<server/client, formulários, feedback>",
  "<sessão | JWT | pública>",
  "<template de página>",
  "<testes que entram nesta fase: arquivo e casos.>",
  "<texto literal do critério>",
  "<texto literal>",
  "<índice de seed, catálogo de erros, schema, módulo raiz que a fase edita>",
  "<índice, unique, FK com ON DELETE>",
  "<…>",
  "<…mesma estrutura…>",
];
export const GENERIC_PLACEHOLDERS = [
  "<N>",
  "<alternativa>",
  "<arquivo>",
  "<caminho>",
  "<casos>",
  "<escolha>",
  "<f>",
  "<id>",
  "<mecanismo>",
  "<nome>",
  "<nível>",
  "<responsabilidades>",
  "<rota>",
  "<tema>",
];
const MARKER = /(?<![\p{L}\d])(TODO[:(]|FIXME|TBD|TKTK)|\?\?\?/gu;
// Adjetivo de qualidade que não diz quanto. Basta um número, um literal em crase ou um texto entre aspas na
// mesma linha para a medida existir.
const VAGUE = /(?<![\p{L}\d])(rápid[oa]s?|rapidamente|lent[oa]s?|segur[oa]s?|intuitiv[oa]s?|robust[oa]s?|escaláve(?:l|is)|amigáve(?:l|is)|adequad[oa]s?|eficientes?|fácil|fáceis|facilmente)(?![\p{L}\d])/giu;
const MEASURED = /\d|`[^`]+`|"[^"]+"|“[^”]+”/;
const vagueTerms = (text) => (MEASURED.test(text) ? [] : [...text.matchAll(VAGUE)].map((m) => m[1]));

/** Sobras de modelo de um arquivo (fora de bloco de código): { line, found: [trechos] }. */
export function placeholders(text) {
  const out = [];
  let fenced = false;
  text.replace(/\r$/gm, "").split("\n").forEach((t, i) => {
    if (/^\s*(```|~~~)/.test(t)) return void (fenced = !fenced);
    if (fenced) return;
    const found = TEMPLATE_PLACEHOLDERS.filter((p) => t.includes(p));
    // Marcadores só fora de crase: dentro, podem ser texto citado (`grep TODO`).
    t.split("`").forEach((seg, k) => {
      if (!(k % 2)) found.push(...[...seg.matchAll(MARKER)].map((m) => m[0].replace(/[:(]$/, "")));
    });
    if (found.length) out.push({ line: i + 1, found });
  });
  return out;
}

// Arquivo citado num item: nome com extensão comum, sem espaço nem rota HTTP.
const FILE = /^[\w./-]*[\w-]\.(png|jpe?g|gif|webp|heic|svg|pdf|mp4|mov|webm|mp3|wav|ogg|m4a|txt|csv|json|xml|zip|docx?|xlsx?)$/i;
/** O texto cita o apelido entre crases ou como palavra inteira (não dentro de outra palavra ou e-mail). */
const mentions = (text, alias) => text.includes(`\`${alias}\``) || new RegExp(`(^|[^\\w@.-])${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w@-])`).test(text);

// Citação de item (manifest, Usado por, plano): padrão frouxo, para um ID malformado ser apontado pela
// regra item-id, e não sumir da citação e virar "sem cobertura".
const CITED = /^[A-Z][A-Z0-9]*-[A-Z][A-Z0-9_]*-\d+$/;
const ticks = (s) => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const itemIds = (s) => ticks(s).filter((t) => CITED.test(t));

/** Separa o markdown em seções de nível 2: { title, line (1-based), lines: [{ n, text }] }. */
function sections(text) {
  const out = [];
  let cur = { title: "", line: 1, lines: [] };
  let fenced = false;
  text.replace(/\r$/gm, "").split("\n").forEach((t, i) => {
    if (/^\s*(```|~~~)/.test(t)) fenced = !fenced;
    const h = !fenced && /^## (.+?)\s*$/.exec(t);
    if (fenced) cur.lines.push({ n: i + 1, text: t, fenced: true });
    else if (h) {
      out.push(cur);
      cur = { title: h[1], line: i + 1, lines: [] };
    } else cur.lines.push({ n: i + 1, text: t });
  });
  out.push(cur);
  return out;
}

/** Itens (#### `ID` — título) de uma seção de superfície, com os campos achados e as linhas do Então. */
function parseItems(section) {
  const items = [];
  let it = null;
  let inThen = false;
  for (const { n, text, fenced } of section.lines) {
    const h = !fenced && /^#### `([^`]+)`/.exec(text);
    if (h) {
      // [provedor-real] no título: item opcional com o provedor de IA real (contract-rules.md § Feature de IA)
      it = { id: h[1], line: n, fields: new Set(), then: 0, thenLines: [], body: [], realProvider: /\[provedor-real\]/.test(text) };
      items.push(it);
      inThen = false;
      continue;
    }
    if (!fenced && /^#{1,4} /.test(text)) {
      it = null;
      continue;
    }
    if (!it) continue;
    it.body.push(text);
    const f = /^- \*\*([^*:]+):\*\*/.exec(text);
    if (f) {
      it.fields.add(f[1].trim());
      inThen = f[1].trim() === "Então";
    } else if (inThen && /^\s+- /.test(text)) {
      it.then++;
      it.thenLines.push({ n, text });
    }
  }
  for (const i of items) i.subjective = i.body.some((l) => /^- \*\*Nota:\*\*.*subjetiv/i.test(l));
  return items;
}

/** Células de uma linha de tabela markdown, com ou sem `|` nas pontas. */
const cellsOf = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

/** Linhas de dados da tabela do manifest: { ac (null se a 1ª célula não for um AC), covered: [IDs], line }. */
function parseManifest(section) {
  const rows = [];
  let header = true;
  for (const { n, text } of section.lines) {
    if (!text.includes("|")) {
      if (text.trim()) header = true; // texto fora da tabela: a próxima tabela começa com cabeçalho
      continue;
    }
    const cells = cellsOf(text);
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue; // separador
    if (header) {
      header = false;
      continue;
    }
    const ac = /^AC-[\w-]+$/.test(cells[0]) ? cells[0] : null;
    rows.push({ ac, first: cells[0], criterion: cells.length > 2 ? cells[1] : "", covered: cells.length > 1 ? itemIds(cells.at(-1)) : [], line: n });
  }
  return rows;
}

/** Declarações de Estado e Fixtures: { alias, usedBy: [IDs] | null, line }. */
function parsePrereqs(section) {
  const decls = [];
  let kind = null;
  for (const { n, text } of section.lines) {
    const k = /^\*\*([^*:]+):\*\*/.exec(text);
    if (k) {
      kind = k[1].trim();
      continue;
    }
    if (!PREREQ_KINDS.includes(kind)) continue;
    const d = /^- `([^`]+)`:/.exec(text);
    if (!d) continue;
    const u = /Usado por:(.*)$/.exec(text);
    decls.push({ alias: d[1], usedBy: u ? itemIds(u[1]) : null, line: n });
  }
  return decls;
}

/** Fases do plan.md: { title, line, items: [IDs], files: número estimado | null, budgetNote }. */
export function parsePlan(text) {
  const phases = [];
  let ph = null;
  let fenced = false;
  text.replace(/\r$/gm, "").split("\n").forEach((t, i) => {
    if (/^\s*(```|~~~)/.test(t)) fenced = !fenced;
    if (fenced) return;
    const h = /^## (Fase .+?)\s*$/.exec(t);
    if (h) {
      ph = { title: h[1], line: i + 1, items: [], files: null };
      phases.push(ph);
      return;
    }
    if (/^## /.test(t)) ph = null;
    if (!ph) return;
    const items = /^\*\*Itens do contrato[^*]*:\*\*(.*)$/.exec(t);
    if (items) ph.items.push(...itemIds(items[1]).map((id) => ({ id, line: i + 1 })));
    const files = /^\*\*Arquivos(?: \(~?(\d+)\))?:\*\*(.*)$/.exec(t);
    if (files) ph.files = files[1] ? Number(files[1]) : ticks(files[2]).length;
  });
  return phases;
}

/**
 * Confere contract.md (e plan.md e spec.md, se vierem). Devolve os achados; `error` reprova, `warning` só avisa.
 * @param {{ contract: string, plan?: string, spec?: string }} files
 */
export function checkContract({ contract, plan, spec }) {
  const out = [];
  const add = (level, file, line, rule, message) => out.push({ level, file, line, rule, message });
  const err = (line, rule, message) => add("error", "contract.md", line, rule, message);

  const secs = sections(contract);
  const byTitle = (t) => secs.find((s) => s.title === t);
  for (const t of ["Pré-requisitos", "Gates", "Coverage Manifest"]) if (!byTitle(t)) err(1, "structure", `falta a seção "## ${t}"`);

  // Superfície: seção cujos itens usam o prefixo do título (API, JOB, UI, E2E ou uma nova, como CLI).
  const surfaces = secs.filter((s) => SURFACES.includes(s.title) || s.lines.some((l) => /^#### `/.test(l.text)));
  if (!surfaces.length) err(1, "structure", "nenhuma superfície (## API, ## JOB, ## UI ou ## E2E) com itens");

  const items = [];
  for (const s of surfaces) {
    const first = s.lines.find((l) => l.text.trim());
    if (!first || !/^\*\*Verificação:\*\*/.test(first.text)) err(s.line, "surface-verification", `a superfície "${s.title}" não começa com **Verificação:**`);
    for (const it of parseItems(s)) {
      items.push(it);
      if (!ID.test(it.id)) err(it.line, "item-id", `ID fora do formato <PREFIXO>-<CAPACIDADE>-<NN>: ${it.id}`);
      else if (it.id.split("-")[0] !== s.title) err(it.line, "item-id", `${it.id} está na superfície ${s.title}: o prefixo deve ser ${s.title}-`);
      const missing = FIELDS.filter((f) => !it.fields.has(f));
      if (missing.length) err(it.line, "item-fields", `${it.id} sem ${missing.join(", ")}`);
      if (it.realProvider && it.fields.has("Roteiro")) add("warning", "contract.md", it.line, "real-with-script", `${it.id} é [provedor-real] e tem Roteiro: o item roda sem o modelo falso; tire a linha Roteiro ou o marcador`);
      if (it.then > 10) err(it.line, "item-then-size", `${it.id} tem ${it.then} linhas no Então (máximo 10: provavelmente são duas ações)`);
      else if (it.then > 5) add("warning", "contract.md", it.line, "item-then-size", `${it.id} tem ${it.then} linhas no Então (recomendado até ~5)`);
    }
  }

  const ui = items.filter((it) => it.id.startsWith("UI-"));
  if (ui.length && !ui.some((it) => it.id.startsWith("UI-A11Y-"))) add("warning", "contract.md", ui[0].line, "ui-a11y", "feature com tela sem os itens UI-A11Y- (alvo, fonte, reflow, foco, axe e Lighthouse): regenere com o bloco Acessibilidade e mobile");

  const ids = new Map();
  for (const it of items) {
    if (ids.has(it.id)) err(it.line, "item-duplicate", `${it.id} repetido (primeira vez na linha ${ids.get(it.id)})`);
    else ids.set(it.id, it.line);
  }

  const manifest = byTitle("Coverage Manifest");
  if (manifest) {
    const rows = parseManifest(manifest);
    if (!rows.length) err(manifest.line, "manifest-row", "o Coverage Manifest não tem nenhum critério");
    const seen = new Map();
    const cited = new Set();
    for (const r of rows) {
      if (!r.ac) {
        err(r.line, "manifest-row", `linha do manifest sem AC reconhecível na 1ª coluna ("${r.first}"): o critério ficaria fora do portão de cobertura`);
        continue;
      }
      if (seen.has(r.ac)) err(r.line, "manifest-row", `${r.ac} repetido no manifest (primeira vez na linha ${seen.get(r.ac)})`);
      else seen.set(r.ac, r.line);
      if (!r.covered.length) err(r.line, "manifest-row", `${r.ac} sem cobertura: nenhum item em "Coberto por"`);
      for (const id of r.covered) {
        cited.add(id);
        if (!ids.has(id)) err(r.line, "manifest-unknown", `${r.ac} cita ${id}, que não existe no contrato`);
      }
    }
    for (const [id, line] of ids) if (!cited.has(id)) add("warning", "contract.md", line, "manifest-orphan", `${id} não aparece no Coverage Manifest`);
    const real = new Set(items.filter((it) => it.realProvider).map((it) => it.id));
    for (const r of rows) {
      if (r.ac && r.covered.length && r.covered.every((id) => real.has(id))) err(r.line, "manifest-real-only", `${r.ac} coberto só por item [provedor-real], que é opcional: acrescente um item com o modelo falso e o roteiro`);
    }
    // Critério subjetivo coberto por item-marcador ("Nota: subjetivo") já está tratado como revisão manual.
    const subjective = new Set(items.filter((it) => it.subjective).map((it) => it.id));
    for (const r of rows) {
      const terms = r.ac && !r.covered.some((id) => subjective.has(id)) ? vagueTerms(r.criterion) : [];
      if (terms.length) add("warning", "contract.md", r.line, "vague-term", `${r.ac}: "${terms.join('", "')}" sem medida no critério; peça o número ou o texto esperado (PRD ou issue), ou marque o item como subjetivo`);
    }
  }
  for (const it of items.filter((i) => !i.subjective)) {
    for (const { n, text } of it.thenLines) {
      const terms = vagueTerms(text);
      if (terms.length) add("warning", "contract.md", n, "vague-term", `${it.id}: "${terms.join('", "')}" sem medida no Então; troque por um valor observável (tempo, código, texto) ou use **Nota:** subjetivo; revisão manual`);
    }
  }
  for (const [file, text] of [["contract.md", contract], ["plan.md", plan], ["spec.md", spec]]) {
    if (text === undefined) continue;
    for (const p of placeholders(text)) add("error", file, p.line, "placeholder", `sobra do modelo: ${p.found.join(", ")}; preencha ou remova`);
  }

  const prereqs = byTitle("Pré-requisitos");
  if (prereqs) {
    const bodies = items.map((it) => it.body.join("\n"));
    // "Dado comum" fica fora dos itens: conta como uso também.
    const common = surfaces.flatMap((s) => s.lines.filter((l) => /^\*\*Dado comum:\*\*/.test(l.text)).map((l) => l.text));
    const texts = [...bodies, ...common];
    for (const d of parsePrereqs(prereqs)) {
      for (const id of d.usedBy ?? []) if (!ids.has(id)) err(d.line, "prereq-used-by", `\`${d.alias}\` é "Usado por" ${id}, que não existe no contrato`);
      const used = (d.usedBy ?? []).some((id) => ids.has(id)) || texts.some((b) => mentions(b, d.alias));
      if (!used) err(d.line, "prereq-orphan", `\`${d.alias}\` está declarado mas nenhum item o usa`);
    }
    // Arquivo citado num item (Dado, Quando ou Roteiro) precisa estar declarado em algum lugar dos Pré-requisitos.
    const declared = new Set(ticks(prereqs.lines.map((l) => l.text).join("\n")).flatMap((t) => [t, t.split("/").pop()]));
    for (const it of items) {
      for (const line of it.body.filter((l) => /^- \*\*(Dado|Quando|Roteiro):\*\*/.test(l))) {
        for (const t of ticks(line)) {
          if (FILE.test(t) && !declared.has(t) && !declared.has(t.split("/").pop())) add("warning", "contract.md", it.line, "prereq-undeclared", `${it.id} cita o arquivo \`${t}\`, que não está nos Pré-requisitos: se é fixture, declare (pode ser só um nome, como o de um envio)`);
        }
      }
    }
  }

  if (plan === undefined) add("warning", "plan.md", 1, "plan-missing", "sem plan.md ao lado do contrato");
  else {
    const phases = parsePlan(plan);
    if (!phases.length) add("warning", "plan.md", 1, "plan-missing", 'nenhuma fase ("## Fase N/M — …") no plan.md');
    const planned = new Set();
    for (const ph of phases) {
      for (const { id, line } of ph.items) {
        planned.add(id);
        if (!ids.has(id)) add("error", "plan.md", line, "plan-unknown", `${ph.title} cita ${id}, que não existe no contrato`);
      }
      if (ph.files !== null && ph.files > PHASE_FILE_BUDGET) add("warning", "plan.md", ph.line, "plan-budget", `${ph.title}: ~${ph.files} arquivos, acima do orçamento de ~${PHASE_FILE_BUDGET} (divida por grupo de rotas, telas ou jobs)`);
    }
    if (phases.length) for (const [id, line] of ids) if (!planned.has(id)) add("warning", "contract.md", line, "plan-missing", `${id} não aparece em nenhuma fase do plan.md`);
  }

  return out.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file.localeCompare(b.file)));
}

/** Resumo do contrato: itens por superfície e critérios. */
export function summarizeContract(contract) {
  const secs = sections(contract);
  const bySurface = {};
  for (const s of secs) {
    const n = parseItems(s).length;
    if (n) bySurface[s.title] = n;
  }
  const manifest = secs.find((s) => s.title === "Coverage Manifest");
  return { items: Object.values(bySurface).reduce((a, b) => a + b, 0), bySurface, criteria: manifest ? parseManifest(manifest).length : 0 };
}

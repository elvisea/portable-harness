// Divide o AGENTS.md da raiz em AGENTS.md por pasta: move itens de lista sem reescrever e confere que nenhuma
// linha se perdeu ou duplicou. `agentsSplit` é o `harness agents-split`; as demais funções são puras.
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, normalize, resolve } from "node:path";
import { BEGIN, END, agentsFiles, isSymlink } from "./agents-md.mjs";

export const INDEX_HEADING = "## Instruções por pasta";
const PLACEHOLDER = "- …";
const HEADING = /^#{1,6} /;

/** Itens de lista de nível 0 (com as linhas de continuação indentadas), fora do bloco gerenciado e de código. */
export function listItems(text) {
  const lines = text.split("\n");
  const out = [];
  let section = null;
  let block = false;
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith(BEGIN)) block = true;
    if (block) {
      if (l.includes(END)) block = false;
      continue;
    }
    if (/^(```|~~~)/.test(l)) fence = !fence;
    if (fence) continue;
    if (/^#{2,6} /.test(l)) section = l;
    else if (/^[-*+] /.test(l) && l !== PLACEHOLDER && section !== INDEX_HEADING) {
      // Continuação: linhas indentadas, inclusive depois de linha em branco (2º parágrafo, código do item).
      let j = i + 1;
      for (let k = j; k < lines.length; k++) {
        if (/^\s+\S/.test(lines[k])) j = k + 1;
        else if (lines[k].trim() !== "") break;
      }
      out.push({ start: i, end: j, section, text: lines.slice(i, j).join("\n") });
      i = j - 1;
    }
  }
  return out;
}

/** Itens que vão para cada pasta. Item que casa com duas pastas e padrão que não casa com nada são erro. */
export function assignItems(rootText, folders) {
  const items = listItems(rootText);
  const errors = [];
  const byPath = new Map(folders.map((f) => [f.path, []]));
  for (const f of folders) {
    for (const m of f.match) if (!items.some((it) => it.text.includes(m))) errors.push(`padrão sem item: ${f.path} → "${m}"`);
  }
  for (const it of items) {
    const hits = folders.filter((f) => f.match.some((m) => it.text.includes(m)));
    if (hits.length > 1) errors.push(`linha ${it.start + 1} casa com ${hits.map((h) => h.path).join(" e ")}: ${it.text.split("\n")[0].slice(0, 80)}`);
    else if (hits.length === 1) byPath.get(hits[0].path).push(it);
  }
  if (errors.length) throw new Error(errors.join("\n"));
  return byPath;
}

/** Tira os itens do texto; onde a remoção deixa duas linhas em branco seguidas, fica uma. */
export function removeItems(text, items) {
  const lines = text.split("\n");
  const drop = new Set(items.flatMap((it) => Array.from({ length: it.end - it.start }, (_, k) => it.start + k)));
  const out = [];
  let removed = false;
  lines.forEach((l, k) => {
    if (drop.has(k)) return void (removed = true);
    if (removed && l.trim() === "" && out.at(-1)?.trim() === "") return;
    removed = false;
    out.push(l);
  });
  return out.join("\n");
}

/** Fim da seção que começa na linha `h`: o próximo título ou o bloco gerenciado. */
const sectionEnd = (lines, h) => {
  let fence = false;
  for (let e = h + 1; e < lines.length; e++) {
    if (/^\s*(```|~~~)/.test(lines[e])) fence = !fence;
    else if (!fence && (HEADING.test(lines[e]) || lines[e].startsWith(BEGIN))) return e;
  }
  return lines.length;
};

/** Acrescenta os itens ao AGENTS.md da pasta (novo, pelo template, ou existente), na seção de mesmo título. */
export function addToModule(existing, template, title, items) {
  let lines = (existing ?? template.replaceAll("{{title}}", title)).replace(/\n*$/, "").split("\n");
  for (const it of items) {
    const heading = it.section ?? "## Notas";
    const h = lines.indexOf(heading);
    if (h < 0) {
      lines.push("", heading, "", it.text);
      continue;
    }
    const e = sectionEnd(lines, h);
    const ph = lines.slice(h + 1, e).indexOf(PLACEHOLDER);
    if (ph >= 0) lines.splice(h + 1 + ph, 1, it.text);
    else {
      let last = e - 1;
      while (last > h && lines[last].trim() === "") last--;
      lines.splice(last + 1, 0, ...(last === h ? ["", it.text] : [it.text]));
    }
  }
  if (!existing) lines = dropEmptySections(lines);
  return `${lines.join("\n")}\n`;
}

/** Seções do template que ficaram só com o marcador `- …`. */
function dropEmptySections(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^## /.test(lines[i])) {
      const e = sectionEnd(lines, i);
      const body = lines.slice(i + 1, e).filter((l) => l.trim());
      if (body.length === 1 && body[0] === PLACEHOLDER) {
        i = e - 1;
        continue;
      }
    }
    out.push(lines[i]);
  }
  while (out.at(-1)?.trim() === "") out.pop();
  return out;
}

/** Seção "Instruções por pasta" de um texto (o template da raiz), do título até o próximo `## `. */
export function indexSection(text) {
  const lines = text.split("\n");
  const h = lines.indexOf(INDEX_HEADING);
  if (h < 0) return null;
  let e = h + 1;
  while (e < lines.length && !/^## /.test(lines[e])) e++;
  return lines.slice(h, e).join("\n").trimEnd();
}

/** Garante a seção "Instruções por pasta" (antes dos gotchas ou do bloco) e uma linha da tabela por pasta. */
export function addIndexRows(text, rows, section) {
  const lines = text.split("\n");
  if (!lines.includes(INDEX_HEADING)) {
    let at = lines.findIndex((l) => /^## Gotchas/.test(l));
    if (at < 0) at = lines.findIndex((l) => l.startsWith(BEGIN));
    if (at < 0) at = lines.length;
    lines.splice(at, 0, ...section.split("\n"), "");
  }
  const h = lines.indexOf(INDEX_HEADING);
  const e = sectionEnd(lines, h);
  let last = -1;
  for (let k = h + 1; k < e; k++) if (lines[k].startsWith("|")) last = k;
  if (last < 0) {
    last = e - 1;
    while (last > h && lines[last].trim() === "") last--;
    lines.splice(last + 1, 0, "", "| Pasta | Conteúdo |", "| ----- | -------- |");
    last += 3;
  }
  for (const r of rows) {
    if (lines.slice(h, last + 1).some((l) => l.includes(`\`${r.path}/\``))) continue;
    lines.splice(++last, 0, `| \`${r.path}/\` | ${r.summary} |`);
  }
  return lines.join("\n");
}

/**
 * Linhas de conteúdo de um AGENTS.md: sem as em branco, títulos, tabelas, citações, imports, comentários,
 * o marcador `- …` e o bloco gerenciado. São as que a conferência compara antes e depois.
 */
export function contentLines(text) {
  const out = [];
  let block = false;
  let fence = false;
  for (const raw of text.split("\n")) {
    const l = raw.trimEnd();
    if (l.startsWith(BEGIN)) block = true;
    if (block) {
      if (l.includes(END)) block = false;
      continue;
    }
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (!l.trim() || (!fence && HEADING.test(l)) || /^\s*(\||>|@|<!--)/.test(l) || l === PLACEHOLDER) continue;
    out.push(l);
  }
  return out;
}

/** Diferença de multiconjunto: linha que sumiu, que passou a aparecer mais vezes e que é nova. */
export function compareLines(before, after) {
  const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
  const b = count(before);
  const a = count(after);
  const missing = [];
  const duplicated = [];
  const added = [];
  for (const [l, n] of b) {
    const m = a.get(l) ?? 0;
    if (m < n) missing.push(l);
    else if (m > n) duplicated.push(l);
  }
  for (const l of a.keys()) if (!b.has(l)) added.push(l);
  return { missing, duplicated, added };
}

/**
 * Divisão completa. `folders`: [{ path, title, summary, match: [texto, …] }]; `read(rel)` devolve o arquivo ou null.
 * Devolve os arquivos a gravar, o total de itens movidos e a conferência (que precisa sair vazia).
 */
export function splitAgents({ root = ".", rootText, folders, read, moduleTemplate, rootTemplate }) {
  const byPath = assignItems(rootText, folders);
  const moved = [...byPath.values()].flat();
  const section = indexSection(rootTemplate);
  const newRoot = addIndexRows(removeItems(rootText, moved), folders, section);
  const files = [{ rel: "AGENTS.md", content: newRoot }];
  const before = [...contentLines(rootText)];
  const after = [...contentLines(newRoot)];
  for (const f of folders) {
    const rel = `${f.path}/AGENTS.md`;
    const cur = read(rel);
    const content = addToModule(cur, moduleTemplate, f.title, byPath.get(f.path));
    files.push({ rel, content });
    before.push(...contentLines(cur ?? ""));
    after.push(...contentLines(content));
    // CLAUDE.md symlink para o AGENTS.md já equivale ao @AGENTS.md; escrever nele sobrescreveria o AGENTS.md.
    if (isSymlink(join(root, f.path, "CLAUDE.md"))) continue;
    const claude = read(`${f.path}/CLAUDE.md`);
    if (claude === null) files.push({ rel: `${f.path}/CLAUDE.md`, content: "@AGENTS.md\n" });
    else if (!/^@(\.\/)?AGENTS\.md\s*$/m.test(claude)) files.push({ rel: `${f.path}/CLAUDE.md`, content: `@AGENTS.md\n\n${claude}` });
  }
  // A introdução da seção "Instruções por pasta" é a única linha nova permitida.
  const generated = new Set(contentLines(section));
  const check = compareLines(before, after);
  check.added = check.added.filter((l) => !generated.has(l));
  return { files, moved: moved.length, check };
}

const listing = (label, xs) => (xs.length ? `${label} (${xs.length}):\n${xs.map((l) => `  ${l.slice(0, 120)}`).join("\n")}\n` : "");

/**
 * `harness agents-split <plano.json> [--yes]` ou `--verify <original>`. `args` vem do parseArgs; `T` lê um template
 * do harness e `Plan` é o plano de escrita do CLI (mostra sem --yes, grava com --yes).
 */
export function agentsSplit(root, args, T, Plan) {
  const read = (rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), "utf8") : null);
  const out = (s) => process.stdout.write(s);
  const fail = (msg) => {
    throw new Error(msg);
  };
  const rootText = read("AGENTS.md") ?? fail("AGENTS.md ausente na raiz");
  if (rootText.includes("\r")) fail("AGENTS.md com fim de linha CRLF: converta para LF antes de dividir");
  if (args.verify) {
    if (typeof args.verify !== "string") fail("uso: harness agents-split --verify <AGENTS.md original>");
    const original = contentLines(readFileSync(resolve(String(args.verify)), "utf8"));
    const files = agentsFiles(root);
    const check = compareLines(original, files.flatMap((f) => contentLines(read(f) ?? "")));
    out(listing("sumiram", check.missing) + listing("duplicadas", check.duplicated));
    if (check.missing.length || check.duplicated.length) fail(`conferência falhou: ${check.missing.length} linha(s) sumiram e ${check.duplicated.length} duplicaram`);
    return out(`conferido: as ${original.length} linhas de conteúdo do original aparecem uma vez em ${files.length} AGENTS.md (${check.added.length} nova(s))\n`);
  }
  const planFile = args._[1] ?? fail("uso: harness agents-split <plano.json> [--yes] | --verify <AGENTS.md original>");
  const plan = JSON.parse(readFileSync(resolve(planFile), "utf8"));
  const folders = (Array.isArray(plan) ? plan : (plan.folders ?? [])).map((f) => ({ ...f, path: String(f.path ?? "").replace(/^\.\//, "").replace(/\/+$/, "") }));
  if (!folders.length) fail(`${planFile}: nenhuma pasta (formato: { "folders": [{ "path", "title", "summary", "match": [...] }] })`);
  const seen = new Set();
  for (const f of folders) {
    if (isAbsolute(f.path) || normalize(f.path).startsWith("..")) fail(`pasta fora do repositório: ${f.path}`);
    if (seen.has(normalize(f.path))) fail(`pasta duplicada no plano: ${f.path}`);
    seen.add(normalize(f.path));
    if (!f.path || !f.title || !f.summary || !Array.isArray(f.match) || !f.match.length) fail(`${planFile}: cada pasta precisa de path, title, summary e match (lista não vazia)`);
    if (!existsSync(join(root, f.path))) fail(`pasta inexistente: ${f.path}`);
  }
  const r = splitAgents({ root, rootText, folders, read, moduleTemplate: T("AGENTS.module.md"), rootTemplate: T("AGENTS.project.md") });
  out(listing("sumiram", r.check.missing) + listing("duplicadas", r.check.duplicated) + listing("novas", r.check.added));
  if (r.check.missing.length || r.check.duplicated.length || r.check.added.length) fail("conferência falhou: nada foi gravado");
  out(`${r.moved} item(ns) para ${folders.length} pasta(s); conferido: nenhuma linha perdida, duplicada ou reescrita\n\n`);
  const p = new Plan(root);
  for (const f of r.files) p.put(f.rel, f.content, { raw: true });
  p.apply(Boolean(args.yes));
}

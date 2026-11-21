// Exceções do audit (`.harness/config.json → deps.auditIgnore`): validação, vencimento e o filtro do relatório JSON
// do gerenciador. O mesmo filtro roda no `pm audit` e, serializado (auditScript), no passo Audit do CI gerado,
// onde o `pm` não existe.

const GHSA = /^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Data de hoje em UTC (AAAA-MM-DD). Os testes injetam a data no lugar do relógio. */
export const todayUtc = () => new Date().toISOString().slice(0, 10);

/** GHSA no formato do GitHub: prefixo em maiúsculas, resto em minúsculas. */
export const normGhsa = (id) => `GHSA-${String(id).slice(5).toLowerCase()}`;

const validDate = (s) => DATE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const filled = (v) => (typeof v === "string" && v.trim() !== "") || (Number.isInteger(v) && v > 0);

/**
 * Valida `deps.auditIgnore` e separa as exceções vigentes das vencidas (`until` antes de hoje; o dia de `until`
 * ainda vale). Entrada sem `id` GHSA, `reason`, `issue` ou `until` válido vai para `errors`.
 * Devolve { active, expired, errors }.
 */
export function auditIgnoreStatus(list, today = todayUtc()) {
  const out = { active: [], expired: [], errors: [] };
  if (list === undefined || list === null) return out;
  if (!Array.isArray(list)) return { ...out, errors: ["deps.auditIgnore deve ser uma lista"] };
  const seen = new Set();
  list.forEach((e, i) => {
    const where = `deps.auditIgnore[${i}]${e?.id ? ` (${e.id})` : ""}`;
    const problems = [];
    if (!e || typeof e !== "object") return out.errors.push(`${where}: deve ser um objeto { id, reason, issue, until }`);
    if (!GHSA.test(e.id ?? "")) problems.push("id deve ser um GHSA (GHSA-xxxx-xxxx-xxxx)");
    if (!filled(e.reason)) problems.push("falta reason (motivo, depois da triagem de alcance)");
    if (!filled(e.issue)) problems.push("falta issue (sem issue, a exceção não entra)");
    if (!validDate(e.until ?? "")) problems.push("until deve ser uma data AAAA-MM-DD");
    if (problems.length) return out.errors.push(`${where}: ${problems.join("; ")}`);
    const id = normGhsa(e.id);
    if (seen.has(id)) return out.errors.push(`${where}: ${id} repetido`);
    seen.add(id);
    const entry = { id, reason: e.reason, issue: e.issue, until: e.until };
    (e.until < today ? out.expired : out.active).push(entry);
  });
  return out;
}

/** Mensagem de exceção vencida (a mesma do auditVerdict, que não pode importá-la). */
export const expiredMessage = (e) =>
  `exceção ${e.id} venceu em ${e.until} (issue ${e.issue}): revise-a em deps.auditIgnore. Saiu correção? Atualize e remova a exceção. Não saiu? Refaça a triagem e renove a data.`;

/** Lista válida para o CI gerado (vigentes e vencidas: a vencida falha no runner). Lança com as entradas inválidas. */
export function validAuditIgnore(list) {
  const st = auditIgnoreStatus(list);
  if (st.errors.length) throw new Error(`exceções do audit inválidas (deps.auditIgnore):\n${st.errors.map((e) => `  ${e}`).join("\n")}`);
  return [...st.active, ...st.expired];
}

/** Checagens do `harness doctor`: vigentes passam (listadas para revisão); vencidas e inválidas falham. */
export function auditIgnoreChecks(list, today = todayUtc()) {
  const st = auditIgnoreStatus(list, today);
  return [
    ...st.active.map((e) => ({ name: `exceção do audit ${e.id}`, pass: true, detail: `até ${e.until} · issue ${e.issue} · ${e.reason}` })),
    ...st.expired.map((e) => ({ name: `exceção do audit ${e.id}`, pass: false, detail: expiredMessage(e) })),
    ...st.errors.map((e) => ({ name: "exceção do audit inválida", pass: false, detail: e })),
  ];
}

// As duas funções abaixo são serializadas para o CI (auditScript): sem import, sem variável de módulo.

/**
 * Advisories do relatório JSON de qualquer gerenciador: npm (`vulnerabilities[].via[]`), pnpm (`advisories`),
 * yarn 1 (NDJSON `auditAdvisory`), yarn ≥ 2 (NDJSON `children`) e bun (resposta crua do registry). Um advisory é um
 * objeto com severidade e GHSA em `github_advisory_id`, `url` ou `URL`. Lança se a saída não é JSON ou é um erro.
 * Devolve [{ id, severity, name, title }], um por GHSA.
 */
export function auditFindings(text) {
  const t = String(text ?? "").trim();
  if (!t) return [];
  let docs;
  try {
    docs = [JSON.parse(t)];
  } catch {
    docs = t.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  }
  const RE = /GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/i;
  const found = new Map();
  const walk = (v, name) => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, name));
    if (!v || typeof v !== "object") return;
    const sev = v.severity ?? v.Severity;
    const ref = [v.github_advisory_id, v.url, v.URL].find((x) => typeof x === "string" && RE.test(x));
    if (typeof sev === "string" && ref) {
      const id = `GHSA-${ref.match(RE)[0].slice(5).toLowerCase()}`;
      if (!found.has(id)) found.set(id, { id, severity: sev.toLowerCase(), name: v.module_name ?? v.name ?? name ?? "?", title: v.title ?? v.Issue ?? "" });
      return;
    }
    for (const [k, x] of Object.entries(v)) walk(x, typeof v.value === "string" ? v.value : k);
  };
  for (const d of docs) {
    if (d && typeof d === "object" && (d.error || d.type === "error")) throw new Error(`o audit devolveu erro: ${JSON.stringify(d.error ?? d.data).slice(0, 300)}`);
    walk(d, null);
  }
  return [...found.values()];
}

/**
 * Decide o audit com exceções: falha com alta ou crítica fora das exceções vigentes, com exceção vencida, ou com
 * saída ilegível (JSON inválido, ou exit ≠ 0 sem nenhum advisory: rede, registry). `ignore` já validado
 * ({ id, reason, issue, until }). Devolve { ok, lines }.
 */
export function auditVerdict(text, code, ignore, today) {
  const lines = [];
  let ok = true;
  const norm = (id) => `GHSA-${String(id).slice(5).toLowerCase()}`;
  const active = new Map();
  for (const e of ignore) {
    if (e.until < today) {
      ok = false;
      lines.push(`✗ exceção ${norm(e.id)} venceu em ${e.until} (issue ${e.issue}): revise-a em deps.auditIgnore. Saiu correção? Atualize e remova a exceção. Não saiu? Refaça a triagem e renove a data.`);
    } else active.set(norm(e.id), e);
  }
  let found;
  try {
    found = auditFindings(text);
  } catch (err) {
    return { ok: false, lines: [...lines, `✗ não consegui ler o relatório JSON do audit: ${err.message}`] };
  }
  if (!found.length && Number(code) !== 0) return { ok: false, lines: [...lines, `✗ o audit saiu com ${code} sem relatório (rede ou registry?): rode de novo`] };
  const grave = found.filter((f) => f.severity === "high" || f.severity === "critical");
  for (const f of grave) {
    const e = active.get(f.id);
    if (e) lines.push(`• ${f.id} (${f.severity}, ${f.name}) ignorado até ${e.until} (issue ${e.issue}): ${e.reason}`);
    else {
      ok = false;
      lines.push(`✗ ${f.id} (${f.severity}, ${f.name}): ${f.title}`);
    }
  }
  const seen = new Set(found.map((f) => f.id));
  for (const id of active.keys()) if (!seen.has(id)) lines.push(`• exceção ${id} não aparece neste audit: se a correção já entrou, remova-a de deps.auditIgnore`);
  const left = grave.filter((f) => !active.has(f.id)).length;
  lines.push(ok ? `audit: nenhuma alta ou crítica fora das exceções (${grave.length - left} ignorada(s))` : `audit: ${left} alta(s) ou crítica(s) fora das exceções${lines.some((l) => l.includes("venceu")) ? ", ou exceção vencida" : ""}`);
  return { ok, lines };
}

/**
 * Script Node (CommonJS, para `node - <arquivo> <exit>`) que aplica auditVerdict ao relatório salvo pelo passo Audit
 * do CI. As exceções vão embutidas; a data é a do runner, então a exceção vence sem regenerar o workflow.
 */
export function auditScript(ignore) {
  const entries = ignore.map(({ id, issue, until, reason }) => ({ id, issue, until, reason }));
  return [
    "// Gerado por `harness ci` a partir de .harness/config.json → deps.auditIgnore (agent-harness).",
    'const { readFileSync } = require("node:fs");',
    `const ignore = ${JSON.stringify(entries)};`,
    auditFindings.toString(),
    auditVerdict.toString(),
    "const [file, code] = process.argv.slice(2);",
    "const r = auditVerdict(readFileSync(file, \"utf8\"), code, ignore, new Date().toISOString().slice(0, 10));",
    "for (const l of r.lines) console.log(l);",
    "process.exitCode = r.ok ? 0 : 1;",
  ].join("\n");
}

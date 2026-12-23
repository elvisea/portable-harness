// Regras do AGENTS.md deste repo transformadas em checagem: rodam no `npm test` e, portanto, no CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const files = (dir, ext) =>
  readdirSync(join(ROOT, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(ext))
    .map((e) => relative(ROOT, join(e.parentPath, e.name)));
const frontmatter = (md) => md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";

const PLUGINS = readdirSync(join(ROOT, "plugins"));

test("versão de cada plugin igual no plugin.json e no marketplace.json", () => {
  const market = JSON.parse(read(".claude-plugin/marketplace.json"));
  const listed = Object.fromEntries(market.plugins.map((p) => [p.name, p.version]));
  for (const p of PLUGINS) {
    const { version } = JSON.parse(read(`plugins/${p}/.claude-plugin/plugin.json`));
    assert.equal(listed[p], version, `plugins/${p}: plugin.json ${version} × marketplace.json ${listed[p]}`);
  }
});

test("versão publicada de cada plugin registrada no CHANGELOG.md", () => {
  const log = read("CHANGELOG.md");
  for (const p of PLUGINS) {
    const { version } = JSON.parse(read(`plugins/${p}/.claude-plugin/plugin.json`));
    if (version === "0.1.0") continue; // versão inicial
    const heading = new RegExp(`^## \\[[^\\]]*\\b${p} ${version.replaceAll(".", "\\.")}(?![\\d.])`, "m");
    assert.match(log, heading, `CHANGELOG.md sem entrada para ${p} ${version}`);
  }
});

test("sem dependências: só imports node:* ou relativos", () => {
  for (const f of [...files("plugins", ".mjs"), ...files("cli", ".mjs")]) {
    // import/export … from "x", import "x" (efeito colateral) e import("x"), com ou sem indentação.
    const specs = [...read(f).matchAll(/(?:^\s*(?:import|export)\s[^"';]*?from\s*|^\s*import\s*|\bimport\(\s*)["']([^"']+)["']/gm)].map((m) => m[1]);
    const bare = specs.filter((s) => !s.startsWith("node:") && !s.startsWith("."));
    assert.deepEqual(bare, [], `${f} importa pacote externo`);
  }
});

test("núcleo sem nomes de projeto ou org nem IPs específicos", () => {
  const NAMES = /aerobi|converso|elvisea\.dev/i;
  const GENERIC_IPS = new Set(["127.0.0.1", "0.0.0.0"]);
  for (const f of [...files("plugins", ""), ...files("templates", "")]) {
    const text = read(f);
    assert.doesNotMatch(text, NAMES, `${f} cita projeto ou org`);
    const ips = (text.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g) ?? []).filter((ip) => !GENERIC_IPS.has(ip));
    assert.deepEqual(ips, [], `${f} cita IP específico`);
  }
});

test("skills e agents com gatilho e anti-gatilho na descrição", () => {
  const docs = [...files("plugins", "SKILL.md"), ...PLUGINS.flatMap((p) => files(`plugins/${p}`, ".md").filter((f) => f.includes("/agents/")))];
  for (const f of docs) {
    // description em linha ou em bloco (>), até a próxima chave do frontmatter.
    const desc = frontmatter(read(f)).match(/^description:([\s\S]*?)(?=^\S[\w-]*:|$(?![\s\S]))/m)?.[1] ?? "";
    assert.match(desc, /\bUse\b/, `${f}: descrição sem gatilho ("Use quando…")`);
    assert.match(desc, /\bn[ãa]o use\b/i, `${f}: descrição sem anti-gatilho ("NÃO use…")`);
  }
});

// Alarme, não meta: passou do limite, divida o arquivo (lib/, references/) em vez de subir o número.
test("orçamento de tamanho: .mjs ≤ 500 linhas, SKILL.md ≤ 200", () => {
  const lines = (f) => read(f).split("\n").length;
  for (const f of [...files("plugins", ".mjs"), ...files("cli", ".mjs")]) assert.ok(lines(f) <= 500, `${f}: ${lines(f)} linhas`);
  for (const f of files("plugins", "SKILL.md")) assert.ok(lines(f) <= 200, `${f}: ${lines(f)} linhas`);
});

// Evals de disparo (`claude plugin eval`): plugins/<p>/evals/<skill>-<nn>-<pos|neg>/ com prompt.md e
// graders/trigger.md. O teste não roda o modelo; confere a forma e que skill e vizinha existem.
test("evals de disparo: forma, skill existente e vizinha que existe", () => {
  const exists = (id) => {
    const [p, s] = id.split(":");
    return files(`plugins/${p}`, ".md").some((f) => f.endsWith(`/skills/${s}/SKILL.md`) || f.endsWith(`/commands/${s}.md`));
  };
  let cases = 0;
  for (const p of PLUGINS) {
    let dirs;
    try {
      dirs = readdirSync(join(ROOT, `plugins/${p}/evals`), { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== "results");
    } catch {
      continue;
    }
    for (const { name } of dirs) {
      cases++;
      const m = name.match(/^([a-z0-9-]+)-\d{2}-(pos|neg)$/);
      assert.ok(m, `plugins/${p}/evals/${name}: nome fora do padrão <skill>-<nn>-<pos|neg>`);
      const [, skill, kind] = m;
      assert.ok(exists(`${p}:${skill}`), `plugins/${p}/evals/${name}: skill ${p}:${skill} não existe`);
      const skillMd = `plugins/${p}/skills/${skill}/SKILL.md`;
      assert.doesNotMatch(files(`plugins/${p}`, ".md").includes(skillMd) ? read(skillMd) : "", /^disable-model-invocation: true$/m, `${name}: skill manual não dispara pelo modelo; não cabe eval de disparo`);
      const prompt = read(`plugins/${p}/evals/${name}/prompt.md`);
      assert.match(frontmatter(prompt), new RegExp(`^tags: \\[trigger, ${skill}\\]$`, "m"), `${name}: tags`);
      assert.ok(prompt.replace(/^---\n[\s\S]*?\n---\n/, "").trim(), `${name}: prompt vazio`);
      const g = read(`plugins/${p}/evals/${name}/graders/trigger.md`);
      const fm = frontmatter(g);
      assert.match(fm, /^type: tool_used$/m);
      assert.match(fm, /^tool: Skill$/m);
      assert.ok(fm.includes(`(?:${p}:)?${skill}"'`), `${name}: input_match não aponta ${p}:${skill}`);
      assert.match(fm, kind === "pos" ? /^min: 1$/m : /^max: 0$/m, `${name}: limite do grader não bate com ${kind}`);
      if (kind === "neg") {
        const n = g.match(/o pedido é de `([a-z]+:[a-z0-9-]+)`/)?.[1];
        assert.ok(n && exists(n), `${name}: vizinha ${n} não existe`);
      }
    }
  }
  assert.ok(cases > 0, "nenhum eval de disparo");
});

test("evals de comportamento: forma, skill existente, fixture e grader de comportamento", () => {
  const exists = (p, s) => files(`plugins/${p}`, ".md").some((f) => f.endsWith(`/skills/${s}/SKILL.md`) || f.endsWith(`/commands/${s}.md`));
  let cases = 0;
  for (const p of PLUGINS) {
    let dirs;
    try {
      dirs = readdirSync(join(ROOT, `plugins/${p}/evals-behavior`), { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== "results");
    } catch {
      continue;
    }
    for (const { name } of dirs) {
      cases++;
      const m = name.match(/^([a-z0-9-]+)-\d{2}$/);
      assert.ok(m, `plugins/${p}/evals-behavior/${name}: nome fora do padrão <skill>-<nn>`);
      const [, skill] = m;
      assert.ok(exists(p, skill), `plugins/${p}/evals-behavior/${name}: skill ou command ${p}:${skill} não existe`);
      const dir = `plugins/${p}/evals-behavior/${name}`;
      const y = read(`${dir}/case.yaml`);
      assert.match(y, /^schema_version: "\d+\.\d+"$/m, `${name}: schema_version`);
      assert.match(y, new RegExp(`^name: ${name}$`, "m"), `${name}: name igual à pasta`);
      assert.match(y, new RegExp(`^tags: \\[behavior, ${skill}\\]$`, "m"), `${name}: tags [behavior, ${skill}]`);
      assert.match(y, /^ {2}prompt: /m, `${name}: prompt em execution`);
      const scaffold = y.match(/^ {2}scaffold_script: (\S+)$/m)?.[1];
      if (scaffold) assert.ok(files(dir, "").some((f) => f.endsWith(`/${scaffold}`)), `${name}: scaffold ${scaffold} não existe`);
      const types = [...y.matchAll(/^ {4}type: (\S+)$/gm)].map((t) => t[1]);
      assert.ok(types.some((t) => t !== "tool_used"), `${name}: precisa de um grader de comportamento (tool_order, regex, file_exists, llm), não só tool_used`);
    }
  }
  assert.ok(cases > 0, "nenhum eval de comportamento");
});

test("lista EXPERIMENTAL_DEPS da convenção igual ao anel Experimentar das tabelas do stack:nestjs e do stack:nextjs (#298, #305)", async () => {
  const { EXPERIMENTAL_DEPS } = await import("../cli/lib/conventions.mjs");
  const tables = ["nestjs", "nextjs"].map((s) => read(`plugins/stack/skills/${s}/references/packages.md`));
  const rows = tables.flatMap((t) => [...t.matchAll(/^\| `([^`]+)`[^|]*\| Experimentar \|/gm)].map((m) => m[1])).sort();
  assert.ok(rows.length, "tabela sem linha em Experimentar");
  assert.deepEqual([...EXPERIMENTAL_DEPS].sort(), rows, "pacote mudou de anel: ajuste EXPERIMENTAL_DEPS em cli/lib/conventions.mjs junto com a tabela");
});

test("tabela de UI do stack:nextjs com cada pacote da base do shadcn, anel e data, e o ADR modelo ligado (#305)", () => {
  const table = read("plugins/stack/skills/nextjs/references/packages.md");
  assert.match(table, /## Tabela \(avaliação de \d{2}\/\d{2}\/\d{4}\)/, "tabela sem data da avaliação");
  const rings = Object.fromEntries([...table.matchAll(/^\| `([^`]+)`[^|]*\| (Adotar|Experimentar|Avaliar|Evitar) \|/gm)].map((m) => [m[1], m[2]]));
  for (const p of ["tailwindcss", "@base-ui/react", "shadcn", "lucide-react", "tailwind-merge", "clsx", "cn", "class-variance-authority", "next-themes", "tw-animate-css", "geist"]) {
    assert.ok(rings[p], `${p} sem linha na tabela`);
  }
  const adr = "references/adr-shadcn-deps.md";
  assert.match(read(`plugins/stack/skills/nextjs/${adr}`), /^# NNNN\. /m, "ADR modelo sem o título no formato do sdd:adr");
  for (const f of ["plugins/stack/skills/nextjs/SKILL.md", "plugins/stack/skills/nextjs/references/design-system.md", "plugins/flow/commands/review.md"]) {
    assert.match(read(f), /adr-shadcn-deps\.md/, `${f} não cita o ADR modelo`);
  }
});

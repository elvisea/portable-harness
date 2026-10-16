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

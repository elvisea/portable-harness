// AGENTS.md por pasta: checagens do doctor, o `harness agents-split` e os templates usados pelo scaffold.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { agentsFiles, nestedAgents, rootSize } from "../cli/lib/agents-md.mjs";
import { addIndexRows, addToModule, compareLines, contentLines, indexSection, listItems, splitAgents } from "../cli/lib/agents-split.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const HARNESS = join(ROOT, "cli/harness.mjs");
const tpl = (p) => readFileSync(join(ROOT, p), "utf8");

function repo(agents = "# App\n\nRegras do projeto.\n") {
  const d = mkdtempSync(join(tmpdir(), "harness-agents-"));
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: d });
  execFileSync("git", ["remote", "add", "origin", "https://github.com/acme/app.git"], { cwd: d });
  writeFileSync(join(d, "package.json"), JSON.stringify({ name: "app", scripts: { test: "vitest run" } }));
  writeFileSync(join(d, "pnpm-lock.yaml"), "");
  if (agents !== null) writeFileSync(join(d, "AGENTS.md"), agents);
  return d;
}
const harness = (cwd, ...args) => spawnSync(process.execPath, [HARNESS, ...args], { cwd, encoding: "utf8" });
const doctor = (d) => harness(d, "doctor", "--offline").stdout;
const put = (d, rel, content) => {
  mkdirSync(join(d, rel, ".."), { recursive: true });
  writeFileSync(join(d, rel), content);
};

const ROOT_MD = `# App

> Fonte única.

## Arquitetura

- **Camadas:** controller → service → repository.
- **Dados:** dinheiro em centavos.
  - coluna \`<campo>_key\` com a chave do objeto.
- **Carteira (F10):** gateway atrás de \`PaymentGateway\`.

\`\`\`
- **Dados:** dentro de código não é item
\`\`\`

## Gotchas conhecidos

- **Turbo 2** filtra variáveis de ambiente.
- **e2e da API** precisam do storage no ar.
- **Estornos (F10):** só com recusa 4xx.

<!-- BEGIN:agent-harness — gerado -->
- **Dados:** o bloco gerenciado nunca é dividido.
<!-- END:agent-harness -->
`;

const FOLDERS = [
  { path: "apps/api", title: "API (`apps/api`)", summary: "Dados e e2e", match: ["**Dados:**", "**e2e da API**"] },
  { path: "apps/api/src/wallet", title: "Carteira (F10)", summary: "Gateway e estornos", match: ["(F10)"] },
];

test("templates: raiz com o índice e o par de módulo igual no CLI e no plugin stack", () => {
  const root = tpl("templates/AGENTS.project.md");
  assert.match(root, /^## Instruções por pasta$/m);
  assert.match(root, /^\| Pasta \| Conteúdo \|$/m);
  assert.match(root, /AGENTS\.md` dela/);
  assert.ok(root.indexOf("## Instruções por pasta") < root.indexOf("## Gotchas conhecidos"));
  assert.match(tpl("templates/AGENTS.block.md"), /\*\*Onde registrar conhecimento:\*\*/);
  assert.equal(tpl("plugins/stack/templates/instructions/AGENTS.module.md"), tpl("templates/AGENTS.module.md"));
  assert.equal(tpl("plugins/stack/templates/instructions/CLAUDE.module.md"), "@AGENTS.md\n");
  assert.equal(tpl("templates/CLAUDE.module.md"), "@AGENTS.md\n");
  // As skills de scaffold apontam para o template que existe no plugin.
  const scaffold = tpl("plugins/stack/skills/scaffold/SKILL.md");
  for (const [, link] of scaffold.matchAll(/\]\((\.\.\/\.\.\/templates\/agents\/[^)]+)\)/g)) assert.ok(existsSync(join(ROOT, "plugins/stack/skills/scaffold", link)), link);
  assert.match(scaffold, /Instruções por pasta/);
  assert.match(tpl("plugins/monorepo/skills/scaffold/SKILL.md"), /CLAUDE\.md` que importa o `AGENTS\.md` do módulo da API/);
});

test("scaffold: projeto novo com três módulos fica com a raiz enxuta e o par em cada pasta", () => {
  const d = repo(null);
  assert.equal(harness(d, "init", "--yes").status, 0);
  const module = tpl("plugins/stack/templates/instructions/AGENTS.module.md");
  const section = indexSection(tpl("templates/AGENTS.project.md"));
  // O que o passo "Instruções da pasta" do stack:scaffold manda fazer, para cada módulo gerado.
  for (const m of ["src/modules/orders", "src/modules/invoices", "features/checkout"]) {
    put(d, `${m}/AGENTS.md`, module.replace("{{title}}", m).replace("- …", `- Gerado de \`src/modules/health\`.`));
    put(d, `${m}/CLAUDE.md`, tpl("plugins/stack/templates/instructions/CLAUDE.module.md"));
    const root = readFileSync(join(d, "AGENTS.md"), "utf8");
    writeFileSync(join(d, "AGENTS.md"), addIndexRows(root, [{ path: m, summary: `Módulo ${m}` }], section));
  }
  const root = readFileSync(join(d, "AGENTS.md"), "utf8");
  assert.equal(rootSize(root).over, false);
  assert.ok(rootSize(root).lines < 200);
  assert.equal(root.match(/^## Instruções por pasta$/gm).length, 1);
  const out = doctor(d);
  assert.match(out, /✓ AGENTS\.md da raiz enxuto/);
  assert.match(out, /✓ AGENTS\.md por pasta com CLAUDE\.md irmão — 3 pasta\(s\)/);
  assert.doesNotMatch(out, /fora de "Instruções por pasta"/);
  // sync preserva o índice
  assert.equal(harness(d, "sync", "--yes").status, 0);
  assert.match(readFileSync(join(d, "AGENTS.md"), "utf8"), /\| `features\/checkout\/` \| Módulo features\/checkout \|/);
});

test("doctor: raiz grande só avisa; AGENTS.md aninhado sem CLAUDE.md irmão é erro; pasta fora do índice avisa", () => {
  const d = repo();
  assert.equal(harness(d, "init", "--yes").status, 0);
  const root = readFileSync(join(d, "AGENTS.md"), "utf8");
  const big = `${root}\n${"- **Gotcha:** uma linha comprida de módulo que deveria morar na pasta dele, não na raiz do projeto.\n".repeat(470)}`;
  writeFileSync(join(d, "AGENTS.md"), big);
  assert.ok(Buffer.byteLength(big) > 46_000);
  let out = doctor(d);
  assert.match(out, /✗ aviso: AGENTS\.md da raiz grande — \d+ linhas, 4\d\.\d KB/);
  assert.match(out, /docs\/adoption\.md/);

  writeFileSync(join(d, "AGENTS.md"), root);
  put(d, "apps/api/AGENTS.md", "# API\n");
  out = doctor(d);
  assert.match(out, /✓ AGENTS\.md da raiz enxuto/);
  assert.match(out, /✗ CLAUDE\.md ao lado de apps\/api\/AGENTS\.md — ausente/);
  assert.match(out, /✗ aviso: pastas fora de "Instruções por pasta" no AGENTS\.md da raiz — apps\/api\//);
  assert.equal(harness(d, "doctor", "--offline").status, 1);

  put(d, "apps/api/CLAUDE.md", "# só notas\n");
  assert.match(doctor(d), /✗ CLAUDE\.md ao lado de apps\/api\/AGENTS\.md — não importa nenhum AGENTS\.md/);
  // importar o AGENTS.md de outra pasta (a pasta só aponta para as regras de outra) também conta
  put(d, "apps/api/CLAUDE.md", "@../../deploy/AGENTS.md\n");
  assert.doesNotMatch(doctor(d), /CLAUDE\.md ao lado de apps\/api/);
  put(d, "apps/api/CLAUDE.md", "@AGENTS.md\n");
  put(d, "deploy/AGENTS.md", "# Deploy\n");
  symlinkSync("AGENTS.md", join(d, "deploy/CLAUDE.md"));
  writeFileSync(join(d, "AGENTS.md"), root.replace("<!-- BEGIN", "| `apps/api/` | API |\n| `deploy/` | Deploy |\n\n<!-- BEGIN"));
  // AGENTS.md ignorado pelo git (dependência) não conta.
  put(d, ".gitignore", "node_modules/\n");
  put(d, "node_modules/pkg/AGENTS.md", "# pacote\n");
  out = doctor(d);
  assert.match(out, /✓ AGENTS\.md por pasta com CLAUDE\.md irmão — 2 pasta\(s\)/);
  assert.doesNotMatch(out, /CLAUDE\.md ao lado de|fora de "Instruções por pasta"|node_modules/);
});

test("agents-split: itens de lista fora do bloco, do código e do índice, com as linhas de continuação", () => {
  const items = listItems(ROOT_MD);
  assert.deepEqual(
    items.map((i) => [i.section, i.text.split("\n").length]),
    [
      ["## Arquitetura", 1],
      ["## Arquitetura", 2],
      ["## Arquitetura", 1],
      ["## Gotchas conhecidos", 1],
      ["## Gotchas conhecidos", 1],
      ["## Gotchas conhecidos", 1],
    ],
  );
  assert.deepEqual(compareLines(["a", "b", "b"], ["b", "c", "b", "b"]), { missing: ["a"], duplicated: ["b"], added: ["c"] });
  assert.deepEqual(contentLines("# T\n\n> nota\n| a |\n- …\n@AGENTS.md\n- item\n"), ["- item"]);
});

test("agents-split: move sem reescrever, cria o par e a linha do índice, e a conferência sai vazia", () => {
  const files = { "apps/api/AGENTS.md": "# API\n\n## Gotchas conhecidos\n\n- **Já existia.**\n" };
  const r = splitAgents({ rootText: ROOT_MD, folders: FOLDERS, read: (rel) => files[rel] ?? null, moduleTemplate: tpl("templates/AGENTS.module.md"), rootTemplate: tpl("templates/AGENTS.project.md") });
  assert.equal(r.moved, 4);
  assert.deepEqual(r.check, { missing: [], duplicated: [], added: [] });
  const out = Object.fromEntries(r.files.map((f) => [f.rel, f.content]));
  const root = out["AGENTS.md"];
  assert.doesNotMatch(root, /centavos|<campo>_key|PaymentGateway|recusa 4xx|storage no ar/);
  assert.match(root, /- \*\*Camadas:\*\*/);
  assert.match(root, /- \*\*Dados:\*\* o bloco gerenciado nunca é dividido\./);
  assert.match(root, /- \*\*Dados:\*\* dentro de código não é item/);
  assert.match(root, /## Instruções por pasta\n\n.+\n\n\| Pasta \| Conteúdo \|\n\| -+ \| -+ \|\n\| `apps\/api\/` \| Dados e e2e \|\n\| `apps\/api\/src\/wallet\/` \| Gateway e estornos \|\n\n## Gotchas conhecidos/);
  assert.doesNotMatch(root, /\n\n\n/);
  // pasta existente: acrescenta na seção de mesmo título e cria a que falta; não cria CLAUDE.md por cima
  assert.equal(out["apps/api/AGENTS.md"], "# API\n\n## Gotchas conhecidos\n\n- **Já existia.**\n- **e2e da API** precisam do storage no ar.\n\n## Arquitetura\n\n- **Dados:** dinheiro em centavos.\n  - coluna `<campo>_key` com a chave do objeto.\n");
  // pasta nova: template, seções vazias somem
  const wallet = out["apps/api/src/wallet/AGENTS.md"];
  assert.match(wallet, /^# Carteira \(F10\)\n\n> Instruções só desta pasta/);
  assert.match(wallet, /## Arquitetura\n\n- \*\*Carteira \(F10\):\*\* gateway atrás de `PaymentGateway`\.\n\n## Gotchas conhecidos\n\n- \*\*Estornos \(F10\):\*\* só com recusa 4xx\.\n$/);
  assert.doesNotMatch(wallet, /- …/);
  assert.equal(out["apps/api/CLAUDE.md"], "@AGENTS.md\n");
  assert.equal(out["apps/api/src/wallet/CLAUDE.md"], "@AGENTS.md\n");
  // índice existente: só acrescenta a linha que falta
  assert.equal(addIndexRows(root, [{ path: "apps/api", summary: "outra" }], "").match(/`apps\/api\/`/g).length, 1);
  // pasta sem nada no template: seção mínima
  assert.equal(addToModule(null, "# {{title}}\n\n## Arquitetura\n\n- …\n", "X", []), "# X\n");
});

test("agents-split: item em duas pastas ou padrão sem item falha antes de gravar", () => {
  const base = { rootText: ROOT_MD, read: () => null, moduleTemplate: tpl("templates/AGENTS.module.md"), rootTemplate: tpl("templates/AGENTS.project.md") };
  assert.throws(() => splitAgents({ ...base, folders: [...FOLDERS, { path: "x", title: "X", summary: "X", match: ["F10"] }] }), /casa com apps\/api\/src\/wallet e x/);
  assert.throws(() => splitAgents({ ...base, folders: [{ path: "x", title: "X", summary: "X", match: ["não existe"] }] }), /padrão sem item: x → "não existe"/);
});

test("agents-split ponta a ponta: plano sem --yes não grava; --yes grava; --verify acusa linha perdida", () => {
  const d = repo(ROOT_MD);
  mkdirSync(join(d, "apps/api/src/wallet"), { recursive: true });
  const plan = join(d, "plano.json");
  writeFileSync(plan, JSON.stringify({ folders: FOLDERS }));
  const original = join(d, "original.md");
  writeFileSync(original, ROOT_MD);

  let r = harness(d, "agents-split", "plano.json");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /4 item\(ns\) para 2 pasta\(s\); conferido/);
  assert.match(r.stdout, /criar {5}apps\/api\/src\/wallet\/CLAUDE\.md/);
  assert.equal(readFileSync(join(d, "AGENTS.md"), "utf8"), ROOT_MD);

  r = harness(d, "agents-split", "plano.json", "--yes");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(d, "apps/api/src/wallet/AGENTS.md")));
  r = harness(d, "agents-split", "--verify", "original.md");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /conferido: as \d+ linhas de conteúdo do original aparecem uma vez em 3 AGENTS\.md/);
  const out = doctor(d);
  assert.match(out, /✓ AGENTS\.md por pasta com CLAUDE\.md irmão — 2 pasta\(s\)/);
  assert.doesNotMatch(out, /fora de "Instruções por pasta"/);

  // segunda vez: os padrões não acham mais nada
  assert.match(harness(d, "agents-split", "plano.json").stderr, /padrão sem item/);
  // linha perdida e duplicada numa edição à mão
  const wallet = join(d, "apps/api/src/wallet/AGENTS.md");
  writeFileSync(wallet, readFileSync(wallet, "utf8").replace(/- \*\*Estornos.*\n/, "").concat("- **Camadas:** controller → service → repository.\n"));
  r = harness(d, "agents-split", "--verify", "original.md");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /sumiram \(1\):\n {2}- \*\*Estornos/);
  assert.match(r.stdout, /duplicadas \(1\):\n {2}- \*\*Camadas/);

  writeFileSync(plan, JSON.stringify({ folders: [{ path: "nao/existe", title: "X", summary: "X", match: ["x"] }] }));
  assert.match(harness(d, "agents-split", "plano.json").stderr, /pasta inexistente: nao\/existe/);
  rmSync(d, { recursive: true, force: true });
});

test("agents-split: casos de borda do review", () => {
  // item com 2º parágrafo e código indentado com linha em branco: vai inteiro; a cerca não esconde os seguintes
  const md = "## A\n\n- **um**\n\n  segundo parágrafo\n\n  ```sh\n  # comentário\n\n  x\n  ```\n- **dois**\n\n```\n# título falso\n```\n";
  const items = listItems(md);
  assert.deepEqual(items.map((i) => [i.start, i.end]), [[2, 11], [11, 12]]);
  assert.ok(contentLines(md).includes("# título falso"));
  // caminho com acento e AGENTS.md apagado da working tree; fora de um repo git, lista vazia
  const d = repo();
  put(d, "módulos/AGENTS.md", "# M\n");
  put(d, "velho/AGENTS.md", "# V\n");
  execFileSync("git", ["add", "-A"], { cwd: d });
  rmSync(join(d, "velho/AGENTS.md"));
  assert.deepEqual(agentsFiles(d).sort(), ["AGENTS.md", "módulos/AGENTS.md"]);
  assert.deepEqual(agentsFiles(mkdtempSync(join(tmpdir(), "sem-git-"))), []);
});

test("agents-split ponta a ponta: CLAUDE.md symlink intacto; CRLF, pasta fora do repo e duplicada falham", () => {
  const d = repo(ROOT_MD);
  mkdirSync(join(d, "apps/api/src/wallet"), { recursive: true });
  put(d, "apps/api/AGENTS.md", "# API\n");
  symlinkSync("AGENTS.md", join(d, "apps/api/CLAUDE.md"));
  writeFileSync(join(d, "plano.json"), JSON.stringify({ folders: FOLDERS }));
  const r = harness(d, "agents-split", "plano.json", "--yes");
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /apps\/api\/CLAUDE\.md/);
  assert.match(readFileSync(join(d, "apps/api/AGENTS.md"), "utf8"), /dinheiro em centavos/);
  assert.match(harness(d, "agents-split", "--verify").stderr, /uso: harness agents-split --verify/);
  for (const [folders, err] of [
    [[{ ...FOLDERS[0], path: "../fora" }], /pasta fora do repositório/],
    [[FOLDERS[0], { ...FOLDERS[0], path: "./apps/api/" }], /pasta duplicada no plano/],
  ]) {
    writeFileSync(join(d, "plano.json"), JSON.stringify({ folders }));
    assert.match(harness(d, "agents-split", "plano.json").stderr, err);
  }
  writeFileSync(join(d, "AGENTS.md"), ROOT_MD.replaceAll("\n", "\r\n"));
  assert.match(harness(d, "agents-split", "plano.json").stderr, /CRLF/);
});

test("doctor: índice aceita `pasta/`, `pasta` e link para o AGENTS.md; pasta mais funda ou prosa não indexa", () => {
  const indexed = (root) => nestedAgents(tmpdir(), ["apps/api/AGENTS.md"], root)[0].indexed;
  assert.equal(indexed("| `apps/api/` | API |"), true);
  assert.equal(indexed("| `apps/api` | API |"), true);
  assert.equal(indexed("| [apps/api/AGENTS.md](apps/api/AGENTS.md) | API |"), true);
  assert.equal(indexed("| `apps/api/src/wallet/` | Carteira |"), false);
  assert.equal(indexed("Veja `apps/api/` na prosa."), false);
});

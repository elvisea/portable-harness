// Testes dos scripts do plugin sdd. Rodar: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { checkContract, GENERIC_PLACEHOLDERS, parsePlan, summarizeContract, TEMPLATE_PLACEHOLDERS } from "../plugins/sdd/scripts/lib/contract.mjs";
import { batchConflicts, blockers, readyFeatures, unknownStatuses } from "../plugins/sdd/scripts/lib/progress.mjs";

// Contrato mínimo válido, no formato de skills/spec/references/contract.md.
const CONTRACT = `# Contrato: F03 Upload

*Gerado por \`/sdd:spec\`.*

**Issue:** #42 · **Depende de:** F01

## Pré-requisitos

**Estado:**
- \`alice\`: usuária \`alice@example.com\`, ativa. Usado por: \`API-UPLOAD-01\`.

**Fixtures:**
- \`test/fixtures/video-30s.mp4\`: MP4 curto. Usado por: \`API-UPLOAD-01\`.

## Gates

O comando \`gates\` passa.

## Coverage Manifest

| AC | Critério | Coberto por |
| -- | -------- | ----------- |
| AC-F03-1 | envia vídeo | \`API-UPLOAD-01\` |
| AC-F03-2 | recusa grande | \`API-UPLOAD-02\` |

## API

**Verificação:** requisição HTTP.

### Upload

**Dado comum:** \`alice\` autenticada.

#### \`API-UPLOAD-01\` — upload válido
- **Dado:** (comum)
- **Quando:** \`POST /videos\` com \`test/fixtures/video-30s.mp4\`
- **Então:**
  - 201
  - o vídeo existe no banco
- **Verificar:** http, db

#### \`API-UPLOAD-02\` — grande demais
- **Dado:** (comum), e um arquivo acima do limite
- **Quando:** \`POST /videos\`
- **Então:**
  - 413
- **Verificar:** http
`;

const PLAN = `# Plano: F03 Upload

## Fase 1/2 — API

**Arquivos (~12):** \`src/videos/a.ts\`

**Itens do contrato atendidos:** \`API-UPLOAD-01\`

## Fase 2/2 — Limite

**Arquivos:** \`src/videos/b.ts\`, \`src/videos/c.ts\`

**Itens do contrato atendidos:** \`API-UPLOAD-02\`
`;

const rules = (findings, level) => findings.filter((f) => !level || f.level === level).map((f) => f.rule);
const check = (contract, plan = PLAN) => checkContract({ contract, plan });

test("contract-check: contrato válido não tem achados", () => {
  assert.deepEqual(check(CONTRACT), []);
  assert.deepEqual(summarizeContract(CONTRACT), { items: 2, bySurface: { API: 2 }, criteria: 2 });
  assert.deepEqual(parsePlan(PLAN).map((p) => p.files), [12, 2]);
});

test("contract-check: portão de cobertura e manifest", () => {
  const sem = check(CONTRACT.replace("| AC-F03-2 | recusa grande | `API-UPLOAD-02` |", "| AC-F03-2 | recusa grande | — |"));
  assert.deepEqual(rules(sem, "error"), ["manifest-row"]);
  assert.match(sem[0].message, /AC-F03-2 sem cobertura/);
  assert.equal(sem.find((f) => f.rule === "manifest-orphan")?.level, "warning");
  assert.deepEqual(rules(check(CONTRACT.replace("`API-UPLOAD-02` |", "`API-UPLOAD-09` |")), "error"), ["manifest-unknown"]);
  assert.deepEqual(rules(check(CONTRACT.replace("| AC-F03-2 |", "| AC-F03-1 |")), "error"), ["manifest-row"]);
});

test("contract-check: IDs e campos dos itens", () => {
  const dup = check(CONTRACT.replace("#### `API-UPLOAD-02`", "#### `API-UPLOAD-01`"));
  assert.ok(rules(dup, "error").includes("item-duplicate"));
  assert.equal(dup.find((f) => f.rule === "item-duplicate").line, 42);
  assert.deepEqual(rules(check(CONTRACT.replace("#### `API-UPLOAD-02`", "#### `API-UPLOAD-2`").replace("`API-UPLOAD-02` |", "`API-UPLOAD-2` |")), "error"), ["item-id", "plan-unknown"]);
  assert.ok(rules(check(CONTRACT.replace("#### `API-UPLOAD-02`", "#### `UI-UPLOAD-02`")), "error").includes("item-id"));
  const semVerificar = check(CONTRACT.replace("- **Verificar:** http\n", ""));
  assert.deepEqual(rules(semVerificar, "error"), ["item-fields"]);
  assert.match(semVerificar[0].message, /API-UPLOAD-02 sem Verificar/);
  const longo = (n) => CONTRACT.replace("  - 413\n", Array.from({ length: n }, (_, i) => `  - linha ${i}\n`).join(""));
  assert.deepEqual(rules(check(longo(6))), ["item-then-size"]);
  assert.equal(check(longo(6))[0].level, "warning");
  assert.deepEqual(rules(check(longo(11)), "error"), ["item-then-size"]);
});

test("contract-check: estrutura e superfícies", () => {
  assert.deepEqual(rules(check(CONTRACT.replace("## Gates", "## Portões")), "error"), ["structure"]);
  assert.deepEqual(rules(check(CONTRACT.replace("**Verificação:** requisição HTTP.\n", "")), "error"), ["surface-verification"]);
  // Superfície nova (CLI) com itens do mesmo prefixo é aceita.
  const cli = `${CONTRACT}\n## CLI\n\n**Verificação:** rodar o comando.\n\n#### \`CLI-SEED-01\` — seed\n- **Dado:** banco vazio\n- **Quando:** roda o seed\n- **Então:**\n  - cria \`alice\`\n- **Verificar:** db\n`;
  assert.deepEqual(rules(check(cli.replace("| AC-F03-2 | recusa grande | `API-UPLOAD-02` |", "| AC-F03-2 | recusa grande | `API-UPLOAD-02`, `CLI-SEED-01` |"), PLAN.replace("`API-UPLOAD-02`", "`API-UPLOAD-02`, `CLI-SEED-01`"))), []);
});

test("contract-check: pré-requisitos", () => {
  assert.deepEqual(rules(check(CONTRACT.replace("Usado por: `API-UPLOAD-01`.\n\n**Fixtures", "Usado por: `API-UPLOAD-07`.\n\n**Fixtures")), "error"), ["prereq-used-by"]);
  const orfa = check(CONTRACT.replace("**Fixtures:**\n", "**Fixtures:**\n- `test/fixtures/sobra.png`: PNG.\n"));
  assert.deepEqual(rules(orfa, "error"), ["prereq-orphan"]);
  // Sem "Usado por", o uso pelo texto do item (ou do Dado comum) conta.
  assert.deepEqual(check(CONTRACT.replace(" Usado por: `API-UPLOAD-01`.\n\n**Fixtures", "\n\n**Fixtures")), []);
});

test("contract-check: plan.md", () => {
  assert.deepEqual(rules(check(CONTRACT, PLAN.replace("`API-UPLOAD-02`", "`API-UPLOAD-05`"))), ["plan-missing", "plan-unknown"]);
  assert.equal(check(CONTRACT, PLAN.replace("`API-UPLOAD-02`", "`API-UPLOAD-05`")).find((f) => f.rule === "plan-unknown").level, "error");
  const grande = check(CONTRACT, PLAN.replace("(~12)", "(~45)"));
  assert.deepEqual(rules(grande), ["plan-budget"]);
  assert.equal(grande[0].level, "warning");
  // Sem plano, ou plano sem fase: aviso.
  assert.deepEqual(checkContract({ contract: CONTRACT }).map((f) => [f.level, f.rule]), [["warning", "plan-missing"]]);
  assert.deepEqual(rules(check(CONTRACT, "# Plano\n\nsem fases\n")), ["plan-missing"]);
});

test("contract-check: tabela do manifest sem | nas pontas, linha sem AC e CRLF", () => {
  const semPontas = CONTRACT.replace(/^\| (.*) \|$/gm, "$1");
  assert.match(semPontas, /^AC-F03-1 \| envia vídeo \| `API-UPLOAD-01`$/m);
  assert.deepEqual(check(semPontas), []);
  const semAc = check(CONTRACT.replace("| AC-F03-2 |", "| **AC-2** |"));
  assert.deepEqual(rules(semAc, "error"), ["manifest-row"]);
  assert.match(semAc.find((f) => f.level === "error").message, /sem AC reconhecível na 1ª coluna \("\*\*AC-2\*\*"\)/);
  assert.deepEqual(check(CONTRACT.replace(/\n/g, "\r\n"), PLAN.replace(/\n/g, "\r\n")), []);
});

test("contract-check: heading dentro de bloco de código não vira seção nem item", () => {
  const exemplo = CONTRACT.replace("- **Verificar:** http\n", "- **Verificar:** http\n- **Nota:** corpo de exemplo:\n\n```\n## Gates\n#### `API-FAKE-01`\n```\n");
  assert.deepEqual(check(exemplo), []);
  assert.equal(summarizeContract(exemplo).items, 2);
});

test("contract-check: uso de apelido e arquivo não declarado", () => {
  // Uso só pelo Dado comum, sem "Usado por".
  const comum = CONTRACT.replace(" Usado por: `API-UPLOAD-01`.\n\n**Fixtures", "\n\n**Fixtures");
  assert.deepEqual(check(comum), []);
  // O apelido dentro de outra palavra ou de um e-mail não conta como uso.
  const soEmail = comum.replace("**Dado comum:** `alice` autenticada.", "**Dado comum:** sessão de alice@example.com e da malice.");
  assert.deepEqual(rules(check(soEmail), "error"), ["prereq-orphan"]);
  // Arquivo citado no Quando sem declaração: aviso (pode ser só o nome de um envio).
  const arquivo = check(CONTRACT.replace("`POST /videos`\n- **Então:**\n  - 413", "`POST /videos` com `outro.mp4`\n- **Então:**\n  - 413"));
  assert.deepEqual(arquivo.map((f) => [f.level, f.rule]), [["warning", "prereq-undeclared"]]);
  // Declarado pelo caminho completo e citado pelo nome: ok.
  assert.deepEqual(check(CONTRACT.replace("com `test/fixtures/video-30s.mp4`", "com `video-30s.mp4`")), []);
});

test("contract-check: feature de IA com roteiro e item [provedor-real] (#297)", () => {
  const ai = CONTRACT.replace("**Fixtures:**\n", "**Fixtures:**\n- `test/fixtures/ai/F03-upload.json`: roteiro do modelo falso. Usado por: `API-UPLOAD-02`.\n").replace(
    "- **Quando:** `POST /videos`\n",
    "- **Quando:** `POST /videos`\n- **Roteiro:** regra `grande` de `F03-upload.json` (modelo `default`: erro 529)\n",
  );
  assert.deepEqual(check(ai), []);
  // Roteiro citado e não declarado: aviso, como no Dado e no Quando.
  const semDeclarar = check(CONTRACT.replace("- **Quando:** `POST /videos`\n", "- **Quando:** `POST /videos`\n- **Roteiro:** regra `grande` de `outro-roteiro.json`\n"));
  assert.deepEqual(semDeclarar.map((f) => [f.level, f.rule]), [["warning", "prereq-undeclared"]]);
  // Critério coberto só por item [provedor-real]: erro; com um item determinístico junto, ok.
  const real = CONTRACT.replace("#### `API-UPLOAD-02` — grande demais", "#### `API-UPLOAD-02` — grande demais [provedor-real]");
  const so = check(real);
  assert.deepEqual(rules(so, "error"), ["manifest-real-only"]);
  assert.match(so[0].message, /AC-F03-2 coberto só por item \[provedor-real\]/);
  assert.deepEqual(check(real.replace("| AC-F03-2 | recusa grande | `API-UPLOAD-02` |", "| AC-F03-2 | recusa grande | `API-UPLOAD-01`, `API-UPLOAD-02` |")), []);
  // [provedor-real] com Roteiro: aviso (o item roda sem o modelo falso).
  const ambos = check(ai.replace("#### `API-UPLOAD-02` — grande demais", "#### `API-UPLOAD-02` — grande demais [provedor-real]").replace("| AC-F03-2 | recusa grande | `API-UPLOAD-02` |", "| AC-F03-2 | recusa grande | `API-UPLOAD-01`, `API-UPLOAD-02` |"));
  assert.deepEqual(ambos.map((f) => [f.level, f.rule]), [["warning", "real-with-script"]]);
});

test("contract-check: sobra de modelo nos três arquivos (#202)", () => {
  const at = (findings) => findings.filter((f) => f.rule === "placeholder").map((f) => [f.level, f.file]);
  assert.deepEqual(at(check(CONTRACT.replace("| envia vídeo |", "| <texto literal do critério> |"))), [["error", "contract.md"]]);
  assert.deepEqual(at(check(CONTRACT, PLAN.replace("## Fase 1/2 — API", "## Fase 1/2 — <Nome curto>"))), [["error", "plan.md"]]);
  assert.deepEqual(at(checkContract({ contract: CONTRACT, plan: PLAN, spec: "# Spec\n\nTBD\n" })), [["error", "spec.md"]]);
  // Marcadores e reticências do modelo; dentro de crase, só o trecho com espaço.
  for (const t of ["TODO: ver", "FIXME depois", "TKTK", "valor ???", "<…>", "`<caminho de fixtures do projeto>/a.mp4`", "§ <F03>", "<Nome curto>"]) {
    assert.equal(at(checkContract({ contract: CONTRACT, plan: PLAN, spec: `x ${t}\n` })).length, 1, t);
  }
  // Legítimos: código em bloco, rota com <id> em crase, genérico, URL, tag HTML, comparação, "todo" do domínio.
  const spec = [
    "```ts", "type A = <T>(x: T) => T; // <qualquer coisa>", "```",
    "Rota `GET /videos/<id>`, retorna Promise<Video>.", "Ver <https://example.com/doc>.", "Linha<br>quebrada e <details>.",
    "p95 < 150 ms e erro > 0.", "Lista de todo e TODOs do usuário.",
    // Notação comum em contrato real (#209): valor da execução, componente, tag e genérico de uma palavra.
    "`GET /fotos/<id da foto de ana>` às <HH:MM> de <dd/mm>, com <nome artístico>.", "Renderiza <Marca /> e <meta name=\"robots\">.", "Issue #<N>, `<nome>`, `grep TODO: x`.",
  ].join("\n");
  assert.deepEqual(at(checkContract({ contract: CONTRACT, plan: PLAN, spec })), []);
  // O próprio modelo da skill é pego.
  const modelo = readFileSync(join(import.meta.dirname, "../plugins/sdd/skills/spec/references/contract.md"), "utf8");
  assert.ok(at(checkContract({ contract: modelo })).length > 3);
});

test("contract-check: bloco Acessibilidade e mobile do contract-rules.md passa limpo (#315)", () => {
  const rulesDoc = readFileSync(join(import.meta.dirname, "../plugins/sdd/skills/spec/references/contract-rules.md"), "utf8");
  const section = rulesDoc.split("## Feature com tela: acessibilidade e mobile")[1]?.split("\n## ")[0] ?? "";
  const block = section.match(/```markdown\n([\s\S]*?)```/)?.[1];
  assert.ok(block?.includes("`UI-A11Y-01`") && block.includes("`UI-A11Y-02`"), "exemplo do bloco ausente do contract-rules.md");
  const contract = CONTRACT.replace("Usado por: `API-UPLOAD-01`.\n\n**Fixtures", "Usado por: `API-UPLOAD-01`, `UI-A11Y-01`.\n\n**Fixtures")
    .replace("| AC-F03-2 | recusa grande | `API-UPLOAD-02` |", "| AC-F03-2 | recusa grande | `API-UPLOAD-02` |\n| AC-F03-A11Y | Acessibilidade e mobile das telas (bloco herdado de contract-rules.md) | `UI-A11Y-01`, `UI-A11Y-02` |")
    + "\n## UI\n\n**Verificação:** navegador real.\n\n" + block;
  const plan = PLAN.replace("**Itens do contrato atendidos:** `API-UPLOAD-02`", "**Itens do contrato atendidos:** `API-UPLOAD-02`, `UI-A11Y-01`, `UI-A11Y-02`");
  assert.deepEqual(check(contract, plan).map((f) => `${f.rule}: ${f.message}`), []);
  assert.equal(summarizeContract(contract).criteria, 3);
  // Sem o bloco, a tela vira aviso.
  const semBloco = CONTRACT + "\n## UI\n\n**Verificação:** navegador real.\n\n### Tela\n\n#### `UI-UPLOAD-01` — abre\n- **Dado:** `alice` autenticada\n- **Quando:** abre `/upload`\n- **Então:**\n  - aparece o botão \"Enviar\"\n- **Verificar:** browser\n";
  assert.deepEqual(check(semBloco).filter((f) => f.rule === "ui-a11y").map((f) => f.level), ["warning"]);
  assert.deepEqual(check(contract, plan).filter((f) => f.rule === "ui-a11y"), []);
  // O modelo do contrato traz o mesmo bloco.
  const modelo = readFileSync(join(import.meta.dirname, "../plugins/sdd/skills/spec/references/contract.md"), "utf8");
  for (const id of ["UI-A11Y-01", "UI-A11Y-02", "AC-F03-A11Y"]) assert.ok(modelo.includes(id), `modelo do contrato sem ${id}`);
});

test("contract-check: lista de sobras em dia com os modelos da spec (#209)", () => {
  const root = join(import.meta.dirname, "..");
  const models = ["plugins/sdd/skills/spec/references", "templates/sdd"].flatMap((d) => ["spec.md", "plan.md", "contract.md"].map((f) => readFileSync(join(root, d, f), "utf8")));
  const inModels = new Set(models.flatMap((m) => m.match(/<[^<>`]*>/g) ?? []));
  const known = new Set([...TEMPLATE_PLACEHOLDERS, ...GENERIC_PLACEHOLDERS]);
  for (const p of inModels) assert.ok(known.has(p), `placeholder novo nos modelos, sem classificação: ${p} (TEMPLATE_PLACEHOLDERS ou GENERIC_PLACEHOLDERS em lib/contract.mjs)`);
  for (const p of known) assert.ok(inModels.has(p), `${p} não existe mais nos modelos: tire da lista`);
});

test("contract-check: adjetivo vago no Então e no manifest (#202)", () => {
  const vague = (c) => check(c).filter((f) => f.rule === "vague-term").map((f) => [f.level, f.line]);
  const lento = CONTRACT.replace("  - o vídeo existe no banco", "  - a resposta é rápida e segura");
  assert.equal(vague(lento).length, 1);
  assert.equal(vague(lento)[0][0], "warning");
  // Com número, literal ou aspas, a medida existe.
  assert.deepEqual(vague(CONTRACT.replace("  - o vídeo existe no banco", "  - a resposta é rápida (até 200 ms)")), []);
  assert.deepEqual(vague(CONTRACT.replace("  - o vídeo existe no banco", '  - mostra "Envio seguro"')), []);
  // Palavra dentro de outra não conta (inseguro, lentamente não estão na lista; "seguros" está).
  assert.deepEqual(vague(CONTRACT.replace("  - o vídeo existe no banco", "  - o aviso de inseguro não aparece")), []);
  // Critério vago no manifest avisa; coberto por item com Nota subjetivo, não.
  const crit = CONTRACT.replace("| envia vídeo |", "| envio intuitivo |");
  assert.equal(vague(crit).length, 1);
  const subj = crit.replace("- **Verificar:** http, db", "- **Verificar:** http, db\n- **Nota:** subjetivo; revisão manual");
  assert.deepEqual(vague(subj), []);
  // Item subjetivo também não avisa no Então.
  assert.deepEqual(vague(lento.replace("- **Verificar:** http, db", "- **Verificar:** http, db\n- **Nota:** subjetivo; revisão manual")), []);
});

test("contract-check: CLI (saída, --json, --strict e uso incorreto)", () => {
  const bin = join(import.meta.dirname, "../plugins/sdd/scripts/contract-check.mjs");
  const feature = (contract, plan = PLAN) => {
    const d = mkdtempSync(join(tmpdir(), "contract-"));
    writeFileSync(join(d, "contract.md"), contract);
    if (plan) writeFileSync(join(d, "plan.md"), plan);
    return d;
  };
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
  const ok = run(feature(CONTRACT));
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /✓ .*: 2 itens \(API 2\), 2 critérios/);
  const bad = feature(CONTRACT.replace("`API-UPLOAD-02` |", "— |"));
  const r = run(bad);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /ERRO .*contract\.md:\d+ \[manifest-row\] AC-F03-2 sem cobertura/);
  const json = JSON.parse(run(bad, "--json").stdout);
  assert.equal(json[0].findings.find((f) => f.level === "error").rule, "manifest-row");
  const aviso = feature(CONTRACT, PLAN.replace("(~12)", "(~45)"));
  assert.equal(run(aviso).status, 0);
  assert.equal(run(aviso, "--strict").status, 1);
  // spec.md ao lado também é lida (sobra de modelo reprova).
  const comSpec = feature(CONTRACT);
  writeFileSync(join(comSpec, "spec.md"), "# Spec\n\n## 1. Contexto\n\n<Nome da feature>\n");
  const rs = run(comSpec);
  assert.equal(rs.status, 1);
  assert.match(rs.stdout, /ERRO .*spec\.md:5 \[placeholder\]/);
  assert.equal(run(mkdtempSync(join(tmpdir(), "vazio-"))).status, 2);
  assert.equal(run().status, 2);
  assert.equal(run(feature(CONTRACT), "--xyz").status, 2);
  // Várias pastas: a sem contrato (feature sem spec) é pulada com aviso; nenhuma com contrato é uso incorreto.
  const vazia = mkdtempSync(join(tmpdir(), "vazio-"));
  const varias = run(feature(CONTRACT), vazia, "--json");
  assert.equal(varias.status, 0);
  assert.match(varias.stderr, /pulada \(sem contract\.md\)/);
  assert.equal(JSON.parse(varias.stdout).length, 1);
  assert.equal(run(vazia, mkdtempSync(join(tmpdir(), "vazio-"))).status, 2);
  assert.equal(run(join(vazia, "nao-existe"), feature(CONTRACT)).status, 2);
  assert.equal(run("-x", feature(CONTRACT)).status, 2);
  // O JSON traz o caminho de cada achado.
  assert.match(json[0].findings[0].path, /contract\.md$/);
});

// Cenário do issue #182: F15 parada de propósito, F20 em andamento, F21 (onda 7) e F22 (onda 9) independentes.
const PROGRESS = {
  features: [
    { id: "F02", status: "done", wave: 2, dependencies: [] },
    { id: "F15", status: "parked", wave: 6, dependencies: ["F02"] },
    { id: "F19", status: "done", wave: 8, dependencies: ["F02"] },
    { id: "F20", status: "in-progress", wave: 8, dependencies: ["F02"] },
    { id: "F21", status: "todo", wave: 7, dependencies: ["F02"] },
    { id: "F22", status: "todo", wave: 9, dependencies: ["F02", "F19"] },
    { id: "F23", status: "todo", wave: 9, dependencies: ["F20"] },
    { id: "F24", status: "todo", wave: 7, dependencies: ["F15"] },
    { id: "F25", status: "spec", wave: 9, dependencies: ["F19"] },
    { id: "F26", status: "todo", wave: 10, dependencies: ["F21", "F99"] },
  ],
};

test("progress: prontas por dependência direta, ignorando ondas e parked de fora", () => {
  const spec = readyFeatures(PROGRESS, { stage: "spec" });
  assert.deepEqual(spec.ready.map((f) => f.id), ["F21", "F22"]);
  assert.deepEqual(Object.fromEntries(spec.waiting.map((f) => [f.id, f.blockers.map((b) => `${b.id}:${b.status}`)])), {
    F23: ["F20:in-progress"],
    F24: ["F15:parked"],
    F26: ["F21:todo", "F99:missing"],
  });
  assert.deepEqual(readyFeatures(PROGRESS, { stage: "loop" }).ready.map((f) => f.id), ["F25"]);
  assert.deepEqual(readyFeatures(PROGRESS, { stage: "spec", wave: 9 }).ready.map((f) => f.id), ["F22"]);
  assert.deepEqual(blockers(PROGRESS, "F22"), []);
  assert.throws(() => readyFeatures(PROGRESS, { stage: "x" }), /etapa desconhecida/);
});

test("progress: awaiting-visual-approval é status válido, não entra no loop e segura quem depende (#316)", () => {
  const p = {
    features: [
      { id: "F30", status: "awaiting-visual-approval", dependencies: [] },
      { id: "F31", status: "spec", dependencies: ["F30"] },
    ],
  };
  assert.deepEqual(unknownStatuses(p), []);
  const loop = readyFeatures(p, { stage: "loop" });
  assert.deepEqual(loop.ready, []);
  assert.deepEqual(loop.waiting.map((f) => f.blockers.map((b) => `${b.id}:${b.status}`)), [["F30:awaiting-visual-approval"]]);
});

test("progress: lote recusa só dependência dentro da lista (direta ou indireta)", () => {
  assert.deepEqual(batchConflicts(PROGRESS, ["F21", "F22"]), []);
  assert.deepEqual(batchConflicts(PROGRESS, ["F21", "F26"]), [{ id: "F26", dependsOn: ["F21"] }]);
  assert.deepEqual(batchConflicts(PROGRESS, ["F02", "F26"]), [{ id: "F26", dependsOn: ["F02"] }]);
  // Ciclo no grafo não trava o percurso.
  const ciclo = { features: [{ id: "F01", dependencies: ["F02"] }, { id: "F02", dependencies: ["F01"] }] };
  assert.deepEqual(batchConflicts(ciclo, ["F01"]), []);
  assert.equal(batchConflicts(ciclo, ["F01", "F02"]).length, 2);
});

test("ready: CLI (listagem, --check, --json e uso incorreto)", () => {
  const bin = join(import.meta.dirname, "../plugins/sdd/scripts/ready.mjs");
  const file = join(mkdtempSync(join(tmpdir(), "progress-")), "progress.json");
  writeFileSync(file, JSON.stringify(PROGRESS));
  const run = (...args) => spawnSync(process.execPath, [bin, "--file", file, ...args], { encoding: "utf8" });
  const spec = run("--stage", "spec");
  assert.equal(spec.status, 0, spec.stderr);
  assert.match(spec.stdout, /✓ F21 \(onda 7\)/);
  assert.match(spec.stdout, /… F24 \(onda 7\) espera F15 parked/);
  assert.deepEqual(JSON.parse(run("--json").stdout).ready.map((f) => f.id), ["F25"]);
  assert.equal(run("--check", "F21", "f22").status, 0);
  const bad = run("--check", "F21", "F26");
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /F26 depende de F21/);
  assert.equal(run("--check", "F77").status, 1);
  assert.equal(run("--check", "F21", "F21").status, 0);
  assert.equal(run("--wave", "").status, 2);
  assert.match(run("--wave", "42").stdout, /nenhuma feature em spec na onda 42/);
  const typo = join(mkdtempSync(join(tmpdir(), "progress-")), "progress.json");
  writeFileSync(typo, JSON.stringify({ features: [{ id: "F01", status: "parkd", dependencies: [] }] }));
  assert.match(spawnSync(process.execPath, [bin, "--file", typo], { encoding: "utf8" }).stderr, /F01 com status desconhecido "parkd"/);
  assert.equal(run("--check").status, 2);
  assert.equal(run("F21").status, 2);
  assert.equal(run("--stage", "x").status, 2);
  assert.equal(run("--wave", "nove").status, 2);
  assert.equal(spawnSync(process.execPath, [bin, "--file", file + ".nao"], { encoding: "utf8" }).status, 2);
});

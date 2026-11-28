// Testes do verificador de contraste do tema e das regras de design system do gate architecture (#313).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { applySkips, checkContrast, collectVariables, composite, contrastRatio, defaultPairs, formatReport, parseColor, resolveVariable, rgbToOklab } from "../plugins/flow/scripts/lib/contrast.mjs";
import { checkNextFile, checkThemeContrast, checkUiInputFont, themeCss } from "../plugins/flow/scripts/lib/structure.mjs";

const FIXTURE = join(import.meta.dirname, "fixtures/contrast/shadcn-neutral.css");
const SHADCN = readFileSync(FIXTURE, "utf8");
const CLI = join(import.meta.dirname, "../plugins/flow/scripts/contrast.mjs");
const LAYERS = join(import.meta.dirname, "../plugins/flow/scripts/layers.mjs");

// Tema neutro corrigido: borda de campo, anel e muted-foreground com 3:1 e 4,5:1 nos dois temas.
const FIXED = SHADCN.replace("--muted-foreground: oklch(0.556 0 0);", "--muted-foreground: oklch(0.5 0 0);")
  .replace("--input: oklch(0.922 0 0);", "--input: oklch(0.6 0 0);")
  .replace("--ring: oklch(0.708 0 0);", "--ring: oklch(0.45 0 0);")
  .replace("--input: oklch(1 0 0 / 15%);", "--input: oklch(0.55 0 0);")
  .replace("outline-ring/50", "outline-ring");

const tree = (files) => {
  const d = mkdtempSync(join(tmpdir(), "harness-contrast-"));
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(join(d, f, ".."), { recursive: true });
    writeFileSync(join(d, f), typeof c === "string" ? c : JSON.stringify(c));
  }
  return d;
};
const find = (result, theme, fg, bg, fgOpacity) => result.results.find((r) => r.theme === theme && r.fg === fg && r.bg === bg && r.fgOpacity === fgOpacity);
const near = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

// ---------- cores e fórmulas ----------

test("contraste: fórmula da WCAG nos extremos e sem arredondar", () => {
  near(contrastRatio(parseColor("#000"), parseColor("#fff")), 21);
  near(contrastRatio(parseColor("#fff"), parseColor("#fff")), 1);
  // #767676 sobre branco é o cinza mais claro que passa 4,5:1 (4,54); #777777 fica em 4,48.
  assert.ok(contrastRatio(parseColor("#767676"), parseColor("#fff")) >= 4.5);
  assert.ok(contrastRatio(parseColor("#777"), parseColor("#fff")) < 4.5);
});

test("contraste: hex, rgb, hsl, oklch, oklab e color-mix", () => {
  assert.deepEqual(parseColor("#ff000080"), { r: 1, g: 0, b: 0, a: 128 / 255 });
  assert.deepEqual(parseColor("rgb(255 0 0 / 50%)"), { r: 1, g: 0, b: 0, a: 0.5 });
  assert.deepEqual(parseColor("rgba(255, 0, 0, 0.5)"), { r: 1, g: 0, b: 0, a: 0.5 });
  const hsl = parseColor("hsl(120 100% 25%)");
  near(hsl.g, 0.5);
  near(parseColor("hsl(-240 100% 50%)").g, 1, 1e-9); // matiz negativo normaliza
  // OKLab do vermelho sRGB (CSS Color 4): L 0,62796, a 0,22486, b 0,12585.
  const lab = rgbToOklab({ r: 1, g: 0, b: 0 });
  near(lab.l, 0.62796);
  near(lab.a, 0.22486);
  near(lab.b, 0.12585);
  const red = parseColor("oklch(0.62796 0.25768 29.2339)");
  near(red.r, 1, 1e-3);
  near(red.g, 0, 1e-3);
  near(parseColor("oklab(0.62796 0.22486 0.12585)").r, 1, 1e-3);
  near(parseColor("oklch(1 0 0)").r, 1, 1e-6);
  assert.equal(parseColor("oklch(1 0 0 / 15%)").a, 0.15);
  // color-mix do modificador de opacidade do Tailwind v4: mesma cor, alpha 0,5.
  const mixed = parseColor("color-mix(in oklab, oklch(0.708 0 0) 50%, transparent)");
  near(mixed.a, 0.5);
  near(mixed.r, parseColor("oklch(0.708 0 0)").r, 1e-6);
  const gray = parseColor("color-mix(in srgb, #000, #fff)");
  near(gray.r, 0.5);
  assert.throws(() => parseColor("color-mix(in hsl, red, blue)"), /color-mix não suportado/);
  assert.throws(() => parseColor("currentColor"), /cor não suportada/);
});

test("contraste: mistura de alpha sobre o fundo (bg-destructive/10 e ring/50)", () => {
  const half = composite(parseColor("#000"), parseColor("#fff"), 0.5);
  near(half.r, 0.5);
  assert.equal(half.a, 1);
  const css = [":root { --background: #fff; --destructive: #b91c1c; --ring: #000; }"];
  const r = checkContrast({
    css,
    themes: [{ name: "light", selectors: [":root"] }],
    pairs: [
      { fg: "destructive", bg: "destructive", bgOpacity: 0.1, min: 4.5, kind: "text" },
      { fg: "ring", bg: "background", fgOpacity: 0.5, min: 3, kind: "ui" },
    ],
  });
  const tint = composite(parseColor("#b91c1c"), parseColor("#fff"), 0.1);
  near(r.results[0].ratio, Math.round(contrastRatio(parseColor("#b91c1c"), tint) * 100) / 100);
  // preto a 50% sobre branco = cinza 0,5 em sRGB codificado: 3,98:1.
  assert.equal(r.results[1].ratio, 3.98);
});

// ---------- CSS ----------

test("contraste: variáveis de :root, .dark, .light e @theme inline com var() resolvido", () => {
  const css = [
    "@theme inline { --color-brand: var(--brand); --color-only: #123456; }",
    ":root { --brand: var(--base, #000); --base: oklch(0.5 0 0); } @media (prefers-color-scheme: dark) { :root { --brand: #fff; } }",
    ".dark { --base: oklch(0.9 0 0); } .light { --brand: #111; } @layer base { :root { --layered: #222; } }",
  ];
  const v = collectVariables(css);
  assert.equal(resolveVariable(v.get("light"), "--color-brand"), "#111", ".light vence :root no claro");
  assert.equal(resolveVariable(v.get("dark"), "--color-brand"), "oklch(0.9 0 0)", "@media não vale como tema base");
  assert.equal(v.get("light").get("--layered"), "#222");
  assert.equal(resolveVariable(new Map([["--a", "var(--x, var(--y, #abc))"]]), "--a"), "#abc");
  assert.throws(() => resolveVariable(new Map([["--a", "var(--b)"], ["--b", "var(--a)"]]), "--a"), /ciclo/);
  // par por nome do @theme (--color-only) sem a variável crua
  const r = checkContrast({ css: [...css, ":root { --background: #fff; }"], pairs: [{ fg: "only", bg: "background", min: 4.5, kind: "text" }] });
  assert.equal(r.ok, true);
});

// ---------- casos reais ----------

test("contraste: o tema neutro do shadcn reprova a borda do campo (1,26:1) e o ring/50 (1,54:1)", () => {
  const css = [SHADCN];
  const r = checkContrast({ css, pairs: defaultPairs(css, { ringOpacity: [0.5] }) });
  assert.equal(r.ok, false);
  assert.equal(find(r, "light", "input", "background").ratio, 1.26);
  assert.equal(find(r, "light", "input", "background").status, "fail");
  assert.equal(find(r, "light", "ring", "background", 0.5).ratio, 1.54);
  assert.equal(find(r, "light", "ring", "background").status, "fail");
  assert.equal(find(r, "dark", "input", "card").status, "fail", "--input com 15% de alpha no escuro");
  assert.equal(find(r, "light", "foreground", "background").status, "pass");
  assert.match(formatReport(r), /✗ \[light\] input sobre background: 1\.26:1 \(mínimo 3:1, ui; borda do campo\)/);
});

test("contraste: pares padrão cobrem os papéis do tema e só os que existem", () => {
  const pairs = defaultPairs([SHADCN]).map((p) => `${p.fg}/${p.bg}/${p.min}`);
  for (const p of ["foreground/background/4.5", "primary-foreground/primary/4.5", "sidebar-primary-foreground/sidebar-primary/4.5", "card-foreground/card/4.5", "muted-foreground/muted/4.5", "muted-foreground/popover/4.5", "foreground/muted/4.5", "destructive/background/4.5", "input/background/3", "input/card/3", "ring/card/3"]) {
    assert.ok(pairs.includes(p), p);
  }
  assert.equal(pairs.filter((p) => p === "muted-foreground/muted/4.5").length, 1, "sem par repetido");
  assert.ok(!pairs.some((p) => p.startsWith("success")), "papel ausente não vira par");
  assert.ok(!pairs.some((p) => p.includes("chart")), "chart não tem -foreground");
  assert.ok(!defaultPairs([SHADCN]).some((p) => p.fgOpacity), "ring/50 só quando o projeto usa");
});

test("contraste: tema corrigido passa; par sem variável não passa por omissão; skip com motivo", () => {
  const css = [FIXED];
  const ok = checkContrast({ css, pairs: defaultPairs(css) });
  assert.deepEqual(ok.failures.map((f) => `${f.theme} ${f.fg}/${f.bg} ${f.ratio}`), []);
  assert.equal(ok.ok, true);
  const missing = checkContrast({ css, pairs: [{ fg: "success", bg: "background", min: 4.5, kind: "text" }] });
  assert.equal(missing.ok, false);
  assert.match(missing.failures[0].error, /--success não definida/);
  const shadcn = checkContrast({ css: [SHADCN] });
  const skipped = applySkips(shadcn, [{ fg: "input", bg: "background", reason: "x" }, { fg: "input", bg: "card", reason: "x" }, { fg: "ring", bg: "background", reason: "x" }, { fg: "ring", bg: "card", theme: "light", reason: "x" }, { fg: "muted-foreground", bg: "muted", reason: "x" }]);
  assert.equal(skipped.ok, true);
  assert.equal(skipped.results.filter((r) => r.status === "skipped").length, 7);
  assert.match(formatReport(skipped), /7 dispensado\(s\)/);
});

// ---------- CLI ----------

test("theme-contrast: saída 0, 1 e 2, --json e --pairs com skip", () => {
  const d = tree({ "fixed.css": FIXED, "extra.json": { pairs: [{ fg: "primary", bg: "muted", min: 7, kind: "text" }], skip: [] } });
  const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: d, encoding: "utf8" });
  const bad = cli("--ring-opacity", "0.5", FIXTURE);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /ring sobre background fg\/50: 1\.54:1/);
  const good = cli("fixed.css");
  assert.equal(good.status, 0, good.stdout);
  assert.match(good.stdout, /contraste ok: \d+ pares medidos/);
  const json = JSON.parse(cli("--json", "--pairs", "extra.json", "fixed.css").stdout);
  assert.equal(json.ok, true);
  assert.ok(json.results.some((r) => r.fg === "primary" && r.bg === "muted" && r.min === 7));
  assert.equal(cli().status, 2);
  assert.equal(cli("--nada", "fixed.css").status, 2);
  assert.equal(cli("nao-existe.css").status, 2);
  assert.equal(cli("--only-pairs", "fixed.css").status, 2);
  assert.equal(cli("--help").status, 0);
});

// ---------- regras do gate architecture ----------

const VIEW = "features/o/list/view/list-view.tsx";
const rules = (src, f = VIEW, cfg = { mode: "error" }) => checkNextFile(f, src, cfg).map((x) => `${x.rule}:${x.level}`);

test("valor-arbitrario: tamanho, fonte, raio e cor em [] fora de components/ui, em aviso", () => {
  assert.deepEqual(rules('<div className="h-[44px] text-[13px] rounded-[10px] bg-[#fff]" />'), Array(4).fill("valor-arbitrario:warn"));
  assert.deepEqual(rules('<p className="md:hover:text-[#333] border-t-[oklch(0.9_0_0)] min-h-[2.75rem] rounded-tl-[6px]" />'), Array(4).fill("valor-arbitrario:warn"));
  assert.deepEqual(rules('<p className="h-[44px]" />', VIEW, { mode: "error", rules: { "valor-arbitrario": "error" } }), ["valor-arbitrario:error"]);
  assert.deepEqual(rules('<p className="h-[44px]" />', "components/ui/button.tsx"), [], "o design system pode");
  assert.deepEqual(rules('<p className="h-[44px]" />', "features/o/list/view/list-view.test.tsx"), []);
});

test("valor-arbitrario: não acusa token, env, var, calc com token, grid, unidade relativa nem variante", () => {
  const ok = [
    "pb-[env(safe-area-inset-bottom)]",
    "h-[var(--header-height)]",
    "w-[calc(100%-var(--sidebar-width))]",
    "h-[calc(--spacing(11)+2px)]",
    "h-[--spacing(11)]",
    "text-[length:var(--text-fluid)]",
    "grid-cols-[1fr_2fr]",
    "grid-template-columns-[repeat(2,1fr)]",
    "w-[85%]",
    "h-[100dvh]",
    "max-w-[60ch]",
    "z-[60]",
    "data-[state=open]:bg-accent",
    "[&>svg]:size-4",
    "min-[400px]:flex",
    "bg-[url(/hero.png)]",
    "shadow-[0_1px_2px_rgba(0,0,0,.1)]",
    "border-[3px]",
    "ring-[3px]",
  ];
  assert.deepEqual(rules(`<div className="${ok.join(" ")}" />`), []);
});

test("input-fonte-pequena: text-sm em Input, Textarea e SelectTrigger fora de components/ui", () => {
  assert.deepEqual(rules('<Input className="md:text-sm" />'), ["input-fonte-pequena:warn"]);
  assert.deepEqual(rules('<Input\n  onChange={(e) => set(e.target.value)}\n  className={cn("w-full", "text-sm")}\n/>'), ["input-fonte-pequena:warn"]);
  assert.deepEqual(rules('<Textarea className="text-xs" />'), ["input-fonte-pequena:warn"]);
  assert.deepEqual(rules('<SelectTrigger className="w-40 sm:text-sm">'), ["input-fonte-pequena:warn"]);
  assert.deepEqual(rules('<Input className="h-control" /><p className="text-sm">dica</p>'), [], "text-sm fora da tag do campo");
  assert.deepEqual(rules('<InputGroup className="text-sm" /><Input />'), []);
  assert.deepEqual(rules('<Input className="text-sm" />', "components/ui/input-group.tsx"), []);
});

test("input-fonte-pequena: input gerado com md:text-sm só é acusado sem wrapper nem override", () => {
  const generated = 'function Input({ className, ...props }) {\n  return <input className={cn("h-8 text-base md:text-sm", className)} {...props} />\n}';
  const select = 'function SelectItem() {\n  return <div className="text-sm" />\n}\nfunction SelectTrigger() {\n  return <button className="text-sm" />\n}\n';
  const base = { "components/ui/input.tsx": generated, "components/ui/select.tsx": select };
  const run = (files, css = []) => {
    const d = tree(files);
    return checkUiInputFont(d, Object.keys(files), { mode: "error" }, css).map((f) => `${f.file}:${f.line}:${f.level}`);
  };
  assert.deepEqual(run(base), ["components/ui/input.tsx:2:warn", "components/ui/select.tsx:5:warn"]);
  assert.deepEqual(run({ "components/ui/select.tsx": select.replace('<button className="text-sm"', "<button") }), [], "text-sm do SelectItem não conta");
  const wrapper = 'import { Input } from "@/components/ui/input";\nexport function TextField(p) { return <Input className="text-base" {...p} /> }';
  assert.deepEqual(run({ ...base, "components/molecules/text-field.tsx": wrapper }), ["components/ui/select.tsx:5:warn"]);
  assert.deepEqual(run(base, [{ rel: "app/globals.css", text: "@layer base { input, textarea, select { font-size: max(16px, 1em); } }" }]), []);
  assert.deepEqual(run(base, [{ rel: "app/globals.css", text: "@media (pointer: coarse) { input, select, textarea { @apply text-base; } }" }]), []);
  assert.deepEqual(checkUiInputFont(tree(base), Object.keys(base), { mode: "error", rules: { "input-fonte-pequena": "off" } }), []);
});

// ---------- contraste-tema no gate ----------

test("contraste-tema: acha o globals.css por app, segue @import relativo e acusa com arquivo:linha", async () => {
  const d = tree({
    "apps/web/app/globals.css": '@import "tailwindcss";\n@import "./brand.css";\n',
    "apps/web/app/brand.css": SHADCN,
    "apps/admin/src/app/globals.css": FIXED,
    "apps/web/node_modules/x/app/globals.css": SHADCN,
  });
  assert.deepEqual(themeCss(d, { roots: ["apps"] }).files.map((f) => f.rel), ["apps/admin/src/app/globals.css", "apps/web/app/globals.css"]);
  const found = await checkThemeContrast(d, { mode: "error", roots: ["apps"] });
  assert.ok(found.length > 0);
  assert.ok(found.every((f) => f.file === "apps/web/app/globals.css" && f.level === "error" && f.rule === "contraste-tema"));
  assert.ok(found.some((f) => /\[light\] input sobre background: 1\.26:1/.test(f.message)));
  assert.ok(found.some((f) => /\[light\] ring sobre background fg\/50: 1\.54:1/.test(f.message)), "outline-ring/50 do próprio CSS do shadcn");
  // em warn, aviso
  assert.ok((await checkThemeContrast(d, { mode: "warn", roots: ["apps"] })).every((f) => f.level === "warn"));
  assert.deepEqual(await checkThemeContrast(d, { mode: "error", roots: ["apps"], rules: { "contraste-tema": "off" } }), []);
});

test("contraste-tema: ring-ring/50 no projeto, pares e skip da config, CSS ausente", async () => {
  const d = tree({ "app/globals.css": FIXED, "components/molecules/f.tsx": '<input className="focus-visible:ring-ring/50" />' });
  const ring = await checkThemeContrast(d, { mode: "error" });
  assert.ok(ring.some((f) => /\[light\] ring sobre background fg\/50/.test(f.message)), JSON.stringify(ring));
  const skip = (theme) => ["background", "card"].map((bg) => ({ fg: "ring", bg, fgOpacity: 0.5, theme, reason: "anel em duas camadas" }));
  assert.deepEqual(await checkThemeContrast(d, { mode: "error" }, { contrast: { skip: [...skip("light"), ...skip("dark")] } }), []);
  const noReason = await checkThemeContrast(d, { mode: "error" }, { contrast: { skip: [{ fg: "ring", bg: "background" }] } });
  assert.ok(noReason.some((f) => /sem motivo/.test(f.message)));
  const extra = await checkThemeContrast(tree({ "app/globals.css": FIXED }), { mode: "error" }, { contrast: { pairs: [{ fg: "chart-1", bg: "background", reason: "rótulo do gráfico" }] } });
  assert.deepEqual(extra.map((f) => f.message.split(":")[0]), ["[light] chart-1 sobre background", "[dark] chart-1 sobre background"]);
  const none = await checkThemeContrast(tree({ "page.tsx": "" }), { mode: "error" });
  assert.deepEqual(none.map((f) => [f.level, /CSS do tema não encontrado/.test(f.message)]), [["warn", true]]);
  const configured = await checkThemeContrast(tree({ "styles/theme.css": FIXED }), { mode: "error" }, { contrast: { css: ["styles/theme.css", "styles/falta.css"] } });
  assert.deepEqual(configured.map((f) => f.message), ["styles/falta.css de ui.contrast.css não existe"]);
});

test("contraste-tema: usa o verificador do pacote de ui.designSystem.theme quando instalado", async () => {
  const d = tree({
    "package.json": { name: "app" },
    "app/globals.css": FIXED,
    "node_modules/tema/package.json": { name: "tema", type: "module", exports: { "./test": "./test.js", "./theme.css": "./theme.css" } },
    "node_modules/tema/theme.css": ":root { --surface: #fff; }",
    "node_modules/tema/test.js": 'export const DEFAULT_PAIRS = [{ fg: "foreground", bg: "surface", min: 4.5, kind: "text" }];\nexport function checkContrast({ css, pairs }) { const r = pairs.map((p) => ({ ...p, theme: "light", ratio: 1, status: css[0].includes("--surface") ? "fail" : "pass" })); return { ok: false, results: r, failures: r }; }',
  });
  const found = await checkThemeContrast(d, { mode: "error" }, { designSystem: { theme: "tema" } });
  assert.deepEqual(found.map((f) => f.message.replace(/:.*\(verificador/, " (verificador").replace(/;.*/, "")), ["[light] foreground sobre surface (verificador de tema)"]);
  // pacote ausente: vale o embutido, e o tema corrigido passa
  assert.deepEqual(await checkThemeContrast(d, { mode: "error" }, { designSystem: { theme: "outro" } }), []);
});

test("layers: contraste-tema em error falha o gate; o resto do Next segue em aviso", () => {
  const d = tree({
    "package.json": { name: "x" },
    "app/globals.css": SHADCN,
    "features/o/list/view/list-view.tsx": '<div className="h-[44px]" />',
    ".harness/config.json": { architecture: { next: { rules: { "contraste-tema": "error", "valor-arbitrario": "warn" } } } },
  });
  execFileSync("git", ["init", "-q"], { cwd: d });
  const r = spawnSync(process.execPath, [LAYERS], { cwd: d, encoding: "utf8" });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /✗ app\/globals\.css:\d+ — \[light\] input sobre background: 1\.26:1/);
  assert.match(r.stdout, /! features\/o\/list\/view\/list-view\.tsx:1 — h-\[44px\] é valor arbitrário/);
  writeFileSync(join(d, "app/globals.css"), FIXED);
  const ok = spawnSync(process.execPath, [LAYERS], { cwd: d, encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout);
});

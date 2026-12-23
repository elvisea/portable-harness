import { test } from "node:test";
import assert from "node:assert/strict";
import { classify } from "../cli/validate-plugins.mjs";

const BIN = "claude.ai refuses a plugin with files in its bin/ folder, though Claude Code loads it.";

test("validate-plugins: tolera só o aviso do bin/ do claude.ai (#328)", () => {
  const ok = classify({ success: false, manifest: { errors: [], warnings: [] }, contents: [{ file: "bin", errors: [], warnings: [{ message: BIN }] }], directory: { findings: [] } });
  assert.deepEqual(ok.blocking, []);
  assert.equal(ok.tolerated.length, 1);
});

test("validate-plugins: outro aviso, erro, achado do catálogo e falha sem achado reprovam", () => {
  const r = classify({
    success: false,
    manifest: { file: "plugin.json", errors: [{ message: "campo inválido" }], warnings: [{ message: "No icon (ICON_MISSING)" }] },
    contents: [{ file: "bin", warnings: [{ message: BIN }] }],
    directory: { findings: [{ message: "README ausente" }] },
  });
  assert.equal(r.blocking.length, 3);
  assert.equal(r.tolerated.length, 1);
  assert.deepEqual(classify({ success: false }).blocking.length, 1);
  assert.deepEqual(classify({ success: true, contents: [] }), { blocking: [], tolerated: [] });
});

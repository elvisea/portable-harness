// Leva ao worktree novo a spec de uma feature (docs/features/<id>-*/ e a entrada no progress.json)
// que ficou sem commit no checkout principal, como o sdd:spec deixa (#332). Só copia: a origem fica intacta.
// Único ponto do flow que conhece o formato do sdd; sem progress.json, não faz nada.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { run } from "./sh.mjs";

export const FEATURES_DIR = "docs/features";
const PROGRESS = `${FEATURES_DIR}/progress.json`;

/** Recuo e quebra final do JSON, para regravar o progress.json sem mexer no formato do resto. */
function jsonStyle(text) {
  const indent = text.match(/\n([ \t]+)\S/)?.[1] ?? "  ";
  return { indent, eol: text.endsWith("\n") ? "\n" : "" };
}

function readJson(file) {
  try {
    const text = readFileSync(file, "utf8");
    return { text, data: JSON.parse(text) };
  } catch {
    return null;
  }
}

/** Arquivos da pasta com mudança no checkout principal (modificados ou não versionados; apagados ficam de fora). */
function dirtyFiles(root, rel) {
  const r = run("git", ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", rel], { cwd: root });
  if (r.code !== 0) return [];
  return r.stdout.split("\0").filter(Boolean)
    .filter((e) => !e.slice(0, 2).includes("D"))
    .map((e) => e.slice(3));
}

/**
 * Copia de `mainRoot` para `dest` a spec sem commit da feature ligada a `issue` no progress.json.
 * Nunca sobrescreve arquivo diferente no destino: registra em `conflicts`.
 * Devolve null quando não há feature ligada à issue nem nada a levar.
 */
export function carryFeatureSpec(mainRoot, dest, issue) {
  if (!/^\d+$/.test(String(issue))) return null;
  const main = readJson(join(mainRoot, PROGRESS));
  const feature = (main?.data?.features ?? []).find((f) => String(f?.issue) === String(issue));
  if (!feature?.id) return null;

  const out = { feature: feature.id, files: [], progress: null, conflicts: [] };
  const featuresAbs = join(mainRoot, FEATURES_DIR);
  const dirs = existsSync(featuresAbs)
    ? readdirSync(featuresAbs, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.startsWith(`${feature.id}-`)).map((d) => d.name)
    : [];
  for (const name of dirs) {
    for (const rel of dirtyFiles(mainRoot, `${FEATURES_DIR}/${name}`)) {
      const src = join(mainRoot, rel);
      const dst = join(dest, rel);
      if (!existsSync(src)) continue;
      if (existsSync(dst)) {
        if (!readFileSync(src).equals(readFileSync(dst))) out.conflicts.push(rel);
        continue;
      }
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(src, dst);
      out.files.push(rel);
    }
  }

  // Só a entrada desta feature: as outras do lote ficam com os worktrees delas.
  const dstProgress = join(dest, PROGRESS);
  const wt = readJson(dstProgress);
  if (!existsSync(dstProgress)) {
    mkdirSync(dirname(dstProgress), { recursive: true });
    writeFileSync(dstProgress, main.text);
    out.progress = "file";
  } else if (!Array.isArray(wt?.data?.features)) {
    out.conflicts.push(PROGRESS);
  } else {
    const i = wt.data.features.findIndex((f) => f?.id === feature.id);
    if (i === -1 || !isDeepStrictEqual(wt.data.features[i], feature)) {
      if (i === -1) wt.data.features.push(feature);
      else wt.data.features[i] = feature;
      const { indent, eol } = jsonStyle(wt.text);
      writeFileSync(dstProgress, JSON.stringify(wt.data, null, indent) + eol);
      out.progress = "entry";
    }
  }
  if (!out.files.length && !out.progress && !out.conflicts.length) return null;
  return out;
}

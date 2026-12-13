// Leva ao worktree novo a spec de uma feature (docs/features/<id>-*/ e a entrada no progress.json)
// que ficou sem commit no checkout principal, como o sdd:spec deixa (#332). Só copia: a origem fica intacta.
// Único ponto do flow que conhece o formato do sdd; sem progress.json na raiz do repositório, não faz nada.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function readJson(file) {
  if (!existsSync(file)) return null;
  const text = readFileSync(file, "utf8");
  return { text, data: parse(text) };
}

/** Caminhos com mudança no checkout principal (modificados ou não versionados). */
function dirtyPaths(root, rel) {
  const r = run("git", ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--", rel], { cwd: root });
  if (r.code !== 0) return [];
  // Com -z e --no-renames, cada entrada é "XY caminho". Apagados (e conflitos com D) ficam de fora: não há o que copiar.
  return r.stdout.split("\0").filter(Boolean)
    .filter((e) => !e.slice(0, 2).includes("D"))
    .map((e) => e.slice(3));
}

const isFile = (p) => existsSync(p) && lstatSync(p).isFile();

/**
 * Copia de `mainRoot` para `dest` a spec sem commit da feature ligada a `issue` no progress.json.
 * Só a issue da feature: a sub-issue de fase (`phases[].issue`) parte da epic branch, que já tem a spec.
 * Nunca sobrescreve no destino o que divergiu: registra em `conflicts`.
 * Devolve null quando não há feature ligada à issue nem nada a levar.
 */
export function carryFeatureSpec(mainRoot, dest, issue) {
  if (!/^\d+$/.test(String(issue))) return null;
  const main = readJson(join(mainRoot, PROGRESS));
  const feature = (main?.data?.features ?? []).find((f) => String(f?.issue) === String(issue));
  if (!feature?.id) return null;

  const out = { feature: feature.id, files: [], progress: null, conflicts: [] };
  const featuresAbs = join(mainRoot, FEATURES_DIR);
  const dirs = readdirSync(featuresAbs, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.startsWith(`${feature.id}-`)).map((d) => d.name);
  for (const name of dirs) {
    for (const rel of dirtyPaths(mainRoot, `${FEATURES_DIR}/${name}`)) {
      const src = join(mainRoot, rel);
      const dst = join(dest, rel);
      if (!isFile(src)) continue;
      if (existsSync(dst)) {
        if (!isFile(dst) || !readFileSync(src).equals(readFileSync(dst))) out.conflicts.push(rel);
        continue;
      }
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(src, dst);
      out.files.push(rel);
    }
  }

  // A entrada só vai quando mudou no checkout principal e o destino ainda tem a versão do HEAD de lá:
  // branch existente mais adiantada (status, phases) não volta atrás.
  if (dirtyPaths(mainRoot, PROGRESS).length) {
    const head = run("git", ["show", `HEAD:${PROGRESS}`], { cwd: mainRoot });
    const headEntry = head.code === 0 ? (parse(head.stdout)?.features ?? []).find((f) => f?.id === feature.id) : undefined;
    const dstProgress = join(dest, PROGRESS);
    const wt = readJson(dstProgress);
    if (!wt) {
      // Projeto sem progress.json na base: um arquivo novo só com esta feature, para o lote não conflitar.
      const { features: _, ...top } = main.data;
      const { indent, eol } = jsonStyle(main.text);
      mkdirSync(dirname(dstProgress), { recursive: true });
      writeFileSync(dstProgress, JSON.stringify({ ...top, features: [feature] }, null, indent) + eol);
      out.progress = "file";
    } else if (!Array.isArray(wt.data?.features)) {
      out.conflicts.push(PROGRESS);
    } else {
      const i = wt.data.features.findIndex((f) => f?.id === feature.id);
      const current = i === -1 ? undefined : wt.data.features[i];
      if (isDeepStrictEqual(current, feature)) {
        // já está igual
      } else if (isDeepStrictEqual(current, headEntry)) {
        if (i === -1) wt.data.features.push(feature);
        else wt.data.features[i] = feature;
        const { indent, eol } = jsonStyle(wt.text);
        writeFileSync(dstProgress, JSON.stringify(wt.data, null, indent) + eol);
        out.progress = "entry";
      } else {
        out.conflicts.push(PROGRESS);
      }
    }
  }
  if (!out.files.length && !out.progress && !out.conflicts.length) return null;
  return out;
}

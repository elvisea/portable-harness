// JSON como o Biome e o Prettier formatam: 2 espaços, objetos expandidos e arrays numa linha só
// quando cabem na largura. Assim o arquivo que o harness grava passa no format do projeto.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Largura de linha do formatter do projeto: biome.json(c) ou .prettierrc(.json); padrão 80. */
export function lineWidth(root) {
  const read = (f) => {
    try {
      // biome.jsonc aceita comentário: tira os de linha antes do parse.
      return JSON.parse(readFileSync(join(root, f), "utf8").replace(/^\s*\/\/.*$/gm, ""));
    } catch {
      return null;
    }
  };
  for (const f of ["biome.json", "biome.jsonc"]) {
    if (!existsSync(join(root, f))) continue;
    const b = read(f);
    return b?.json?.formatter?.lineWidth ?? b?.formatter?.lineWidth ?? 80;
  }
  for (const f of [".prettierrc", ".prettierrc.json"]) if (existsSync(join(root, f))) return read(f)?.printWidth ?? 80;
  return 80;
}

export function formatJson(value, width = 80) {
  const fmt = (v, indent, column) => {
    if (Array.isArray(v)) {
      if (!v.length) return "[]";
      const items = v.map((x) => fmt(x, `${indent}  `, indent.length + 2));
      const flat = `[${items.join(", ")}]`;
      // A vírgula depois do valor conta na largura.
      if (!flat.includes("\n") && column + flat.length + 1 <= width) return flat;
      return `[\n${items.map((i) => `${indent}  ${i}`).join(",\n")}\n${indent}]`;
    }
    if (v !== null && typeof v === "object") {
      const keys = Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== "function");
      if (!keys.length) return "{}";
      const lines = keys.map((k) => {
        const prefix = `${indent}  ${JSON.stringify(k)}: `;
        return prefix + fmt(v[k], `${indent}  `, prefix.length);
      });
      return `{\n${lines.join(",\n")}\n${indent}}`;
    }
    return JSON.stringify(v);
  };
  return `${fmt(value, "", 0)}\n`;
}

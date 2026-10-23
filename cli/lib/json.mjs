// JSON como o Biome e o Prettier formatam: objetos expandidos, arrays numa linha só quando cabem
// na largura e a indentação do projeto. Assim o arquivo que o harness grava passa no format.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Lê um JSON; arquivo ausente devolve `fallback`. */
export const readJson = (f, fallback) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : fallback);

/** JSONC → JSON: tira comentários `//` e `/* *\/` fora de strings e a vírgula antes de `}`/`]`. */
export function stripJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const end = /"(?:[^"\\]|\\.)*"/y;
      end.lastIndex = i;
      const m = end.exec(text);
      out += m ? m[0] : text.slice(i);
      i += m ? m[0].length - 1 : text.length;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2);
      if (i < 0) break;
      i++;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

const readJsonc = (f) => {
  try {
    return JSON.parse(stripJsonc(readFileSync(f, "utf8")));
  } catch {
    return null;
  }
};

/**
 * Estilo do formatter do projeto: { width, indent }. Biome (`biome.json(c)`, `json.formatter` vence
 * `formatter`; padrão do Biome: tab e 80) ou Prettier (`.prettierrc*` em JSON ou YAML simples, ou
 * `package.json#prettier`; padrão: 2 espaços e 80). Sem formatter: 2 espaços e 80.
 */
export function jsonStyle(root) {
  for (const f of ["biome.json", "biome.jsonc"]) {
    if (!existsSync(join(root, f))) continue;
    const b = readJsonc(join(root, f)) ?? {};
    const pick = (k) => b.json?.formatter?.[k] ?? b.formatter?.[k];
    const tabs = (pick("indentStyle") ?? "tab") === "tab";
    return { width: pick("lineWidth") ?? 80, indent: tabs ? "\t" : " ".repeat(pick("indentWidth") ?? 2), formatter: "biome" };
  }
  const prettier = (() => {
    for (const f of [".prettierrc", ".prettierrc.json", ".prettierrc.json5", ".prettierrc.yaml", ".prettierrc.yml"]) {
      if (!existsSync(join(root, f))) continue;
      const text = readFileSync(join(root, f), "utf8");
      const asJson = readJsonc(join(root, f));
      if (asJson) return asJson;
      // YAML simples (`printWidth: 100`): só as chaves que importam aqui.
      const num = (k) => Number(text.match(new RegExp(`^\\s*${k}\\s*:\\s*(\\d+)`, "m"))?.[1]) || undefined;
      return { printWidth: num("printWidth"), tabWidth: num("tabWidth"), useTabs: /^\s*useTabs\s*:\s*true/m.test(text) };
    }
    return readJsonc(join(root, "package.json"))?.prettier ?? null;
  })();
  if (prettier && typeof prettier === "object") {
    return { width: prettier.printWidth ?? 80, indent: prettier.useTabs ? "\t" : " ".repeat(prettier.tabWidth ?? 2), formatter: "prettier" };
  }
  return { width: 80, indent: "  ", formatter: null };
}

/** Só a largura (compatibilidade). */
export const lineWidth = (root) => jsonStyle(root).width;

/**
 * `style`: número (largura, 2 espaços) ou o `jsonStyle` do projeto. Tab conta 2 colunas na largura.
 * Matriz (array de arrays/objetos com mais de um elemento cada) o Prettier quebra e o Biome não: segue o formatter.
 */
export function formatJson(value, style = 80) {
  const { width, indent: unit, formatter } = typeof style === "number" ? { width: style, indent: "  " } : style;
  const cols = (s) => s.replaceAll("\t", "  ").length;
  const fmt = (v, indent, column, trailing) => {
    if (Array.isArray(v)) {
      if (!v.length) return "[]";
      const inner = indent + unit;
      const items = v.map((x, i) => fmt(x, inner, cols(inner), i < v.length - 1));
      const matrix = formatter !== "biome" && v.length > 1 && v.every((x) => x && typeof x === "object" && Object.keys(x).length > 1);
      const flat = `[${items.join(", ")}]`;
      if (!matrix && !flat.includes("\n") && column + flat.length + (trailing ? 1 : 0) <= width) return flat;
      return `[\n${items.map((i) => inner + i).join(",\n")}\n${indent}]`;
    }
    if (v !== null && typeof v === "object") {
      const keys = Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== "function");
      if (!keys.length) return "{}";
      const inner = indent + unit;
      const lines = keys.map((k, i) => {
        const prefix = `${inner}${JSON.stringify(k)}: `;
        return prefix + fmt(v[k], inner, cols(prefix), i < keys.length - 1);
      });
      return `{\n${lines.join(",\n")}\n${indent}}`;
    }
    return JSON.stringify(v);
  };
  return `${fmt(value, "", 0, false)}\n`;
}

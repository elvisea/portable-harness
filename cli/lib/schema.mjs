// Validador mínimo de JSON Schema (sem dependências), suficiente para o templates/harness/config.schema.json:
// type (inclusive lista e "null"), enum, const, properties, required, additionalProperties (booleano ou
// schema), items, minItems, anyOf, minimum, minLength e pattern. Palavras-chave de documentação são
// ignoradas; qualquer outra lança erro, para o schema não usar algo que o validador não confere sem que
// ninguém perceba.

const DOC = new Set(["$schema", "$id", "title", "description", "default", "examples", "$comment", "markdownDescription"]);
const KNOWN = new Set(["type", "enum", "const", "properties", "required", "additionalProperties", "items", "minItems", "anyOf", "minimum", "minLength", "pattern"]);

function typeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (Number.isInteger(v)) return "integer";
  return typeof v;
}

const matchesType = (v, t) => (t === "number" ? ["number", "integer"].includes(typeOf(v)) : typeOf(v) === t);
const show = (v) => JSON.stringify(v);

/** Valida `value` contra `schema`. Devolve a lista de erros ({ path, message }); vazia = válido. */
export function validate(schema, value, path = "$") {
  for (const k of Object.keys(schema)) {
    if (!DOC.has(k) && !KNOWN.has(k)) throw new Error(`schema: palavra-chave não suportada pelo validador: ${k} (em ${path})`);
  }
  const errors = [];
  const err = (message, p = path) => errors.push({ path: p, message });

  if (schema.type !== undefined) {
    const types = [].concat(schema.type);
    if (!types.some((t) => matchesType(value, t))) {
      err(`esperado ${types.join(" | ")}, veio ${typeOf(value)}`);
      return errors;
    }
  }
  if (schema.enum && !schema.enum.includes(value)) err(`valor ${show(value)} fora de ${show(schema.enum)}`);
  if ("const" in schema && schema.const !== value) err(`esperado ${show(schema.const)}, veio ${show(value)}`);
  if (typeof value === "number" && schema.minimum !== undefined && value < schema.minimum) err(`mínimo ${schema.minimum}, veio ${value}`);
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) err(`tamanho mínimo ${schema.minLength}`);
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) err(`${show(value)} não casa com /${schema.pattern}/`);
  }
  if (schema.anyOf && !schema.anyOf.some((s) => validate(s, value, path).length === 0)) err(`nenhuma das alternativas (anyOf) aceita ${show(value)}`);
  if (typeOf(value) === "object") {
    const props = schema.properties ?? {};
    for (const r of schema.required ?? []) if (!(r in value)) err(`falta a chave obrigatória "${r}"`);
    for (const [k, v] of Object.entries(value)) {
      const p = `${path}.${k}`;
      if (props[k]) errors.push(...validate(props[k], v, p));
      else if (schema.additionalProperties === false) err(`chave não prevista no schema: "${k}"`, p);
      else if (typeof schema.additionalProperties === "object") errors.push(...validate(schema.additionalProperties, v, p));
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) err(`mínimo de ${schema.minItems} item(ns)`);
    if (schema.items) value.forEach((v, i) => errors.push(...validate(schema.items, v, `${path}[${i}]`)));
  }
  return errors;
}

/** Formata os erros em linhas legíveis. */
export const formatErrors = (errors) => errors.map((e) => `${e.path}: ${e.message}`);

/** Resultado de um check do doctor: [passou, detalhe com os erros]. */
export function configCheck(schema, config) {
  const errs = formatErrors(validate(schema, config));
  return [errs.length === 0, errs.length ? `${errs.join("; ")} (templates/harness/config.schema.json)` : ""];
}

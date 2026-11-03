// Rules do `.claude/rules/` copiadas dos modelos dos plugins (`plugins/<p>/templates/rules/`). Plugin não carrega
// rule, então o projeto copia; a cópia não é re-renderizada pelo `sync` e diverge do modelo sem aviso.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ls = (d, ext) => {
  try {
    return readdirSync(d).filter((f) => f.endsWith(ext));
  } catch {
    return [];
  }
};

/** Corpo da rule para comparar: sem o frontmatter (`paths:` é do projeto) e sem diferença de espaço no fim das linhas. */
export function ruleBody(text) {
  return String(text)
    .replace(/^﻿?---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();
}

/** Modelos de rule do harness: { "prisma.md": { plugin, path } }. Premissa: nome único entre plugins (com repetição, vale o primeiro). */
export function ruleTemplates(harnessRoot) {
  const out = {};
  for (const p of ls(join(harnessRoot, "plugins"), "")) {
    for (const f of ls(join(harnessRoot, "plugins", p, "templates/rules"), ".md")) out[f] ??= { plugin: p, path: `plugins/${p}/templates/rules/${f}` };
  }
  return out;
}

/** Rules do projeto com o mesmo nome de um modelo e corpo diferente do modelo atual. */
export function staleRules(root, harnessRoot) {
  const dir = join(root, ".claude/rules");
  if (!existsSync(dir)) return [];
  const templates = ruleTemplates(harnessRoot);
  return ls(dir, ".md")
    .filter((f) => templates[f])
    .filter((f) => ruleBody(readFileSync(join(dir, f), "utf8")) !== ruleBody(readFileSync(join(harnessRoot, templates[f].path), "utf8")))
    .map((f) => ({ rule: `.claude/rules/${f}`, template: templates[f].path, plugin: templates[f].plugin }));
}

/** Linhas do `harness doctor`. `conventions.ignore: ["rules-template"]` cala (rules adaptadas de propósito). */
export function rulesChecks(list, ignore = []) {
  if ([ignore].flat().includes("rules-template")) return [];
  return list.map((r) => ({
    name: `aviso: rule ${r.rule} difere do modelo`,
    pass: false,
    detail: `compare com ${r.template} (plugin ${r.plugin}) e traga o que mudou; adaptação do projeto: renomeie a rule ou use conventions.ignore ["rules-template"]`,
  }));
}

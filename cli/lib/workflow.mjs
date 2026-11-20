// Utilidades dos workflows gerados (`harness ci`, `harness release`, `harness agent`).
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { print } from "../../plugins/flow/scripts/lib/sh.mjs";
import { keepNewerPins } from "./actions.mjs";

/** `.bun-version` ao lado do package.json, se existir (senão o setup-bun lê o packageManager do package.json). */
export const bunVersionFile = (ctx) => (existsSync(join(ctx.pkgDir, ".bun-version")) ? relative(ctx.root, join(ctx.pkgDir, ".bun-version")) : null);

/** `.nvmrc` ao lado do package.json, se existir (senão os workflows usam Node 22). */
export const nodeVersionFile = (ctx) => (existsSync(join(ctx.pkgDir, ".nvmrc")) ? relative(ctx.root, join(ctx.pkgDir, ".nvmrc")) : null);

/**
 * Workflow gerado: mantém os pins mais novos do arquivo atual (Dependabot) e atualiza em cima do que o
 * harness gerou antes. Um workflow escrito à mão vai para <nome>.harness.yml para comparar (force sobrescreve).
 */
export function putWorkflow(plan, root, p, yml, force = false) {
  const abs = join(root, p);
  const existing = existsSync(abs) ? readFileSync(abs, "utf8") : null;
  const content = keepNewerPins(existing, yml);
  if (existing && !existing.includes("Gerado por `harness") && !force) {
    const alt = p.replace(/\.yml$/, ".harness.yml");
    print(`${p} já existe e não foi gerado pelo harness; o gerado vai para ${alt} para você comparar (--force sobrescreve)`);
    plan.put(alt, content);
  } else plan.put(p, content);
}

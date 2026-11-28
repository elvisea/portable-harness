// `harness install-bin`: symlinks dos CLIs do harness numa pasta do PATH, para terminal, Cursor e outros agentes.
import { existsSync, mkdirSync, symlinkSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { isSymlink } from "./agents-md.mjs";

/** Cria os links em `dir` (padrão ~/.local/bin). Arquivo que não é symlink fica e é relatado; link antigo é trocado. */
export function installBin(harnessRoot, dir, { out = (l) => process.stdout.write(`${l}\n`), err = (l) => process.stderr.write(`${l}\n`) } = {}) {
  const target = resolve(String(dir ?? join(homedir(), ".local/bin")).replace(/^~/, homedir()));
  mkdirSync(target, { recursive: true });
  const bins = Object.fromEntries(["forge", "pm", "gates", "wt", "theme-contrast"].map((b) => [b, join(harnessRoot, "plugins/flow/bin", b)]));
  Object.assign(bins, { "contract-check": join(harnessRoot, "plugins/sdd/bin/contract-check"), harness: join(harnessRoot, "bin/harness") });
  for (const [name, to] of Object.entries(bins)) {
    const link = join(target, name);
    if (existsSync(link) || isSymlink(link)) {
      if (!isSymlink(link)) {
        err(`pulado ${link}: já existe e não é symlink`);
        continue;
      }
      unlinkSync(link);
    }
    symlinkSync(to, link);
    out(`${link} → ${to}`);
  }
  if (!process.env.PATH.split(":").includes(target)) out(`\naviso: ${target} não está no PATH`);
}

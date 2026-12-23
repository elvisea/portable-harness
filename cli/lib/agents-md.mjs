// AGENTS.md e CLAUDE.md do projeto: o bloco gerenciado entre marcadores e o vínculo CLAUDE.md → AGENTS.md.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { INFRA_ORDER } from "../../plugins/flow/scripts/lib/infra-gates.mjs";

export const BEGIN = "<!-- BEGIN:agent-harness";
export const END = "<!-- END:agent-harness -->";

/** Substitui o bloco gerenciado no AGENTS.md existente, ou o acrescenta ao fim. */
export function agentsMd(existing, block) {
  if (!existing) return null;
  const i = existing.indexOf(BEGIN);
  const j = existing.indexOf(END);
  if (i >= 0 && j > i) return existing.slice(0, i) + block.trimEnd() + existing.slice(j + END.length);
  return existing.trimEnd() + "\n\n" + block;
}

/**
 * CLAUDE.md e AGENTS.md como o mesmo arquivo via symlink (em qualquer direção, mesmo com o alvo ainda
 * inexistente) equivalem ao @AGENTS.md; escrever no CLAUDE.md sobrescreveria o AGENTS.md.
 */
export function claudeIsAgents(root) {
  const claude = join(root, "CLAUDE.md");
  const agents = join(root, "AGENTS.md");
  return (isSymlink(claude) || isSymlink(agents)) && linkTarget(claude) === linkTarget(agents);
}

/** Destino de um nível do symlink, ou o próprio caminho. */
const linkTarget = (p) => (isSymlink(p) ? resolve(dirname(p), readlinkSync(p)) : p);

export function isSymlink(p) {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

/** Limite do AGENTS.md da raiz (entra inteiro em toda sessão); a doc do Claude Code pede menos de 200 linhas. */
export const ROOT_LIMIT = { lines: 200, bytes: 15 * 1024 };

/** Linhas e bytes do AGENTS.md da raiz e se passou do limite. */
export function rootSize(text) {
  const lines = text ? text.replace(/\n$/, "").split("\n").length : 0;
  const bytes = Buffer.byteLength(text ?? "");
  return { lines, bytes, over: lines > ROOT_LIMIT.lines || bytes > ROOT_LIMIT.bytes };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const importsAgents = (text) => /^@(\.\/)?AGENTS\.md\s*$/m.test(text);

/**
 * AGENTS.md fora da raiz (caminhos relativos, como o `git ls-files` devolve). O Claude Code só lê um deles pelo
 * `CLAUDE.md` irmão com `@AGENTS.md`; o Codex e o Cursor chegam a ele pela tabela "Instruções por pasta" da raiz.
 */
export function nestedAgents(root, files, rootAgents = "") {
  const rows = rootAgents.split("\n").filter((l) => l.startsWith("|"));
  return files
    .filter((f) => f.endsWith("/AGENTS.md"))
    .map((f) => {
      const dir = dirname(f);
      const claude = join(root, dir, "CLAUDE.md");
      const linked = claudeIsAgents(join(root, dir));
      const text = linked ? "" : readText(claude);
      return {
        dir,
        // Importar o AGENTS.md de outra pasta também conta: a pasta pode só apontar para as regras de outra.
        claude: linked || /^@(\S*\/)?AGENTS\.md\s*$/m.test(text ?? ""),
        claudeMissing: !linked && text === null,
        // `apps/api/`, `apps/api` ou um link [apps/api/AGENTS.md](…); `apps/api/src/x/` não indexa `apps/api/`.
        indexed: rows.some((l) => new RegExp(`(^|[\\s\`\\[(|])${escape(dir)}(/AGENTS\\.md|/?[\\s\`\\])|])`).test(l)),
      };
    });
}

function readText(p) {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return null;
  }
}

/** AGENTS.md do repo (versionados e novos, fora do .gitignore), com caminho relativo à raiz. */
export function agentsFiles(root) {
  // -z: sem ele o git põe entre aspas e escapa caminho com acento. Fora de um repo git, nenhum.
  try {
    const out = execFileSync("git", ["ls-files", "-z", "-co", "--exclude-standard", "--", "AGENTS.md", "*/AGENTS.md"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return [...new Set(out.split("\0").filter((f) => f && existsSync(join(root, f))))];
  } catch {
    return [];
  }
}

/** Checagens do `harness doctor` sobre o AGENTS.md da raiz, o CLAUDE.md e os AGENTS.md por pasta. */
export function agentsChecks(root) {
  const checks = [];
  const ok = (name, pass, detail = "") => checks.push({ name, pass, detail });
  const agents = readText(join(root, "AGENTS.md")) ?? "";
  ok("AGENTS.md com bloco do harness", agents.includes(BEGIN), agents ? "" : "AGENTS.md ausente");
  ok("CLAUDE.md importa @AGENTS.md", claudeIsAgents(root) || importsAgents(readText(join(root, "CLAUDE.md")) ?? ""));
  if (agents) {
    const size = rootSize(agents);
    const detail = `${size.lines} linhas, ${(size.bytes / 1024).toFixed(1)} KB (limite: até ~${ROOT_LIMIT.lines} linhas e ~${ROOT_LIMIT.bytes / 1024} KB)`;
    if (size.over) ok("aviso: AGENTS.md da raiz grande", false, `${detail}; ele entra inteiro em toda sessão. Mova o que é de uma pasta para o AGENTS.md dela (docs/adoption.md → AGENTS.md grande)`);
    else ok("AGENTS.md da raiz enxuto", true, detail);
  }
  const nested = nestedAgents(root, agentsFiles(root), agents);
  for (const n of nested.filter((x) => !x.claude)) {
    ok(`CLAUDE.md ao lado de ${n.dir}/AGENTS.md`, false, `${n.claudeMissing ? "ausente" : "não importa nenhum AGENTS.md"}: sem ele o Claude Code não lê o AGENTS.md da pasta. Crie ${n.dir}/CLAUDE.md com a linha @AGENTS.md`);
  }
  if (nested.length && nested.every((x) => x.claude)) ok("AGENTS.md por pasta com CLAUDE.md irmão", true, `${nested.length} pasta(s)`);
  const unindexed = nested.filter((x) => !x.indexed).map((x) => `${x.dir}/`);
  if (unindexed.length) ok('aviso: pastas fora de "Instruções por pasta" no AGENTS.md da raiz', false, unindexed.join(", "));
  return checks;
}

/**
 * Linhas do bloco que dependem do package.json (#264). Com gerenciador: o texto de sempre. Sem ele (repo de
 * infra ou de docs): sem `pm`, e os gates são os do gates.steps ou os de infra.
 */
export function pmVars(pm, steps) {
  if (pm.name) {
    return {
      pmRule: `**${pm.name}**${pm.version ? ` ${pm.version}` : ""} (detectado por ${pm.source}). Use \`pm install\`, \`pm run <script>\`, \`pm exec <bin>\`. Nunca gere lockfile de outro gerenciador.`,
      gatesList: "security, format, lint, typecheck, test, build — os que o projeto tiver",
    };
  }
  const names = Array.isArray(steps) && steps.length ? steps.map((s) => (typeof s === "string" ? s.replace(/^script:/, "") : s?.name)).filter(Boolean) : INFRA_ORDER;
  return { pmRule: "sem `package.json`: não há `pm` nem dependências de Node para instalar aqui.", gatesList: `${names.join(", ")} — os que o repo tiver` };
}

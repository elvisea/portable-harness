// Adapter do Claude Code. Contrato em ./index.mjs.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { VENDOR } from "./shared.mjs";

/** Hooks do Claude Code apontando para os scripts vendorizados (chave `hooks` do .claude/settings.json). */
export function claudeHooks(harness, plugins = ["flow"]) {
  const out = {};
  for (const p of plugins) {
    const file = join(harness, "plugins", p, "hooks", "hooks.json");
    if (!existsSync(file)) continue;
    const { hooks } = JSON.parse(readFileSync(file, "utf8").replaceAll("${CLAUDE_PLUGIN_ROOT}", `$CLAUDE_PROJECT_DIR/${VENDOR}/${p}`));
    for (const [event, entries] of Object.entries(hooks)) out[event] = [...(out[event] ?? []), ...entries];
  }
  return out;
}

const HOOK_MARK = new RegExp(`${VENDOR.replaceAll(".", "\\.")}/[\\w-]+/scripts/hooks\\.mjs`);

/** .claude/settings.json: hooks do repo, sem marketplace nem plugins do harness. O resto é do projeto. */
export function claudeSettingsForSync(cur, hooks, marketplace = "agent-harness") {
  // Hooks do projeto no mesmo evento ficam; os do harness (pelo caminho do hooks.mjs) são trocados.
  // A limpeza passa por todos os eventos: plugin que saiu do perfil não deixa hook apontando para script apagado.
  const merged = {};
  for (const [event, entries] of Object.entries(cur.hooks ?? {})) {
    // Hook a hook: o do projeto pode dividir a mesma entrada (matcher) com o do harness.
    const own = entries.flatMap((e) => {
      const hooks = (e.hooks ?? []).filter((h) => !HOOK_MARK.test(h.command ?? ""));
      return hooks.length === (e.hooks ?? []).length ? [e] : hooks.length ? [{ ...e, hooks }] : [];
    });
    if (own.length || !entries.length) merged[event] = own;
  }
  for (const [event, entries] of Object.entries(hooks)) merged[event] = [...(merged[event] ?? []), ...entries];
  const out = { ...cur, hooks: merged };
  if (out.extraKnownMarketplaces) {
    const { [marketplace]: _drop, ...rest } = out.extraKnownMarketplaces;
    if (Object.keys(rest).length) out.extraKnownMarketplaces = rest;
    else delete out.extraKnownMarketplaces;
  }
  if (out.enabledPlugins) {
    const rest = Object.fromEntries(Object.entries(out.enabledPlugins).filter(([k]) => !k.endsWith(`@${marketplace}`)));
    if (Object.keys(rest).length) out.enabledPlugins = rest;
    else delete out.enabledPlugins;
  }
  return out;
}

/** @type {import("./index.mjs").Adapter} */
export const claude = {
  id: "claude",
  name: "Claude Code",
  byDefault: true,
  testedWith: null, // o piloto não registrou a versão
  where: "`.claude/`",
  ownsSkills: true,
  pathVia: "o hook de sessão do Claude Code",
  generated: [".claude/agents"],
  protectedPaths: [".claude/settings.json"],
  reserved: [
    "review", "security-review", "init", "help", "clear", "compact", "config", "cost", "doctor", "login", "logout", "memory", "model",
    "permissions", "pr-comments", "status", "agents", "hooks", "mcp", "resume", "export", "context", "plugin", "ide", "upgrade", "bug",
    "vim", "add-dir", "release-notes", "terminal-setup", "security", "loop", "debug",
  ],
  capabilities: {
    skills: { status: "unassessed", note: "o piloto usou só commands (`/start`, commit e gates); falta registrar o modelo carregando uma skill da cópia" },
    commands: { status: "supported", evidence: "piloto (#6): `/start` pela skill gerada", note: "Viram skills que só o usuário dispara" },
    agents: { status: "unassessed", note: "o arquivo é o do plugin, sem mudança de formato; falta uma sessão registrada em modo sync" },
    guard: { status: "supported", evidence: "testes que rodam os comandos gravados no `.claude/settings.json` (`flow` e `infra`)" },
    confirm: { status: "unassessed", note: "o hook responde `ask` (teste); falta registrar a confirmação abrindo numa sessão em modo sync" },
    session: { status: "supported", evidence: "teste que roda o hook de sessão gravado no `.claude/settings.json`" },
    stopGates: { status: "unassessed", note: "o hook é gravado; falta uma sessão registrada em modo sync" },
    cliPath: { status: "supported", evidence: "teste do hook de sessão, que grava o PATH no `CLAUDE_ENV_FILE`" },
    nativeDeny: { status: "unassessed", note: "as regras de `permissions.deny` são gravadas; falta provar que barram sem o guard" },
  },
  agent: ({ name, text }) => [`.claude/agents/${name}.md`, text],
  config: { path: ".claude/settings.json", bothModes: true, merge: (cur, { harness, plugins }) => claudeSettingsForSync(cur, claudeHooks(harness, plugins)) },
};

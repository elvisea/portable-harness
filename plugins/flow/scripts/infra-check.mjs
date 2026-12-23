#!/usr/bin/env node
// infra-check <gate> — roda um gate de infraestrutura nos arquivos versionados do repo (pasta atual).
// Gates: secrets (gitleaks), shell (shellcheck), compose (docker compose config --quiet), ansible (ansible-lint,
// --syntax-check, ansible-inventory), actions (actionlint). Exit: 0 ok, 1 achados, 2 uso, 127 ferramenta ausente.
// Nunca imprime segredo: gitleaks com --redact, compose com --quiet, inventário sem a saída.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { composeFiles, hasBin, inventories, playbooks, shellFiles, trackedFiles, workflows } from "./lib/infra-gates.mjs";

const name = process.argv[2];
const dir = process.cwd();
const files = trackedFiles(dir);
let failed = false;

function run(cmd, args, opts = {}) {
  process.stderr.write(`$ ${[cmd, ...args].join(" ")}\n`);
  const r = spawnSync(cmd, args, { cwd: opts.cwd ?? dir, env: { ...process.env, ...opts.env }, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error?.code === "ENOENT") {
    process.stderr.write(`${cmd}: comando não encontrado\n`);
    process.exit(127);
  }
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (!opts.silent || r.status !== 0) process.stderr.write(opts.silent ? out.split("\n").slice(-20).join("\n") : out);
  if (r.status !== 0) failed = true;
  return r.status;
}

/** ansible.cfg aponta um vault_password_file que não existe (CI, máquina nova): usa um stub para a sintaxe. */
function vaultEnv() {
  if (process.env.ANSIBLE_VAULT_PASSWORD_FILE) return {};
  let cfg = "";
  try {
    cfg = readFileSync(join(dir, "ansible.cfg"), "utf8");
  } catch {
    return {};
  }
  const m = cfg.match(/^\s*vault_password_file\s*=\s*(.+?)\s*$/m);
  if (!m) return {};
  const p = m[1].replace(/^~(?=\/)/, process.env.HOME ?? "~");
  if (existsSync(p.startsWith("/") ? p : join(dir, p))) return {};
  const stubDir = mkdtempSync(join(tmpdir(), "infra-check-"));
  writeFileSync(join(stubDir, "vault-pass"), "stub-sem-segredo\n", { mode: 0o600 });
  process.on("exit", () => rmSync(stubDir, { recursive: true, force: true }));
  process.stderr.write(`aviso: ${m[1]} não existe aqui; a checagem usa uma senha de vault fictícia (valores do vault não são lidos)\n`);
  return { ANSIBLE_VAULT_PASSWORD_FILE: join(stubDir, "vault-pass") };
}

switch (name) {
  case "secrets":
    // Árvore de trabalho, não o histórico (funciona em worktree; o histórico é do qa:release-check).
    run("gitleaks", ["detect", "--no-git", "--source", ".", "--redact", "--no-banner", "--exit-code", "1"]);
    break;
  case "shell": {
    const f = shellFiles(dir, files);
    if (f.length) run("shellcheck", ["-x", "--source-path=SCRIPTDIR", "--severity=warning", ...f]);
    break;
  }
  case "compose":
    for (const f of composeFiles(files)) {
      const d = dirname(f);
      const args = ["compose", "-f", f.split("/").pop()];
      // Sem .env (que nunca vai para o repo), valida com o .env.example ao lado; sem ele, com o da raiz (#264).
      const example = [join(dir, d, ".env.example"), join(dir, ".env.example")].find(existsSync);
      if (!existsSync(join(dir, d, ".env")) && example) args.push("--env-file", relative(join(dir, d), example));
      run("docker", [...args, "config", "--quiet"], { cwd: join(dir, d) });
    }
    break;
  case "ansible": {
    const env = vaultEnv();
    if (hasBin("ansible-lint")) run("ansible-lint", ["--nocolor"], { env });
    else process.stderr.write("aviso: ansible-lint não instalado; rodando só --syntax-check e o inventário\n");
    let syntaxFailed = false;
    for (const p of playbooks(files)) if (run("ansible-playbook", [p, "--syntax-check"], { env, silent: true }) !== 0) syntaxFailed = true;
    if (syntaxFailed && existsSync(join(dir, "requirements.yml"))) {
      process.stderr.write("dica: módulo não resolvido costuma ser coleção ausente: ansible-galaxy collection install -r requirements.yml\n");
    }
    for (const inv of inventories(files)) run("ansible-inventory", ["-i", inv, "--list"], { env, silent: true });
    break;
  }
  case "actions": {
    const f = workflows(files);
    if (f.length) run("actionlint", f);
    break;
  }
  default:
    process.stderr.write("uso: infra-check <secrets|shell|compose|ansible|actions>\n");
    process.exit(2);
}
process.exit(failed ? 1 : 0);

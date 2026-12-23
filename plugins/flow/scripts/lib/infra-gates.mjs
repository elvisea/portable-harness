// Gates de repositório de infraestrutura (Ansible, shell, Compose, GitHub Actions, segredos), para repos sem
// package.json ou que os peçam em gates.steps. Cada gate roda pelo infra-check.mjs do próprio harness, que lista
// os arquivos versionados e chama a ferramenta; ferramenta ausente vira gate pulado (aviso), não falha.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const INFRA_CHECK = join(dirname(fileURLToPath(import.meta.url)), "..", "infra-check.mjs");

/** Ordem padrão num repo de infra sem package.json e sem gates.steps. */
export const INFRA_ORDER = ["secrets", "shell", "compose", "ansible", "actions"];
/** Gates rápidos de infra (Stop hook e gates --fast): o gitleaks e o actionlint ficam de fora. */
export const INFRA_FAST = ["shell", "compose", "ansible"];

const COMPOSE_FILE = /(^|\/)(docker-)?compose(\.[\w-]+)?\.ya?ml$/;
const SHELL_SHEBANG = /^#!.*\b(ba|da|k|z)?sh\b/;

/** Arquivos versionados (inclui os adicionados ao índice). Fora de repo git: lista vazia. */
export function trackedFiles(dir) {
  const r = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: dir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.split("\0").filter(Boolean) : [];
}

const firstLine = (dir, f) => {
  try {
    return readFileSync(join(dir, f), "utf8").slice(0, 200).split("\n")[0];
  } catch {
    return "";
  }
};

/** Scripts de shell: *.sh e arquivos sem extensão com shebang de sh/bash. */
export const shellFiles = (dir, files) => files.filter((f) => /\.(ba)?sh$/.test(f) || (!/\.[\w]+$/.test(f.split("/").pop()) && SHELL_SHEBANG.test(firstLine(dir, f))));
export const composeFiles = (files) => files.filter((f) => COMPOSE_FILE.test(f) && !/(^|\/)(node_modules|vendor)\//.test(f));
export const playbooks = (files) => files.filter((f) => /^playbooks\/[^/]+\.ya?ml$/.test(f) || /^(site|main|playbook)\.ya?ml$/.test(f));
export const inventories = (files) => [...new Set(files.filter((f) => /^inventory\/[^/]+\/hosts\.(ya?ml|ini)$|^inventory\/hosts(\.ya?ml|\.ini)?$/.test(f)).map((f) => dirname(f)))];
export const workflows = (files) => files.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f));

export const isInfraRepo = (dir, files = trackedFiles(dir)) =>
  existsSync(join(dir, "ansible.cfg")) || playbooks(files).length > 0 || composeFiles(files).length > 0 || shellFiles(dir, files).length > 0;

/** Ferramenta no PATH? */
export const hasBin = (bin) => spawnSync("sh", ["-c", `command -v ${bin}`], { encoding: "utf8" }).status === 0;

/**
 * Detecta um gate de infra: { gate } quando há o que checar e a ferramenta existe, { skip: motivo } quando há o
 * que checar mas falta a ferramenta, ou null quando não se aplica (sem aviso).
 */
export function detectInfraGate(name, dir, { files = trackedFiles(dir), bin = hasBin } = {}) {
  const gate = (tool, source) => ({ gate: { name, cmd: [process.execPath, INFRA_CHECK, name], display: `infra-check ${name} (${tool})`, source } });
  const missing = (tool) => ({ skip: `${tool} não instalado: instale para medir este gate` });
  switch (name) {
    case "secrets":
      return bin("gitleaks") ? gate("gitleaks", "arquivos do repo") : missing("gitleaks");
    case "shell": {
      const n = shellFiles(dir, files).length;
      if (!n) return null;
      return bin("shellcheck") ? gate("shellcheck", `${n} script(s) de shell`) : missing("shellcheck");
    }
    case "compose": {
      const n = composeFiles(files).length;
      if (!n) return null;
      return bin("docker") ? gate("docker compose config --quiet", `${n} arquivo(s) Compose`) : missing("docker");
    }
    case "ansible": {
      if (!existsSync(join(dir, "ansible.cfg")) && !playbooks(files).length) return null;
      return bin("ansible-playbook") ? gate("ansible-lint + --syntax-check + inventory", `${playbooks(files).length} playbook(s)`) : missing("ansible-playbook");
    }
    case "actions": {
      const n = workflows(files).length;
      if (!n) return null;
      return bin("actionlint") ? gate("actionlint", `${n} workflow(s)`) : missing("actionlint");
    }
    default:
      return null;
  }
}

export const INFRA_GATES = new Set(INFRA_ORDER);

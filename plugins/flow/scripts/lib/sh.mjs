// Execução de processos e utilidades de saída compartilhadas pelos scripts do harness.
import { spawnSync } from "node:child_process";

// `forge issue create … | head -1`: o leitor fecha o pipe antes da hora. Em vez do stack trace do Node,
// a saída é descartada e o comando termina o que estava fazendo, com o código de saída dele.
for (const stream of [process.stdout, process.stderr]) {
  stream.on("error", (e) => {
    if (e.code === "EPIPE" || e.code === "ERR_STREAM_DESTROYED") return stream.destroy();
    throw e;
  });
}

/** Roda um comando sem shell e devolve { code, stdout, stderr }. Nunca lança por exit code. */
export function run(cmd, args = [], opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    input: opts.input,
    env: opts.env ?? process.env,
    encoding: "utf8",
    stdio: opts.inherit ? ["inherit", "inherit", "inherit"] : ["pipe", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    timeout: opts.timeout,
  });
  if (r.error && r.error.code === "ENOENT") {
    return { code: 127, stdout: "", stderr: `${cmd}: comando não encontrado` };
  }
  return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** Como run(), mas lança com a saída de erro quando o exit code não é 0. */
export function must(cmd, args = [], opts = {}) {
  const r = run(cmd, args, opts);
  if (r.code !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} falhou (exit ${r.code}): ${r.stderr.trim() || r.stdout.trim()}`);
  }
  return r.stdout.trim();
}

export function has(cmd) {
  return run("sh", ["-c", `command -v ${cmd}`]).code === 0;
}

/** Faz parse de argv no formato --chave valor | --flag | posicionais. */
export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith("--")) {
      const [k, inline] = a.slice(2).split(/=(.*)/s, 2);
      const next = argv[i + 1];
      if (inline !== undefined) out[k] = inline;
      else if (next !== undefined && !next.startsWith("--")) {
        out[k] = next;
        i++;
      } else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

export function print(data, asJson) {
  if (asJson) process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  else if (typeof data === "string") process.stdout.write(data + (data.endsWith("\n") ? "" : "\n"));
  else process.stdout.write(JSON.stringify(data, null, 2) + "\n");
}

export function fail(msg, code = 1) {
  process.stderr.write(`erro: ${msg}\n`);
  process.exit(code);
}

export async function readStdin() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks).toString("utf8");
}

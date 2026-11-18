// Regras do guard de infra (hook PreToolUse do plugin infra): devolve ask/deny no que é destrutivo, tranca a
// máquina ou expõe segredo em repos de infraestrutura (Docker, Compose, Ansible, host Linux, ssh).
// Nunca devolve allow: as aprovações e as regras de fluxo (git, merge, rm na raiz do workspace) são do guard
// do plugin flow. Os dois hooks rodam juntos e vale o veredito mais restritivo.
//
// É uma lombada, não uma fronteira de confiança: código dentro de interpretador (python3 -c, node -e, script
// novo) passa. Sem dependências: roda em qualquer projeto.
import { homedir, tmpdir } from "node:os";
import { isAbsolute, normalize, resolve } from "node:path";

const HOME = homedir();
const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);
const INTERPRETERS = new Set(["python", "python3", "node", "perl", "ruby", "php"]);
const READERS = new Set(["cat", "less", "more", "head", "tail", "bat", "batcat", "nl", "strings", "xxd", "od", "base64", "tac", "view", "vim", "vi", "nano", "hexdump"]);
const SEARCHERS = new Set(["grep", "egrep", "rg", "awk", "sed", "cut", "sort", "diff", "jq", "source", ".", "cmp"]);
const SSH_OPTS_WITH_ARG = new Set(["-o", "-p", "-i", "-L", "-R", "-D", "-J", "-F", "-l", "-b", "-c", "-E", "-e", "-m", "-O", "-Q", "-S", "-W", "-w", "-B", "-I"]);
const XARGS_OPTS_WITH_ARG = new Set(["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a", "--max-args", "--max-procs", "--delimiter"]);
const CRIT_UNITS = /\b(ssh|sshd|docker|containerd|ufw|fail2ban|cloudflared|tailscaled|systemd-networkd|networking|systemd-cryptsetup\S*)\b/;

const ENV_FILE = /(^|\/)\.env(\.[\w.-]+)?$/;
const ENV_SAFE = /\.(example|sample|template|dist|defaults)$/;
const SECRET_FILE =
  /(^|\/)(\.secrets|[\w.-]*\.secret|[\w.-]*-credentials\.json|\.credentials\.json|id_(rsa|ed25519|ecdsa|dsa)|[\w.-]*\.pem|[\w.-]*\.key|\.netrc|\.pgpass|\.git-credentials|shadow|gshadow|\.vault[_-]?pass(word)?[\w.-]*)$|\/\.config\/gh\/hosts\.ya?ml$|\/\.docker\/config\.json$|\/\.ansible-vault\//;
// Config do host que, errada, tranca a máquina (boot, LUKS, SSH, sudo, firewall, rede).
const CRITICAL_ETC = /^\/etc\/(fstab|crypttab|ssh\/sshd_config(\.d\/.*)?|sudoers(\.d\/.*)?|ufw\/.*|fail2ban\/.*|netplan\/.*|iptables\/.*|nftables\.conf|default\/grub|initramfs-tools\/.*)$/;
const SYSTEM_DIRS = ["/", "/etc", "/root", "/home", "/opt", "/srv", "/var", "/usr", "/boot"];

export const DEFAULTS = Object.freeze({ dataPaths: [], irreplaceable: [], criticalEtc: [], confirmScripts: [], host: false });

const deny = (reason) => ({ decision: "deny", reason });
const ask = (reason) => ({ decision: "ask", reason });

const expandHome = (p) => String(p).replace(/^~(?=\/|$)/, HOME).replace(/^\$HOME(?=\/|$)/, HOME).replace(/^\$\{HOME\}(?=\/|$)/, HOME);
const inside = (base, p) => Boolean(base && p) && (normalize(p) === normalize(base) || normalize(p).startsWith(normalize(base).replace(/\/$/, "") + "/"));
const absPath = (p, d) => (isAbsolute(p) ? normalize(p) : d ? resolve(d, p) : null);
const isTmp = (p) => /\$\(mktemp\b|`mktemp\b/.test(p) || [tmpdir(), "/tmp", "/var/tmp"].some((t) => inside(t, p));

/** Converte um glob simples (`*`, `**`, `?`) numa RegExp ancorada. */
export function globRe(g) {
  const src = String(g).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\0").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\0/g, ".*");
  return new RegExp(`^${src}$`);
}

/** Normaliza a config `infra.guard` do .harness/config.json. Caminhos relativos e `~` resolvidos. */
export function normalizeConfig(raw = {}, root = process.cwd()) {
  const list = (v) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  const path = (p) => {
    const e = expandHome(p);
    return isAbsolute(e) ? normalize(e) : resolve(root, e);
  };
  return {
    dataPaths: list(raw.dataPaths).map(path),
    // Nome de arquivo (glob sem barra) casa em qualquer pasta; com barra, o caminho absoluto.
    irreplaceable: list(raw.irreplaceable).map((g) => (g.includes("/") ? { re: globRe(path(g)), path: true } : { re: globRe(g), path: false })),
    criticalEtc: list(raw.criticalEtc).map((g) => globRe(path(g))),
    confirmScripts: list(raw.confirmScripts).map((s) => s.split(/\s+/).filter(Boolean)),
    host: raw.host === true,
  };
}

export function isSecretPath(p) {
  // "@arquivo" (curl -d @.env), "host:/caminho" (scp/rsync) e "--opt=arquivo".
  let x = String(p).replace(/^--?[\w-]+=/, "").replace(/^@/, "").replace(/^[\w.@-]+:(?=[/~.])/, "");
  x = expandHome(x).replace(/\/+$/, "");
  return (ENV_FILE.test(x) && !ENV_SAFE.test(x)) || SECRET_FILE.test(x);
}

function classify(cfg) {
  const isData = (ap) => Boolean(ap) && cfg.dataPaths.some((d) => inside(d, ap));
  const isIrreplaceable = (p, ap) => cfg.irreplaceable.some((g) => (g.path ? Boolean(ap) && g.re.test(ap) : g.re.test(String(p).split("/").pop())));
  const isCriticalEtc = (ap) => Boolean(ap) && (CRITICAL_ETC.test(ap) || cfg.criticalEtc.some((re) => re.test(ap)));
  return { isData, isIrreplaceable, isCriticalEtc };
}

// ------------------------------------------------------------------ parsing de shell

/** Divide uma linha em comandos (&&, ||, ;, |, quebras) e cada um em tokens, respeitando aspas. Tira sudo/env. */
export function splitCommands(line) {
  const cmds = [];
  let tokens = [];
  let cur = "";
  let quote = null;
  let started = false;
  const push = () => {
    if (started) tokens.push(cur);
    cur = "";
    started = false;
  };
  const end = () => {
    push();
    if (tokens.length) cmds.push(tokens);
    tokens = [];
  };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"' && i + 1 < line.length) cur += line[++i];
      else cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      started = true;
    } else if (ch === "\\" && i + 1 < line.length) {
      cur += line[++i];
      started = true;
    } else if (/\s/.test(ch)) {
      if (ch === "\n") end();
      else push();
    } else if (ch === ">" ) {
      // Redirecionamento vira token próprio (> e >>), para achar o destino.
      if (/^\d$/.test(cur) || cur === "&") {
        cur = "";
        started = false;
      }
      push();
      const op = line[i + 1] === ">" ? ">>" : ">";
      if (op === ">>") i++;
      if (line[i + 1] === "&") {
        i++;
        while (i + 1 < line.length && /\d/.test(line[i + 1])) i++;
        continue; // 2>&1: duplica descritor, sem arquivo
      }
      tokens.push(op);
    } else if (ch === "&" && line[i - 1] === "<") {
      cur += ch;
      started = true;
    } else if (ch === ";" || ch === "|" || ch === "&") {
      end();
      if ((ch === "&" || ch === "|") && line[i + 1] === ch) i++;
    } else if (ch === "(" || ch === ")") {
      if (ch === "(" && cur === "$") cur = "";
      end();
    } else {
      cur += ch;
      started = true;
    }
  }
  end();
  return cmds
    .map((t) => {
      let i = 0;
      while (i < t.length) {
        if (t[i] === "env" && i === t.length - 1) break; // `env` sozinho lista o ambiente
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t[i]) || ["do", "then", "else", "elif", "if", "while", "until", "!", "{", "command", "exec", "time", "nohup", "nice", "ionice", "stdbuf"].includes(t[i])) i++;
        else if (["sudo", "doas", "env"].includes(t[i])) {
          i++;
          while (i < t.length && t[i].startsWith("-")) i += ["-u", "-g", "-C", "-D", "-h", "-p", "-U"].includes(t[i]) ? 2 : 1;
        } else break;
      }
      return t.slice(i);
    })
    .filter((t) => t.length);
}

const HEREDOC = /<<(-?)\s*(['"]?)([A-Za-z_][\w-]*)\2/g;

/** Remove o corpo dos heredocs: é texto passado ao comando, não comandos. */
export function stripHeredocs(line) {
  return heredocParts(line).text;
}

/** { text: linha sem os corpos, bodies: [{ header, body }] }. */
export function heredocParts(line) {
  const lines = String(line).split("\n");
  const out = [];
  const bodies = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const delims = [...lines[i].matchAll(HEREDOC)].map((m) => ({ tab: m[1] === "-", d: m[3] }));
    for (const { tab, d } of delims) {
      const body = [];
      while (i + 1 < lines.length && (tab ? lines[i + 1].replace(/^\t+/, "") : lines[i + 1]) !== d) body.push(lines[++i]);
      if (i + 1 < lines.length) i++;
      bodies.push({ header: out[out.length - 1], body: body.join("\n") });
    }
  }
  return { text: out.join("\n"), bodies };
}

function lineVars(line) {
  const vars = {};
  for (const m of line.matchAll(/(?:^|[;&|\s(])([A-Za-z_][A-Za-z0-9_]*)=("[^"]*"|'[^']*'|[^\s;&|)]+)/g)) vars[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  return vars;
}
const expandVars = (raw, vars) => String(raw).replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (all, k) => (k in vars ? vars[k] : all));
const shJoin = (t) => t.map((x) => (/^[\w./:=@%+,-]+$/.test(x) ? x : `'${x.replace(/'/g, `'\\''`)}'`)).join(" ");

/** Comando remoto de `ssh [opções] host [--] cmd…` (null se for sessão interativa). */
export function sshRemote(t) {
  let i = 1;
  while (i < t.length && t[i].startsWith("-")) i += SSH_OPTS_WITH_ARG.has(t[i]) ? 2 : 1;
  let rest = t.slice(i + 1);
  if (rest[0] === "--") rest = rest.slice(1);
  return rest.length ? rest.join(" ") : null;
}

/** Comando embutido: bash -lc '…', su -c '…', eval …, xargs cmd, find -exec cmd \;. */
function nested(t) {
  const b = t[0].split("/").pop();
  if (SHELLS.has(b) || b === "su") {
    const k = t.findIndex((x, i) => i > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(x));
    return k > 0 && k + 1 < t.length ? t[k + 1] : null;
  }
  if (b === "eval") return t.slice(1).join(" ");
  if (b === "xargs") {
    let i = 1;
    while (i < t.length && t[i].startsWith("-")) i += XARGS_OPTS_WITH_ARG.has(t[i]) ? 2 : 1;
    return t.length > i ? shJoin(t.slice(i)) : null;
  }
  if (b === "find") {
    const cmds = [];
    t.forEach((x, k) => {
      if (["-exec", "-execdir", "-ok", "-okdir"].includes(x)) {
        let e = t.findIndex((y, j) => j > k && [";", "\\;", "+"].includes(y));
        if (e < 0) e = t.length;
        cmds.push(shJoin(t.slice(k + 1, e).filter((a) => a !== "{}")) + " {}");
      }
    });
    return cmds.join(" ; ") || null;
  }
  return null;
}

// ------------------------------------------------------------------ regras

/**
 * Avalia uma chamada de ferramenta. ctx: { root, cwd, config (normalizeConfig) }.
 * Devolve null (segue o fluxo normal) ou { decision: "deny" | "ask", reason }.
 */
export function evaluate(toolName, input, ctx = {}) {
  const cfg = ctx.config ?? normalizeConfig({}, ctx.root);
  const cls = classify(cfg);
  if (["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"].includes(toolName)) {
    const p = String(input.file_path ?? input.notebook_path ?? "");
    if (!p) return null;
    const ap = absPath(expandHome(p), ctx.cwd ?? ctx.root);
    // .env fica com o guard do flow (que respeita hooks.allowEnvRead); aqui, os outros arquivos de segredo.
    if (isSecretPath(p) && !(ENV_FILE.test(p) && !SECRET_FILE.test(p))) {
      if (toolName === "Read") return deny(`ler ${p} traria segredos (chave, credencial, senha do vault) para o contexto`);
      return ask(`alterar ${p} (arquivo de segredo)`);
    }
    if (toolName === "Read" && /key|secret|pass/i.test(p.split("/").pop()) && cls.isIrreplaceable(p, ap)) return deny(`ler ${p} traria uma chave para o contexto`);
    if (toolName !== "Read" && cls.isCriticalEtc(ap)) return ask(`alterar ${ap}: config de boot, LUKS, SSH, sudo ou firewall pode trancar a máquina`);
    if (toolName !== "Read" && cls.isIrreplaceable(p, ap)) return ask(`alterar ${p}: arquivo que não se recupera`);
    return null;
  }
  if (toolName !== "Bash") return null;
  return evaluateLine(String(input.command ?? ""), { root: ctx.root, cwd: ctx.cwd ?? ctx.root, depth: 0, remote: cfg.host, cfg, cls });
}

/** Segredo além do .env: o .env local (dev) é do guard do flow; no host, o .env também conta. */
const secretHere = (p, remote) => isSecretPath(p) && (remote || !(ENV_FILE.test(expandHome(p)) && !SECRET_FILE.test(expandHome(p))));

function writeRisk(dest, d, { cls, remote }) {
  if (!dest) return null;
  if (secretHere(dest, remote)) return ask(`gravar em ${dest} sobrescreve segredos`);
  const ap = absPath(expandHome(dest), d);
  if (cls.isCriticalEtc(ap)) return ask(`alterar ${ap}: config de boot, LUKS, SSH, sudo ou firewall pode trancar a máquina`);
  if (cls.isIrreplaceable(dest, ap)) return ask(`gravar em ${dest}: arquivo que não se recupera`);
  if (cls.isData(ap)) return ask(`gravar em ${ap}: dados de verdade (infra.guard.dataPaths) mudam pelo repo e pelo deploy`);
  return null;
}

function evaluateLine(rawLine, o) {
  const { root, depth, remote, cfg, cls } = o;
  if (depth > 4) return ask("comando aninhado demais para o guard de infra analisar: confira");

  // Corpo de heredoc mandado para um shell ou para o ssh É comando (ssh h bash <<'EOF' … EOF).
  const { text: line, bodies } = heredocParts(rawLine);
  for (const { header, body } of bodies) {
    const bins = new Set(splitCommands(stripHeredocs(header)).map((c) => c[0].split("/").pop()));
    if ([...bins].some((b) => SHELLS.has(b) || b === "ssh")) {
      const v = evaluateLine(body, { ...o, depth: depth + 1, remote: remote || bins.has("ssh"), cwd: bins.has("ssh") ? null : o.cwd });
      if (v) return v;
    }
  }
  for (const m of line.matchAll(/`([^`]+)`/g)) {
    const v = evaluateLine(m[1], { ...o, depth: depth + 1 });
    if (v) return v;
  }

  const vars = lineVars(line);
  let d = o.cwd;
  for (let t of splitCommands(line)) {
    let b = t[0].split("/").pop();

    if (b === "cd" || b === "pushd") {
      const target = t[1] ? expandHome(expandVars(t[1], vars)) : HOME;
      d = /[$`]/.test(target) || target === "-" ? null : absPath(target, d);
      continue;
    }
    if (b === "ssh") {
      if (t.includes("-R")) return ask("ssh -R abre um túnel reverso para dentro da máquina");
      const rc = sshRemote(t);
      if (rc) {
        const v = evaluateLine(rc, { ...o, root: null, cwd: null, depth: depth + 1, remote: true });
        if (v) return { ...v, reason: `[no host] ${v.reason}` };
      }
      continue;
    }
    const inner = nested(t);
    if (inner) {
      const v = evaluateLine(inner, { ...o, cwd: d, depth: depth + 1 });
      if (v) return v;
      if (SHELLS.has(b) || ["su", "eval", "xargs"].includes(b)) continue;
    }
    // bash scripts/deploy.sh all → avaliado como o script.
    if (SHELLS.has(b)) {
      let i = 1;
      while (i < t.length && t[i].startsWith("-")) i += ["-o", "+o"].includes(t[i]) ? 2 : 1;
      if (i < t.length) {
        t = t.slice(i);
        b = t[0].split("/").pop();
      }
    }
    const joined = t.join(" ");

    for (let k = 0; k < t.length - 1; k++) {
      if (t[k] === ">" || t[k] === ">>") {
        const v = writeRisk(expandVars(t[k + 1], vars), d, o);
        if (v) return v;
      }
    }

    if (INTERPRETERS.has(b) && /\.env\b(?!\.example)|\.secrets\b|\/etc\/shadow|\.vault[_-]?pass/.test(joined)) return ask(`${b} mexendo em arquivo de segredo`);

    // ---------------------------------------------- apagar
    if (["rm", "shred", "unlink", "rmdir"].includes(b)) {
      const recursive = t.slice(1).some((x) => /^-[a-zA-Z]*[rR][a-zA-Z]*$/.test(x) || x === "--recursive");
      for (const original of t.slice(1).filter((x) => !x.startsWith("-"))) {
        const raw = expandVars(original, vars);
        const p = expandHome(raw);
        const ap = absPath(p, d);
        if (recursive && (/^([/~]|\$HOME|\*|\/\*)$/.test(raw) || p.replace(/\/$/, "") === HOME)) return deny(`rm -r em alvo amplo demais: ${raw}`);
        if (/[$`*]/.test(raw) && remote) return ask(`rm com alvo dinâmico no host (${raw}): confira a expansão`);
        if (cls.isIrreplaceable(p, ap)) return ask(`apagar ${raw}: arquivo que não se recupera`);
        if (secretHere(p, remote)) return ask(`apagar ${raw}: arquivo de segredo`);
        if (cls.isData(ap)) return ask(`apagar ${ap}: dados de verdade (infra.guard.dataPaths)`);
        if (ap && /^\/(etc|boot|dev)(\/|$)/.test(ap)) return ask(`apagar ${ap}: arquivo do sistema`);
        if (remote && !(ap && (isTmp(ap) || (root && inside(root, ap))))) return ask(`apagar no host fora de /tmp e do repo: ${raw}`);
      }
      continue;
    }
    if (b === "find") {
      const paths = [];
      for (const x of t.slice(1)) {
        if (x.startsWith("-") || x === "(" || x === "!") break;
        paths.push(absPath(expandHome(x), d));
      }
      if (t.includes("-delete") && (remote || !paths.length || paths.some((p) => !p || cls.isData(p) || !((root && inside(root, p)) || isTmp(p))))) {
        return ask("find -delete fora do projeto e do /tmp");
      }
      if (paths.some((p) => cls.isData(p)) && t.some((x) => /^-(exec|ok)/.test(x))) return ask("find -exec sobre dados de verdade (infra.guard.dataPaths)");
      continue;
    }
    if (b === "rsync") {
      if (t.some((x) => x.startsWith("--delete") || x.startsWith("--remove-source"))) return ask("rsync --delete/--remove-source-files apaga no destino ou na origem");
      if (t.slice(1).some(isSecretPath)) return ask("rsync de arquivo de segredo");
    }
    if (b === "scp" && t.slice(1).some(isSecretPath)) return ask("scp de arquivo de segredo");

    // ---------------------------------------------- leitura de segredo (além do .env, que é do flow)
    const nonEnvSecret = (x) => secretHere(x, false);
    if (READERS.has(b)) {
      const f = t.slice(1).find((x) => nonEnvSecret(x) || (remote && isSecretPath(x)));
      if (f) return deny(`ler ${f} traria segredos para o contexto; confira só a existência (test -f, grep -c)`);
    }
    if (SEARCHERS.has(b)) {
      const f = t.slice(1).find((x) => nonEnvSecret(x) || (remote && isSecretPath(x)));
      const onlyChecks = ["grep", "egrep"].includes(b) && t.slice(1).some((x) => /^-[a-zA-Z]*[clqL][a-zA-Z]*$/.test(x));
      if (f && !onlyChecks) return ask(`${b} em ${f} pode expor segredos (grep -c/-q/-l só confere, sem imprimir)`);
      const rec = b === "rg" || t.slice(1).some((x) => /^-[a-zA-Z]*[rR][a-zA-Z]*$|^--recursive$/.test(x));
      if (rec && t.slice(1).some((x) => /^[/~]/.test(x) && cls.isData(absPath(expandHome(x), d)))) return ask(`${b} recursivo em dados de verdade passa pelos .env`);
    }
    if (remote && ((["env", "printenv"].includes(b) && t.length === 1) || (b === "set" && t.length === 1) || (b === "export" && t[1] === "-p"))) {
      return ask("listar o ambiente no host expõe as credenciais carregadas");
    }
    if (["curl", "wget"].includes(b) && t.slice(1).some((x) => /^@|^--data|^-d|^-F|^--upload-file|^-T/.test(x) || x.startsWith("@")) && t.slice(1).some(isSecretPath)) {
      return ask(`${b} enviando arquivo de segredo`);
    }

    // ---------------------------------------------- gravação e cópia
    if (["cp", "mv", "install", "tee", "ln", "truncate", "dd"].includes(b) || (b === "sed" && t.slice(1).some((x) => x.startsWith("-i")))) {
      const ops = t.slice(1).filter((x) => !x.startsWith("-") && x !== ">" && x !== ">>");
      let dest = "";
      if (b === "dd") {
        dest = (t.find((x) => x.startsWith("of=")) ?? "").slice(3);
        if (dest.startsWith("/dev/")) return ask("dd gravando direto num dispositivo");
      } else if (b === "install" && t.includes("-d")) dest = "";
      else if (b === "tee") dest = ops[0] ?? "";
      else dest = ops[ops.length - 1] ?? "";
      const v = writeRisk(expandVars(dest, vars), d, o);
      if (v) return v;
      if (b === "mv" && ops.slice(0, -1).some((x) => cls.isIrreplaceable(x, absPath(expandHome(x), d)))) return ask("mover arquivo que não se recupera");
      if (["cp", "mv"].includes(b) && ops.slice(0, -1).some((x) => nonEnvSecret(x))) return ask(`${b} de arquivo de segredo`);
      if (b === "mv" && ops.slice(0, -1).some((x) => cls.isData(absPath(expandHome(x), d)))) return ask("mover dados de verdade (infra.guard.dataPaths)");
      if (b !== "sed") continue;
    }

    // ---------------------------------------------- banco
    if (["psql", "docker", "docker-compose", "mysql", "sqlite3", "pg_restore"].includes(b)) {
      if (/\bdelete\s+from\s+[\w."]+\s*(;|["']|$)/i.test(joined)) return ask("DELETE sem WHERE");
      if (/\b(drop\s+(role|user)|truncate\s+\w)/i.test(joined)) return ask("comando SQL destrutivo");
      if (b === "pg_restore" && /--clean|\s-c\b/.test(joined)) return ask("pg_restore --clean apaga os objetos antes de restaurar");
    }

    // ---------------------------------------------- docker
    if (b === "docker" || b === "docker-compose") {
      if (/\b(network)\s+rm\b/.test(joined)) return ask("remove rede do Docker (os containers ligados a ela caem)");
      if (/\bcompose\b.*\brm\b/.test(joined) && /\s-[a-z]*v\b|--volumes/.test(joined)) return ask("compose rm -v apaga volumes");
      if (/\b(image|container|builder)\s+prune\b/.test(joined)) return ask("docker prune apaga containers, imagens ou cache");
      if (/\brm\b/.test(joined) && /[$`]/.test(joined)) return ask("docker rm com lista dinâmica de containers");
      if (/\b(run|create)\b/.test(joined)) {
        if (/--privileged|--pid[= ]host|--net(work)?[= ]host|--cap-add|--userns[= ]host|--ipc[= ]host/.test(joined)) return ask("container privilegiado ou no namespace do host = root na máquina");
        for (const m of joined.matchAll(/(?:-v|--volume|--mount)[= ]\s*(?:type=bind,\s*)?(?:source=|src=)?([^\s:,]+)/g)) {
          const src = expandHome(m[1]);
          if (SYSTEM_DIRS.includes(src.replace(/\/$/, "") || "/") || /docker\.sock$/.test(src) || cls.isData(src)) return ask(`container montando ${src} do host`);
        }
        for (const m of joined.matchAll(/(?:-p|--publish)[= ]\s*(\S+)/g)) {
          if (!/^(127\.0\.0\.1:|\[::1\]:|localhost:)/.test(m[1])) return ask("porta publicada fora de 127.0.0.1 (o Docker fura o UFW)");
        }
      }
      if (/\bcompose\b/.test(joined) && /\bconfig\b/.test(joined) && !/--quiet|\s-q\b|--no-interpolate|--services|--images|--volumes|--profiles|\.env\.example|--env-file\s+\S*example/.test(joined)) {
        return ask("docker compose config imprime os segredos interpolados do .env (use --quiet para validar)");
      }
      if (/\binspect\b/.test(joined) && !/\b(image|network|volume)\s+inspect\b/.test(joined) && (!/--format|\s-f\s/.test(joined) || /\.Config\.Env|\bEnv\b/.test(joined))) {
        return ask("docker inspect mostra o ambiente (segredos) do container; use --format com o campo");
      }
      if (/\bexec\b/.test(joined) && /\b(env|printenv)\b|\/proc\/\d+\/environ|\.env\b/.test(joined)) return ask("ler o ambiente ou o .env de dentro do container");
      continue;
    }

    // ---------------------------------------------- Ansible
    if (b === "ansible-vault" && /\b(view|decrypt|edit)\b/.test(joined)) return ask(`ansible-vault ${t[1]} expõe ou altera segredos do vault`);
    if (b === "ansible-vault" && /\brekey\b/.test(joined)) return ask("ansible-vault rekey troca a senha do vault (com vault por valor, não funciona: regere cada bloco)");
    if (b === "ansible" && /\bdebug\b/.test(joined) && /\bvault_|vault\.ya?ml/.test(joined)) return ask("debug de variável do vault imprime o segredo");
    if (b === "ansible-playbook" && !/--check\b|\s-C\b|--syntax-check|--list-(hosts|tasks|tags)/.test(joined)) {
      return ask("ansible-playbook sem --check aplica a mudança nos hosts do inventário: confira o inventário e o --limit");
    }

    // ---------------------------------------------- GitHub e scripts do projeto
    if (b === "gh" && /\bsecret\s+(delete|remove)\b/.test(joined)) return ask("apagar secret do GitHub quebra o deploy que depende dele");
    for (const s of cfg.confirmScripts) {
      if (s[0] === b && s.slice(1).every((a) => t.slice(1).includes(a)) && !t.includes("--dry-run")) return ask(`${s.join(" ")} pede confirmação (infra.guard.confirmScripts)`);
    }

    // ---------------------------------------------- host: boot, disco, firewall, pacotes, contas
    if (["reboot", "shutdown", "poweroff", "halt"].includes(b) || (["init", "telinit"].includes(b) && ["0", "6"].includes(t[1])) || (b === "systemctl" && ["reboot", "poweroff", "halt", "kexec"].includes(t[1]))) {
      return ask("reiniciar ou desligar a máquina (com disco criptografado, volta só com a senha no console)");
    }
    if (b === "systemctl" && t.length > 2 && ["stop", "disable", "mask", "restart", "kill"].includes(t[1]) && CRIT_UNITS.test(joined)) return ask(`systemctl ${t[1]} num serviço crítico do host`);
    if (b === "service" && t.length > 2 && ["stop", "restart"].includes(t[2]) && CRIT_UNITS.test(joined)) return ask(`service ${t[1]} ${t[2]} num serviço crítico do host`);
    if (["kill", "pkill", "killall"].includes(b) && (/\b(dockerd|containerd|sshd|cloudflared|tailscaled|systemd)\b/.test(joined) || t[t.length - 1] === "1")) return ask(`${b} em processo crítico do host`);
    if (b === "cryptsetup" && !/\b(status|luksDump|isLuks|--help|--version)\b/.test(joined)) return ask("cryptsetup que altera volume LUKS");
    if (/^(mkfs(\..+)?|wipefs|fdisk|sfdisk|gdisk|sgdisk|parted|mkswap|pvremove|vgremove|lvremove|lvreduce|resize2fs|blkdiscard|fsck(\..+)?|e2fsck)$/.test(b)) return ask(`${b} altera disco ou partição`);
    if (b === "umount" || (b === "mount" && t.length > 1 && !t[1].startsWith("-l"))) return ask(`${b} altera as montagens`);
    if (b === "ufw" && !/\bstatus\b|\bshow\b|--dry-run/.test(joined)) return ask("ufw altera o firewall do host");
    if (["iptables", "ip6tables", "nft"].includes(b) && !/\s-(L|S)\b|--list|\blist\b/.test(joined)) return ask(`${b} altera o firewall (o Docker e o UFW dependem dele)`);
    if (b === "fail2ban-client" && /\b(stop|unban\s+--all)\b/.test(joined)) return ask("fail2ban-client desligando a proteção");
    if (["apt", "apt-get"].includes(b) && /\b(upgrade|full-upgrade|dist-upgrade|remove|purge|autoremove)\b/.test(joined)) return ask(`${b} altera pacotes do sistema (pode trocar o kernel ou derrubar um serviço)`);
    if ((b === "dpkg" && /\s(-r|-P|--remove|--purge)\b/.test(joined)) || (b === "snap" && /\bremove\b/.test(joined))) return ask(`${b} removendo pacote`);
    if (["chmod", "chown"].includes(b) && t.slice(1).some((x) => x === "-R" || x === "--recursive")) {
      const tg = t.slice(1).filter((x) => /^[/~]/.test(x)).map((x) => normalize(expandHome(x)).replace(/\/$/, "") || "/");
      if (tg.some((x) => SYSTEM_DIRS.includes(x) || x === HOME || cls.isData(x))) return ask(`${b} recursivo em diretório de sistema ou de dados`);
    }
    if (["userdel", "passwd", "usermod", "deluser", "useradd", "adduser", "groupadd", "gpasswd", "chsh", "visudo"].includes(b)) return ask(`${b} altera contas ou permissões do host`);
  }
  return null;
}


// Driver GitHub: tudo via gh CLI (autenticação, Enterprise e Projects já resolvidos por ele).
import { must, run } from "./sh.mjs";

export function checkRunStatus(status, conclusion) {
  if (status !== "COMPLETED") return "pending";
  const c = String(conclusion ?? "").toUpperCase();
  if (["SUCCESS", "NEUTRAL"].includes(c)) return "success";
  if (c === "SKIPPED") return "skipped";
  if (c === "CANCELLED") return "cancelled";
  return "failure"; // FAILURE, TIMED_OUT, ACTION_REQUIRED, STARTUP_FAILURE, STALE
}

/** Anotação do job que o GitHub não iniciou por cota esgotada ou cobrança pendente. */
export const BILLING = /recent account payments have failed|spending limit needs to be increased/i;

export function contextStatus(state) {
  return { SUCCESS: "success", PENDING: "pending", EXPECTED: "pending" }[state] ?? "failure";
}

// Erro de rede ou do lado do GitHub: vale tentar de novo. Autenticação, 404 e validação, não.
const TRANSIENT = /i\/o timeout|timed? ?out|connection (reset|refused)|ECONNRESET|ETIMEDOUT|unexpected EOF|TLS handshake|no such host|could not resolve host|temporary failure in name resolution|network is unreachable|context deadline exceeded|error connecting to|HTTP 5\d\d|HTTP 499|GraphQL: Something went wrong|secondary rate limit|was submitted too quickly/i;

export const isTransient = (message) => TRANSIENT.test(message);

/** Esperas entre tentativas, em segundos (FORGE_RETRY_DELAYS="5,15,45"; "0,0" nos testes; "" = sem repetir). */
const retryDelays = () => (process.env.FORGE_RETRY_DELAYS ?? "5,15,45").split(",").filter((x) => x.trim()).map(Number).filter((n) => n >= 0);

const sleepSync = (s) => s > 0 && Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, s * 1000);

export function githubDriver(ctx) {
  const R = ["--repo", ctx.repo];
  const gh = (args, opts) => must("gh", args, { cwd: ctx.root, ...opts });
  // Só leituras passam por aqui: repetir uma escrita (pr create, merge) poderia duplicar o efeito.
  // A classificação olha só o stderr do gh: os argumentos (branch "fix/timeout-x") não contam.
  const ghRead = (args) => {
    for (const delay of [...retryDelays(), null]) {
      const r = run("gh", args, { cwd: ctx.root });
      if (r.code === 0) return JSON.parse(r.stdout.trim() || "null");
      const err = r.stderr.trim() || r.stdout.trim();
      if (delay === null || !isTransient(err)) throw new Error(`gh ${args.join(" ")} falhou (exit ${r.code}): ${err}`);
      process.stderr.write(`aviso: gh falhou por rede; nova tentativa em ${delay} s (${err.split("\n")[0].slice(0, 160)})\n`);
      sleepSync(delay);
    }
  };

  /**
   * Criação (issue, PR) com retry seguro: em erro de rede, antes de repetir, procura o recurso
   * (`findExisting`), porque o GitHub pode ter criado mesmo com a resposta perdida. Achou: devolve ele.
   */
  const ghCreate = (args, input, findExisting) => {
    const lookup = () => {
      try {
        return findExisting();
      } catch {
        return null; // a rede ainda falha: a próxima tentativa decide
      }
    };
    for (const delay of [...retryDelays(), null]) {
      const r = run("gh", args, { cwd: ctx.root, input });
      if (r.code === 0) return r.stdout.trim();
      const err = r.stderr.trim() || r.stdout.trim();
      const fail = () => new Error(`gh ${args.slice(0, 2).join(" ")} falhou (exit ${r.code}): ${err}`);
      if (!isTransient(err)) throw fail();
      if (delay !== null) {
        process.stderr.write(`aviso: gh falhou por rede; confiro se foi criado e tento de novo em ${delay} s (${err.split("\n")[0].slice(0, 160)})\n`);
        sleepSync(delay);
      }
      const found = lookup();
      if (found) {
        process.stderr.write(`aviso: ${found} já existia depois do erro de rede; reaproveitado (confira assignee e labels)\n`);
        return found;
      }
      // Última tentativa: o erro sai com a dica, para quem repetir à mão conferir antes.
      if (delay === null) throw new Error(`${fail().message}\nconfira se foi criado antes de repetir`);
    }
  };

  return {
    name: "github",
    cli: "gh",

    whoami() {
      return gh(["api", "user", "--jq", ".login"]);
    },

    repoInfo() {
      const d = ghRead(["repo", "view", ctx.repo, "--json", "nameWithOwner,defaultBranchRef,url"]);
      return { fullName: d.nameWithOwner, defaultBranch: d.defaultBranchRef?.name, url: d.url };
    },

    issueCreate({ title, body, assignee, labels = [] }) {
      const args = ["issue", "create", ...R, "--title", title, "--body-file", "-", "--assignee", assignee ?? "@me"];
      for (const l of labels) args.push("--label", l);
      // Lista REST (não a busca, que demora a indexar): issue aberta minha, com o mesmo título e corpo,
      // criada desde a primeira tentativa (1 min de folga para o relógio).
      const since = Date.now() - 60 * 1000;
      let me;
      const url = ghCreate(args, body ?? "", () => {
        me ??= gh(["api", "user", "--jq", ".login"]);
        return (ghRead(["api", `repos/${ctx.repo}/issues?state=open&sort=created&direction=desc&per_page=20`]) ?? []).find(
          (i) => !i.pull_request && i.user?.login === me && i.title === title && (i.body ?? "").trim() === (body ?? "").trim() && Date.parse(i.created_at) >= since,
        )?.html_url;
      });
      return { number: Number(url.split("/").pop()), url };
    },

    /** Issue com corpo, labels e autor; `comments` busca também os comentários (uma chamada a mais). */
    issueView(n, { comments = false } = {}) {
      const d = ghRead(["api", `repos/${ctx.repo}/issues/${n}`]);
      const issue = {
        number: d.number,
        title: d.title,
        state: d.state,
        isPr: Boolean(d.pull_request),
        url: d.html_url,
        author: d.user?.login ?? null,
        labels: (d.labels ?? []).map((l) => (typeof l === "string" ? l : l.name)),
        body: d.body ?? "",
      };
      if (comments) {
        // Página a página: o --paginate do gh concatena os arrays ("[..][..]") e o --slurp não existe no gh 2.45.
        const list = [];
        for (let page = 1; ; page++) {
          const chunk = ghRead(["api", `repos/${ctx.repo}/issues/${n}/comments?per_page=100&page=${page}`]) ?? [];
          list.push(...chunk);
          if (chunk.length < 100) break;
        }
        issue.comments = list.map((c) => ({ author: c.user?.login ?? null, createdAt: c.created_at, body: c.body ?? "" }));
      }
      return issue;
    },

    issueList({ state = "open", label, assignee, limit = 50 } = {}) {
      const args = ["issue", "list", ...R, "--state", state, "--limit", String(limit), "--json", "number,title,state,labels,author,url"];
      if (label) args.push("--label", label);
      if (assignee) args.push("--assignee", assignee);
      return ghRead(args).map((i) => ({ number: i.number, title: i.title, state: i.state.toLowerCase(), labels: (i.labels ?? []).map((l) => l.name), author: i.author?.login ?? null, url: i.url }));
    },

    /** reason: completed (padrão) | not-planned. */
    issueClose(n, { comment, reason = "completed" } = {}) {
      const REASONS = { completed: "completed", "not-planned": "not planned" };
      if (!REASONS[reason]) throw new Error(`--reason inválido: ${reason} (use completed ou not-planned)`);
      const args = ["issue", "close", String(n), ...R, "--reason", REASONS[reason]];
      if (comment) args.push("--comment", comment);
      gh(args);
    },

    prCreate({ title, body, base, head, assignee, draft }) {
      const args = ["pr", "create", ...R, "--base", base, "--title", title, "--body-file", "-", "--assignee", assignee ?? "@me"];
      if (head) args.push("--head", head);
      if (draft) args.push("--draft");
      const branch = head ?? run("git", ["branch", "--show-current"], { cwd: ctx.root }).stdout.trim();
      const url = ghCreate(args, body ?? "", () =>
        branch ? ghRead(["pr", "list", ...R, "--head", branch, "--base", base, "--state", "open", "--json", "url", "--limit", "1"])?.[0]?.url : null,
      );
      return { number: Number(url.split("/").pop()), url };
    },

    prView(ref) {
      const d = ghRead([
        "pr", "view", String(ref), ...R, "--json",
        "number,url,state,headRefName,baseRefName,headRefOid,mergeable,title,body,isDraft,mergeCommit",
      ]);
      return {
        number: d.number,
        url: d.url,
        state: d.state.toLowerCase(), // open | closed | merged
        head: d.headRefName,
        base: d.baseRefName,
        headSha: d.headRefOid,
        mergeable: d.mergeable === "MERGEABLE" ? true : d.mergeable === "CONFLICTING" ? false : null,
        draft: d.isDraft,
        title: d.title,
        body: d.body,
        mergeCommit: d.mergeCommit?.oid ?? null,
      };
    },

    prFind(branch) {
      const list = ghRead(["pr", "list", ...R, "--head", branch, "--state", "open", "--json", "number"]);
      return list.length ? this.prView(list[0].number) : null;
    },

    prList({ author, state = "open", base, limit = 50 } = {}) {
      const args = ["pr", "list", ...R, "--state", state, "--limit", String(limit), "--json", "number,title,headRefName,baseRefName,author,url,isDraft"];
      if (author) args.push("--author", author);
      if (base) args.push("--base", base);
      return ghRead(args).map((p) => ({ number: p.number, title: p.title, head: p.headRefName, base: p.baseRefName, author: p.author?.login, url: p.url, draft: p.isDraft }));
    },

    prClose(n, { comment } = {}) {
      const args = ["pr", "close", String(n), ...R];
      if (comment) args.push("--comment", comment);
      gh(args);
    },

    prMerge(n, { method = "merge", deleteBranch = true } = {}) {
      const args = ["pr", "merge", String(n), ...R, `--${method}`];
      if (deleteBranch) args.push("--delete-branch");
      gh(args);
    },

    issueComment(n, body) {
      gh(["issue", "comment", String(n), ...R, "--body-file", "-"], { input: body });
    },

    prComment(n, body) {
      gh(["pr", "comment", String(n), ...R, "--body-file", "-"], { input: body });
    },

    prEditBody(n, body) {
      // gh pr edit falha em repos com Projects clássico; a API REST funciona sempre.
      gh(["api", "-X", "PATCH", `repos/${ctx.repo}/pulls/${n}`, "-F", "body=@-"], { input: body });
    },

    /**
     * Checks do PR, normalizados: { name, status, url, runId }. `runs: false` pula a consulta aos runs
     * dos checks pendentes (o `ci wait` só a faz de tempos em tempos).
     */
    ciStatus(n, { runs: checkRuns = true } = {}) {
      // statusCheckRollup existe desde gh 2.0; `gh pr checks --json` só nas versões novas.
      const d = ghRead(["pr", "view", String(n), ...R, "--json", "statusCheckRollup"]);
      const checks = (d.statusCheckRollup ?? []).map((c) => {
        const url = c.detailsUrl ?? c.targetUrl ?? null;
        return {
          name: c.workflowName ? `${c.workflowName} / ${c.name}` : (c.name ?? c.context),
          status: c.__typename === "StatusContext" ? contextStatus(c.state) : checkRunStatus(c.status, c.conclusion),
          url,
          runId: url?.match(/\/runs\/(\d+)/)?.[1] ?? null,
          ...(String(c.conclusion ?? "").toUpperCase() === "STARTUP_FAILURE" ? { cause: "startup_failure" } : {}),
        };
      });
      // Job que segue queued/in_progress num run já concluído (cancelado, runner que nunca veio)
      // deixaria o wait pendente até o timeout: vale a conclusão do run.
      const runs = new Map();
      const runOf = (id) => {
        try {
          return ghRead(["run", "view", id, ...R, "--json", "status,conclusion"]);
        } catch (e) {
          // Run apagado ou inacessível: o check segue pendente, sem derrubar o status do PR.
          process.stderr.write(`aviso: run ${id}: ${e.message.split("\n")[0].slice(0, 160)}\n`);
          return null;
        }
      };
      for (const c of checks) {
        if (!checkRuns || c.status !== "pending" || !c.runId) continue;
        if (!runs.has(c.runId)) runs.set(c.runId, runOf(c.runId));
        const r = runs.get(c.runId);
        if (String(r?.status).toUpperCase() === "COMPLETED") c.status = checkRunStatus("COMPLETED", String(r.conclusion).toUpperCase());
      }
      return checks;
    },

    /**
     * Marca em `checks` as falhas que não são da branch (`cause`): job recusado por cota ou cobrança
     * (`billing`, pela anotação do job) e workflow que nem começou (`startup_failure`, sem job, por
     * isso fora dos checks do PR: entra como check novo). Consulta só com falha ou sem CI; erro na
     * consulta vira aviso, sem mudar o estado.
     */
    ciDiagnose(n, checks) {
      const warn = (e) => process.stderr.write(`aviso: diagnóstico da CI: ${e.message.split("\n")[0].slice(0, 160)}\n`);
      // Cota recusa o run inteiro: basta a anotação do primeiro job com falha de cada run.
      const billed = new Map();
      for (const c of checks) {
        const job = c.status === "failure" && !c.cause && c.url?.match(/\/job\/(\d+)/)?.[1];
        if (!job) continue;
        if (!billed.has(c.runId)) {
          try {
            const notes = ghRead(["api", `repos/${ctx.repo}/check-runs/${job}/annotations`]);
            billed.set(c.runId, Array.isArray(notes) && notes.some((x) => BILLING.test(x?.message ?? "")));
          } catch (e) {
            warn(e);
            billed.set(c.runId, false);
          }
        }
        if (billed.get(c.runId)) c.cause = "billing";
      }
      try {
        const sha = ghRead(["pr", "view", String(n), ...R, "--json", "headRefOid"])?.headRefOid;
        const runs = sha ? ghRead(["run", "list", ...R, "--commit", sha, "--json", "databaseId,workflowName,conclusion,url"]) : [];
        for (const r of Array.isArray(runs) ? runs : []) {
          const runId = String(r.databaseId);
          if (r.conclusion !== "startup_failure" || checks.some((c) => c.runId === runId)) continue;
          checks.push({ name: r.workflowName, status: "failure", url: r.url ?? null, runId, cause: "startup_failure" });
        }
      } catch (e) {
        warn(e);
      }
      return checks;
    },

    /** Runs de um workflow numa branch, mais recentes primeiro (o release roda por push e não aparece nos checks do PR). */
    runList({ workflow, branch, limit = 10 }) {
      const args = ["run", "list", ...R, "--workflow", workflow, "--limit", String(limit), "--json", "databaseId,headSha,status,conclusion,url"];
      if (branch) args.push("--branch", branch);
      // O `gh run list` devolve status e conclusion em minúsculas (completed, success).
      return ghRead(args).map((r) => ({ id: r.databaseId, sha: r.headSha, status: checkRunStatus(String(r.status).toUpperCase(), r.conclusion), url: r.url }));
    },

    ciLogs(runId, { tail = 200 } = {}) {
      const r = run("gh", ["run", "view", String(runId), ...R, "--log-failed"], { cwd: ctx.root });
      if (r.code !== 0) throw new Error(`gh run view --log-failed: ${r.stderr.trim()}`);
      return r.stdout.split("\n").slice(-tail).join("\n");
    },

    ciRerun(runId) {
      const r = run("gh", ["run", "rerun", String(runId), ...R, "--failed"], { cwd: ctx.root });
      return r.code === 0 ? { ok: true } : { ok: false, hint: r.stderr.trim() };
    },

    boardAdd(url) {
      const b = ctx.config.board;
      if (!b) return { ok: false, hint: "sem board configurado em .harness/config.json" };
      gh(["project", "item-add", String(b.number), "--owner", b.owner, "--url", url]);
      return { ok: true };
    },

    /**
     * Proteção da branch no servidor: { state: "protected" | "unprotected" | "unavailable", rules: [tipos] }.
     * Junta rulesets (`rules/branches`) e a proteção clássica (`branches/B`.protected). "unavailable": repo
     * privado em conta Free, que o GitHub não deixa proteger.
     */
    branchProtection(branch) {
      const rules = run("gh", ["api", `repos/${ctx.repo}/rules/branches/${encodeURIComponent(branch)}`, "--jq", "[.[].type]"], { cwd: ctx.root });
      if (rules.code !== 0 && /Upgrade to GitHub Pro|make this repository public/i.test(rules.stderr + rules.stdout)) return { state: "unavailable", rules: [] };
      const types = rules.code === 0 ? JSON.parse(rules.stdout.trim() || "[]") : [];
      const classic = run("gh", ["api", `repos/${ctx.repo}/branches/${encodeURIComponent(branch)}`, "--jq", ".protected"], { cwd: ctx.root });
      const isProtected = types.includes("pull_request") || classic.stdout.trim() === "true";
      return { state: isProtected ? "protected" : "unprotected", rules: types };
    },

    /** Liga a issue `n` como sub-issue de `parent` (API REST de sub-issues; pede o id, não o número). */
    issueLinkParent(parent, n) {
      // A leitura do id repete em erro de rede (ghRead); o POST não, para não duplicar o efeito.
      let id;
      try {
        id = ghRead(["api", `repos/${ctx.repo}/issues/${n}`])?.id;
      } catch (e) {
        return { ok: false, hint: e.message };
      }
      if (!id) return { ok: false, hint: `não foi possível obter o id da issue #${n}` };
      const r = run("gh", ["api", "-X", "POST", `repos/${ctx.repo}/issues/${parent}/sub_issues`, "-F", `sub_issue_id=${id}`], { cwd: ctx.root });
      return r.code === 0 ? { ok: true } : { ok: false, hint: r.stderr.trim() || r.stdout.trim() || `gh saiu com ${r.code}` };
    },

    /** Liga a branch à issue (aparece em "Development" no GitHub). */
    branchFromIssue(n, branch, base) {
      const r = run("gh", ["issue", "develop", String(n), ...R, "--name", branch, "--base", base], { cwd: ctx.root });
      return r.code === 0 ? { ok: true } : { ok: false, hint: r.stderr.trim() };
    },
  };
}

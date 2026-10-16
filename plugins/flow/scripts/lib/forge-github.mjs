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

export function contextStatus(state) {
  return { SUCCESS: "success", PENDING: "pending", EXPECTED: "pending" }[state] ?? "failure";
}

export function githubDriver(ctx) {
  const R = ["--repo", ctx.repo];
  const gh = (args, opts) => must("gh", args, { cwd: ctx.root, ...opts });
  const ghJson = (args) => JSON.parse(gh(args) || "null");

  return {
    name: "github",
    cli: "gh",

    whoami() {
      return gh(["api", "user", "--jq", ".login"]);
    },

    repoInfo() {
      const d = ghJson(["repo", "view", ctx.repo, "--json", "nameWithOwner,defaultBranchRef,url"]);
      return { fullName: d.nameWithOwner, defaultBranch: d.defaultBranchRef?.name, url: d.url };
    },

    issueCreate({ title, body, assignee, labels = [] }) {
      const args = ["issue", "create", ...R, "--title", title, "--body-file", "-", "--assignee", assignee ?? "@me"];
      for (const l of labels) args.push("--label", l);
      const url = gh(args, { input: body ?? "" });
      return { number: Number(url.split("/").pop()), url };
    },

    /** Issue com corpo, labels e autor; `comments` busca também os comentários (uma chamada a mais). */
    issueView(n, { comments = false } = {}) {
      const d = ghJson(["api", `repos/${ctx.repo}/issues/${n}`]);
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
          const chunk = ghJson(["api", `repos/${ctx.repo}/issues/${n}/comments?per_page=100&page=${page}`]) ?? [];
          list.push(...chunk);
          if (chunk.length < 100) break;
        }
        issue.comments = list.map((c) => ({ author: c.user?.login ?? null, createdAt: c.created_at, body: c.body ?? "" }));
      }
      return issue;
    },

    issueClose(n, { comment } = {}) {
      const args = ["issue", "close", String(n), ...R, "--reason", "completed"];
      if (comment) args.push("--comment", comment);
      gh(args);
    },

    prCreate({ title, body, base, head, assignee, draft }) {
      const args = ["pr", "create", ...R, "--base", base, "--title", title, "--body-file", "-", "--assignee", assignee ?? "@me"];
      if (head) args.push("--head", head);
      if (draft) args.push("--draft");
      const url = gh(args, { input: body ?? "" });
      return { number: Number(url.split("/").pop()), url };
    },

    prView(ref) {
      const d = ghJson([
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
      const list = ghJson(["pr", "list", ...R, "--head", branch, "--state", "open", "--json", "number"]);
      return list.length ? this.prView(list[0].number) : null;
    },

    prList({ author, state = "open", base, limit = 50 } = {}) {
      const args = ["pr", "list", ...R, "--state", state, "--limit", String(limit), "--json", "number,title,headRefName,baseRefName,author,url,isDraft"];
      if (author) args.push("--author", author);
      if (base) args.push("--base", base);
      return ghJson(args).map((p) => ({ number: p.number, title: p.title, head: p.headRefName, base: p.baseRefName, author: p.author?.login, url: p.url, draft: p.isDraft }));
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

    prComment(n, body) {
      gh(["pr", "comment", String(n), ...R, "--body-file", "-"], { input: body });
    },

    prEditBody(n, body) {
      // gh pr edit falha em repos com Projects clássico; a API REST funciona sempre.
      gh(["api", "-X", "PATCH", `repos/${ctx.repo}/pulls/${n}`, "-F", "body=@-"], { input: body });
    },

    /** Checks do PR, normalizados: { name, status, url, runId }. */
    ciStatus(n) {
      // statusCheckRollup existe desde gh 2.0; `gh pr checks --json` só nas versões novas.
      const d = ghJson(["pr", "view", String(n), ...R, "--json", "statusCheckRollup"]);
      return (d.statusCheckRollup ?? []).map((c) => {
        const url = c.detailsUrl ?? c.targetUrl ?? null;
        return {
          name: c.workflowName ? `${c.workflowName} / ${c.name}` : (c.name ?? c.context),
          status: c.__typename === "StatusContext" ? contextStatus(c.state) : checkRunStatus(c.status, c.conclusion),
          url,
          runId: url?.match(/\/runs\/(\d+)/)?.[1] ?? null,
        };
      });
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

    /** Liga a branch à issue (aparece em "Development" no GitHub). */
    branchFromIssue(n, branch, base) {
      const r = run("gh", ["issue", "develop", String(n), ...R, "--name", branch, "--base", base], { cwd: ctx.root });
      return r.code === 0 ? { ok: true } : { ok: false, hint: r.stderr.trim() };
    },
  };
}

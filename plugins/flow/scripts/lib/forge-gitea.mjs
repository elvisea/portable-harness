// Driver Gitea: API REST /api/v1 (Gitea ≥ 1.25). Não depende do tea; usa só o token dele como fallback.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

// User-Agent explícito: atrás da Cloudflare, UAs de bibliotecas (ex.: Python urllib) levam 403 code 1010.
const UA = "agent-harness/0.1 (+https://github.com/elvisea/agent-harness)";

/** Lê o token: GITEA_TOKEN, depois o login do tea cujo url bate com o host. */
export function giteaToken(host, env = process.env, teaConfig = join(homedir(), ".config/tea/config.yml")) {
  if (env.GITEA_TOKEN) return env.GITEA_TOKEN;
  if (!existsSync(teaConfig)) return null;
  // Parse mínimo do YAML do tea: blocos "- name: ..." com url/token/user.
  const logins = [];
  let cur = null;
  for (const line of readFileSync(teaConfig, "utf8").split("\n")) {
    const item = line.match(/^\s*-\s+name:\s*(.+)$/);
    if (item) {
      cur = { name: item[1].trim() };
      logins.push(cur);
      continue;
    }
    const kv = line.match(/^\s+(url|token|user|default):\s*(.*)$/);
    if (kv && cur) cur[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, "");
  }
  const match = logins.find((l) => l.url && new URL(l.url).host === host) ?? logins.find((l) => l.default === "true");
  return match?.token ?? null;
}

/** Normaliza status/conclusion do Gitea (formato GitHub em /actions/runs, ou o legado de /actions/tasks). */
export function normalizeStatus(status, conclusion) {
  const s = String(status ?? "").toLowerCase();
  const c = String(conclusion ?? "").toLowerCase();
  if (s === "completed") return { success: "success", failure: "failure", cancelled: "cancelled", skipped: "skipped" }[c] ?? (c || "failure");
  if (["success", "failure", "cancelled", "skipped"].includes(s)) return s;
  return "pending"; // queued, waiting, running, in_progress, blocked
}

export function giteaDriver(ctx) {
  const host = ctx.remote.host;
  const base = `https://${host}/api/v1`;
  const token = giteaToken(host);
  let repo = ctx.repo;

  function req(method, path, body, { raw = false, okStatuses = [] } = {}) {
    if (!token) {
      throw new Error(`sem token do Gitea para ${host}: exporte GITEA_TOKEN ou faça 'tea login add --url https://${host}'`);
    }
    // fetch é assíncrono; os scripts do harness são síncronos, então a chamada vai por um node filho.
    const payload = JSON.stringify({ method, url: `${base}${path}`, body, token, UA, raw });
    const script = `
      const p = JSON.parse(process.argv[1]);
      const res = await fetch(p.url, { method: p.method, headers: {
        Authorization: "token " + p.token, "User-Agent": p.UA, Accept: "application/json",
        ...(p.body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: p.body !== undefined ? JSON.stringify(p.body) : undefined });
      const text = await res.text();
      process.stdout.write(JSON.stringify({ status: res.status, text }));`;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", script, payload], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    const { status, text } = JSON.parse(out);
    if ((status < 200 || status >= 300) && !okStatuses.includes(status)) {
      const err = new Error(`Gitea ${method} ${path} → ${status}: ${text.slice(0, 300)}`);
      err.status = status;
      throw err;
    }
    if (raw) return { status, text };
    return text ? JSON.parse(text) : null;
  }
  const R = () => `/repos/${repo}`;

  return {
    name: "gitea",
    cli: "tea",

    whoami() {
      return req("GET", "/user").login;
    },

    repoInfo() {
      const d = req("GET", R());
      repo = d.full_name; // nome canônico (resolve owner renomeado)
      return { fullName: d.full_name, defaultBranch: d.default_branch, url: d.html_url };
    },

    issueCreate({ title, body, assignee }) {
      // Labels no Gitea exigem IDs numéricos; o harness não as usa.
      const d = req("POST", `${R()}/issues`, { title, body: body ?? "", assignees: [assignee ?? this.whoami()] });
      return { number: d.number, url: d.html_url };
    },

    issueView(n) {
      const d = req("GET", `${R()}/issues/${n}`);
      return { number: d.number, title: d.title, state: d.state, isPr: Boolean(d.pull_request), url: d.html_url };
    },

    issueClose(n, { comment } = {}) {
      if (comment) req("POST", `${R()}/issues/${n}/comments`, { body: comment });
      req("PATCH", `${R()}/issues/${n}`, { state: "closed" });
    },

    prCreate({ title, body, base, head, assignee }) {
      const d = req("POST", `${R()}/pulls`, {
        title,
        body: body ?? "",
        base,
        head: head ?? ctx.branch,
        assignees: [assignee ?? this.whoami()],
      });
      return { number: d.number, url: d.html_url };
    },

    prView(ref) {
      const d = /^\d+$/.test(String(ref)) ? req("GET", `${R()}/pulls/${ref}`) : this._findRaw(String(ref), "all");
      if (!d) throw new Error(`PR não encontrado: ${ref}`);
      return {
        number: d.number,
        url: d.html_url,
        state: d.merged ? "merged" : d.state,
        head: d.head?.ref,
        base: d.base?.ref,
        headSha: d.head?.sha,
        mergeable: d.mergeable ?? null,
        draft: Boolean(d.draft),
        title: d.title,
        body: d.body,
        mergeCommit: d.merge_commit_sha ?? null,
      };
    },

    _findRaw(branch, state = "open") {
      for (let page = 1; page <= 10; page++) {
        const list = req("GET", `${R()}/pulls?state=${state}&limit=50&page=${page}`);
        const hit = list.find((p) => p.head?.ref === branch || p.head?.label === branch);
        if (hit || list.length < 50) return hit ?? null;
      }
      return null;
    },

    prFind(branch) {
      const d = this._findRaw(branch, "open");
      return d ? this.prView(d.number) : null;
    },

    prList({ author, state = "open", base, limit = 50 } = {}) {
      const out = [];
      for (let page = 1; page <= 10 && out.length < limit; page++) {
        const list = req("GET", `${R()}/pulls?state=${state}&limit=50&page=${page}`);
        out.push(...list);
        if (list.length < 50) break;
      }
      return out
        .filter((p) => (!author || p.user?.login === author.replace(/^app\//, "").replace(/\[bot\]$/, "")) && (!base || p.base?.ref === base))
        .slice(0, limit)
        .map((p) => ({ number: p.number, title: p.title, head: p.head?.ref, base: p.base?.ref, author: p.user?.login, url: p.html_url, draft: Boolean(p.draft) }));
    },

    prClose(n, { comment } = {}) {
      if (comment) req("POST", `${R()}/issues/${n}/comments`, { body: comment });
      req("PATCH", `${R()}/pulls/${n}`, { state: "closed" });
    },

    prMerge(n, { method = "merge", deleteBranch = true } = {}) {
      req("POST", `${R()}/pulls/${n}/merge`, { Do: method, delete_branch_after_merge: deleteBranch });
    },

    prComment(n, body) {
      req("POST", `${R()}/issues/${n}/comments`, { body });
    },

    prEditBody(n, body) {
      req("PATCH", `${R()}/pulls/${n}`, { body });
    },

    /** Runs do commit do PR. Runs de PR vêm com head_branch null: o casamento é pelo head_sha. */
    ciStatus(n) {
      const pr = this.prView(n);
      const all = [];
      for (let page = 1; page <= 5; page++) {
        const d = req("GET", `${R()}/actions/runs?limit=50&page=${page}`);
        const runs = d.workflow_runs ?? [];
        all.push(...runs);
        // Runs vêm do mais novo para o mais antigo: achou o sha e a página já passou dele, pode parar.
        const found = all.some((r) => r.head_sha === pr.headSha);
        if (runs.length < 50 || (found && runs.at(-1).head_sha !== pr.headSha)) break;
      }
      // Um push e o evento pull_request geram runs com o mesmo sha; mantém o mais novo por workflow.
      const latest = new Map();
      for (const r of all.filter((r) => r.head_sha === pr.headSha)) {
        const wf = (r.path ?? r.name ?? "").split("@")[0];
        if (!latest.has(wf) || latest.get(wf).id < r.id) latest.set(wf, r);
      }
      return [...latest.values()].map((r) => ({
        name: `${(r.path ?? "").split("@")[0] || r.name} #${r.run_number}`,
        status: normalizeStatus(r.status, r.conclusion),
        url: r.html_url ?? `https://${host}/${repo}/actions/runs/${r.run_number}`,
        runId: String(r.id),
      }));
    },

    /** Log dos jobs que falharam: runs/{id}/jobs → jobs/{job}/logs (o id do run não serve no endpoint de log). */
    ciLogs(runId, { tail = 200 } = {}) {
      const { jobs = [] } = req("GET", `${R()}/actions/runs/${runId}/jobs`);
      const failed = jobs.filter((j) => normalizeStatus(j.status, j.conclusion) === "failure");
      const pick = failed.length ? failed : jobs;
      return pick
        .map((j) => {
          const { text } = req("GET", `${R()}/actions/jobs/${j.id}/logs`, undefined, { raw: true });
          return `===== job ${j.id} — ${j.name} (${normalizeStatus(j.status, j.conclusion)})\n` +
            text.split("\n").slice(-tail).join("\n");
        })
        .join("\n");
    },

    ciRerun(runId) {
      try {
        req("POST", `${R()}/actions/runs/${runId}/rerun`);
        return { ok: true };
      } catch (e) {
        return {
          ok: false,
          hint: "o Gitea não aceitou rerun pela API; com OK do usuário: " +
            "git commit --allow-empty -m 'ci: reexecuta a CI' && git push",
        };
      }
    },

    boardAdd() {
      return { ok: false, hint: "Gitea não tem Projects compatível; ignorado" };
    },

    branchFromIssue() {
      return { ok: false, hint: "Gitea não liga branch à issue; o vínculo é o 'Closes #N' no PR" };
    },
  };
}

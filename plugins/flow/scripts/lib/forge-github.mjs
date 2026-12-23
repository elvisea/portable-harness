// Driver GitHub: tudo via gh CLI (autenticação e Enterprise resolvidos por ele), pela API REST (`gh api`).
// Os subcomandos `gh issue|pr|repo … --json` usam GraphQL, que nem todo ambiente libera (sessões na nuvem);
// só o board (Projects v2) e o `issue develop` dependem dele, e falham com aviso. `gh run view --log-failed`
// e `gh run rerun` (ci logs/rerun) já são REST no gh e ficam como estão.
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

/** GraphQL recusado (ex.: proxy das sessões na nuvem do Claude Code): só Projects e `issue develop` dependem dele. */
export const NO_GRAPHQL = /graphql/i;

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
  const ghCreate = (path, payload, findExisting) => {
    const lookup = () => {
      try {
        return findExisting();
      } catch {
        return null; // a rede ainda falha: a próxima tentativa decide
      }
    };
    for (const delay of [...retryDelays(), null]) {
      const r = run("gh", ["api", "-X", "POST", path, "--input", "-"], { cwd: ctx.root, input: JSON.stringify(payload) });
      if (r.code === 0) return JSON.parse(r.stdout);
      const err = r.stderr.trim() || r.stdout.trim();
      const fail = () => new Error(`gh api POST ${path} falhou (exit ${r.code}): ${err}`);
      if (!isTransient(err)) throw fail();
      if (delay !== null) {
        process.stderr.write(`aviso: gh falhou por rede; confiro se foi criado e tento de novo em ${delay} s (${err.split("\n")[0].slice(0, 160)})\n`);
        sleepSync(delay);
      }
      const found = lookup();
      if (found) {
        process.stderr.write(`aviso: ${found.html_url} já existia depois do erro de rede; reaproveitado (confira assignee e labels)\n`);
        return found;
      }
      // Última tentativa: o erro sai com a dica, para quem repetir à mão conferir antes.
      if (delay === null) throw new Error(`${fail().message}\nconfira se foi criado antes de repetir`);
    }
  };

  /** Escrita REST (POST, PATCH, PUT, DELETE) com corpo JSON pela entrada; devolve a resposta (ou null). */
  const api = (method, path, payload) => {
    const out = gh(["api", "-X", method, path, ...(payload === undefined ? [] : ["--input", "-"])], payload === undefined ? {} : { input: JSON.stringify(payload) });
    return out ? JSON.parse(out) : null;
  };
  const [owner] = ctx.repo.split("/");
  let me;
  const whoami = () => (me ??= ghRead(["api", "user"])?.login);
  /** "@me" vira o login; a REST não conhece o atalho do gh. */
  const login = (u) => (u === "@me" ? whoami() : u);
  /** Itens de uma listagem REST, página a página (o --paginate do gh concatena os arrays), até `limit`. */
  const listAll = (path, { limit = Infinity, key, keep = () => true } = {}) => {
    const out = [];
    for (let page = 1; out.length < limit; page++) {
      const d = ghRead(["api", `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`]);
      const chunk = (key ? d?.[key] : d) ?? [];
      out.push(...chunk.filter(keep));
      if (chunk.length < 100) break;
    }
    return out.slice(0, limit);
  };
  const headRef = (branch) => (branch.includes(":") ? branch : `${owner}:${branch}`);
  const prOf = (d) => ({
    number: d.number,
    url: d.html_url,
    state: d.merged_at ? "merged" : d.state, // open | closed | merged
    head: d.head?.ref,
    base: d.base?.ref,
    headSha: d.head?.sha,
    mergeable: d.mergeable ?? null, // null: o GitHub ainda calcula
    draft: Boolean(d.draft),
    title: d.title,
    body: d.body ?? "",
    // A REST traz o merge de teste em PR aberto; só o PR mesclado tem merge commit.
    mergeCommit: d.merged_at ? (d.merge_commit_sha ?? null) : null,
  });
  /** Comentário em issue ou PR (no GitHub, o PR é uma issue). */
  const comment = (n, body) => api("POST", `repos/${ctx.repo}/issues/${n}/comments`, { body });
  /** Commit cujos checks valem: a cabeça do PR `n` ou, com `{ ref }`, o commit de uma branch, tag ou SHA. */
  const headSha = (n) =>
    typeof n === "object" && n?.ref ? ghRead(["api", `repos/${ctx.repo}/commits/${n.ref.split("/").map(encodeURIComponent).join("/")}`])?.sha : ghRead(["api", `repos/${ctx.repo}/pulls/${n}`])?.head?.sha;
  /** Runs do Actions do commit: nome do workflow, estado e conclusão. */
  const workflowRuns = (sha) => listAll(`repos/${ctx.repo}/actions/runs?head_sha=${sha}`, { key: "workflow_runs" });

  const runCache = new Map();
  let ciPolls = 0;

  return {
    name: "github",
    cli: "gh",

    whoami,

    repoInfo() {
      const d = ghRead(["api", `repos/${ctx.repo}`]);
      // delete_branch_on_merge só vem para quem administra o repo: ausente = null (não se sabe).
      return { fullName: d.full_name, defaultBranch: d.default_branch, url: d.html_url, deleteBranchOnMerge: typeof d.delete_branch_on_merge === "boolean" ? d.delete_branch_on_merge : null };
    },

    /** assignee: login, "@me" (padrão) ou null (sem assignee: issue em outro repo). */
    issueCreate({ title, body, assignee, labels = [] }) {
      const payload = { title, body: body ?? "", ...(assignee === null ? {} : { assignees: [login(assignee ?? "@me")] }), ...(labels.length ? { labels } : {}) };
      // Lista REST (não a busca, que demora a indexar): issue aberta minha, com o mesmo título e corpo,
      // criada desde a primeira tentativa (1 min de folga para o relógio).
      const since = Date.now() - 60 * 1000;
      const d = ghCreate(`repos/${ctx.repo}/issues`, payload, () =>
        (ghRead(["api", `repos/${ctx.repo}/issues?state=open&sort=created&direction=desc&per_page=20`]) ?? []).find(
          (i) => !i.pull_request && i.user?.login === whoami() && i.title === title && (i.body ?? "").trim() === (body ?? "").trim() && Date.parse(i.created_at) >= since,
        ),
      );
      // A REST descarta em silêncio o assignee sem acesso (o gh falhava): avisa.
      const want = payload.assignees?.[0];
      if (want && Array.isArray(d.assignees) && !d.assignees.some((a) => a?.login?.toLowerCase() === want.toLowerCase())) {
        process.stderr.write(`aviso: #${d.number} criada sem o assignee ${want} (sem acesso ao repo?)\n`);
      }
      return { number: d.number ?? Number(d.html_url.split("/").pop()), url: d.html_url };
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
        const list = listAll(`repos/${ctx.repo}/issues/${n}/comments`);
        issue.comments = list.map((c) => ({ author: c.user?.login ?? null, createdAt: c.created_at, body: c.body ?? "" }));
      }
      return issue;
    },

    /** search: filtro no cliente por título ou corpo (a busca do GitHub demora a indexar). */
    issueList({ state = "open", label, assignee, search, limit = 50 } = {}) {
      let path = `repos/${ctx.repo}/issues?state=${encodeURIComponent(state)}`;
      if (label) path += `&labels=${encodeURIComponent(label)}`;
      if (assignee) path += `&assignee=${encodeURIComponent(login(assignee))}`;
      // A listagem de issues da REST traz os PRs junto.
      const q = search ? String(search).toLowerCase() : null;
      const hit = (i) => !q || `${i.title ?? ""}\n${i.body ?? ""}`.toLowerCase().includes(q);
      return listAll(path, { limit, keep: (i) => !i.pull_request && hit(i) }).map((i) => ({
        number: i.number,
        title: i.title,
        state: i.state,
        labels: (i.labels ?? []).map((l) => (typeof l === "string" ? l : l.name)),
        author: i.user?.login ?? null,
        url: i.html_url,
      }));
    },

    /** Troca título e/ou corpo (o que vier). */
    issueEdit(n, fields) {
      api("PATCH", `repos/${ctx.repo}/issues/${n}`, fields);
    },

    /** reason: completed (padrão) | not-planned. */
    issueClose(n, { comment: text, reason = "completed" } = {}) {
      const REASONS = { completed: "completed", "not-planned": "not_planned" };
      if (!REASONS[reason]) throw new Error(`--reason inválido: ${reason} (use completed ou not-planned)`);
      if (text) comment(n, text);
      api("PATCH", `repos/${ctx.repo}/issues/${n}`, { state: "closed", state_reason: REASONS[reason] });
    },

    /** Reabre e, com texto, comenta depois (o comentário explica a reabertura). */
    issueReopen(n, { comment: text } = {}) {
      api("PATCH", `repos/${ctx.repo}/issues/${n}`, { state: "open", state_reason: "reopened" });
      if (!text) return;
      try {
        comment(n, text);
      } catch (e) {
        throw new Error(`#${n} reaberta, mas o comentário falhou (publique com forge issue comment): ${e.message}`);
      }
    },

    prCreate({ title, body, base, head, assignee, draft }) {
      const branch = head ?? run("git", ["branch", "--show-current"], { cwd: ctx.root }).stdout.trim();
      if (!branch) throw new Error("branch atual indefinida (HEAD destacado): use --head");
      const payload = { title, body: body ?? "", base, head: branch, ...(draft ? { draft: true } : {}) };
      const { html_url: url } = ghCreate(`repos/${ctx.repo}/pulls`, payload, () =>
        ghRead(["api", `repos/${ctx.repo}/pulls?head=${encodeURIComponent(headRef(branch))}&base=${encodeURIComponent(base)}&state=open&per_page=1`])?.[0],
      );
      const number = Number(url.split("/").pop());
      // O PR já existe: falha no assignee só avisa, para quem repetir não abrir outro.
      try {
        api("POST", `repos/${ctx.repo}/issues/${number}/assignees`, { assignees: [login(assignee ?? "@me")] });
      } catch (e) {
        process.stderr.write(`aviso: assignee do PR #${number}: ${e.message.split("\n")[0].slice(0, 160)}\n`);
      }
      return { number, url };
    },

    /** PR pelo número (`12`, `#12`, URL do PR) ou pela branch (o aberto, senão o mais recente; fork não entra). */
    prView(ref) {
      const num = String(ref).match(/^#?(\d+)$|\/pull\/(\d+)/);
      if (num) return prOf(ghRead(["api", `repos/${ctx.repo}/pulls/${num[1] ?? num[2]}`]));
      const list = ghRead(["api", `repos/${ctx.repo}/pulls?head=${encodeURIComponent(headRef(String(ref)))}&state=all&per_page=10`]) ?? [];
      const hit = list.find((p) => p.state === "open") ?? list[0];
      if (!hit) throw new Error(`nenhum PR para a branch ${ref}`);
      return this.prView(hit.number);
    },

    prFind(branch) {
      const list = ghRead(["api", `repos/${ctx.repo}/pulls?head=${encodeURIComponent(headRef(branch))}&state=open&per_page=1`]) ?? [];
      return list.length ? this.prView(list[0].number) : null;
    },

    prList({ author, state = "open", base, limit = 50 } = {}) {
      let path = `repos/${ctx.repo}/pulls?state=${encodeURIComponent(state)}`;
      if (base) path += `&base=${encodeURIComponent(base)}`;
      const who = author ? login(author) : null;
      return listAll(path, { limit, keep: (p) => !who || p.user?.login === who }).map((p) => ({
        number: p.number,
        title: p.title,
        head: p.head?.ref,
        base: p.base?.ref,
        author: p.user?.login,
        url: p.html_url,
        draft: Boolean(p.draft),
      }));
    },

    prClose(n, { comment: text } = {}) {
      if (text) comment(n, text);
      api("PATCH", `repos/${ctx.repo}/pulls/${n}`, { state: "closed" });
    },

    /** Mescla e, com deleteBranch, apaga a branch remota. Devolve { deleted, reason } (reason: por que ficou). */
    prMerge(n, { method = "merge", deleteBranch = true } = {}) {
      if (!["merge", "squash", "rebase"].includes(method)) throw new Error(`--method inválido: ${method} (use merge, squash ou rebase)`);
      const pr = deleteBranch ? ghRead(["api", `repos/${ctx.repo}/pulls/${n}`]) : null;
      api("PUT", `repos/${ctx.repo}/pulls/${n}/merge`, { merge_method: method });
      if (!pr) return { deleted: false, reason: "mantida a pedido" };
      // Branch de fork não é nossa; a que o GitHub já apagou (auto-delete) responde 422 e conta como apagada.
      if (pr.head?.repo?.full_name?.toLowerCase() !== ctx.repo.toLowerCase()) return { deleted: false, reason: "branch de fork" };
      const r = run("gh", ["api", "-X", "DELETE", `repos/${ctx.repo}/git/refs/heads/${pr.head.ref.split("/").map(encodeURIComponent).join("/")}`], { cwd: ctx.root });
      const err = r.stderr.trim() || r.stdout.trim();
      if (r.code === 0 || /HTTP 422|Reference does not exist/i.test(err)) return { deleted: true };
      return { deleted: false, reason: `a remoção falhou: ${err.split("\n")[0].slice(0, 160) || `gh saiu com ${r.code}`}` };
    },

    issueComment(n, body) {
      comment(n, body);
    },

    prComment(n, body) {
      comment(n, body);
    },

    prEditBody(n, body) {
      // gh pr edit falha em repos com Projects clássico; a API REST funciona sempre.
      gh(["api", "-X", "PATCH", `repos/${ctx.repo}/pulls/${n}`, "-F", "body=@-"], { input: body });
    },

    /**
     * Checks do PR, normalizados: { name, status, url, runId }. Só REST (sem o statusCheckRollup do
     * GraphQL): check runs e status do commit de cabeça, mais os runs do Actions desse commit, que dão
     * o nome do workflow e a conclusão do run.
     */
    ciStatus(n) {
      const sha = headSha(n);
      if (!sha) return [];
      const raw = listAll(`repos/${ctx.repo}/commits/${sha}/check-runs`, { key: "check_runs" });
      const runIdOf = (c) => (c.details_url ?? c.html_url ?? "").match(/\/runs\/(\d+)/)?.[1] ?? null;
      // Os runs só são relidos com run novo (nome do workflow) ou, a cada 4 consultas, com job pendente
      // (run já concluído): poupa uma chamada por volta do `ci wait`.
      ciPolls++;
      const unseen = raw.some((c) => runIdOf(c) && !runCache.has(runIdOf(c)));
      const pending = raw.some((c) => runIdOf(c) && String(c.status).toLowerCase() !== "completed");
      // Sem job do Actions ainda: relê os runs, que existem (queued) antes de o job aparecer (#218).
      const noJobs = !raw.some((c) => runIdOf(c));
      if (runCache.sha !== sha || unseen || noJobs || (pending && ciPolls % 4 === 1)) {
        try {
          if (runCache.sha !== sha) runCache.clear();
          runCache.sha = sha;
          for (const r of workflowRuns(sha)) runCache.set(String(r.id), r);
        } catch (e) {
          // Sem os runs, os checks saem sem o nome do workflow, sem derrubar o status do PR.
          process.stderr.write(`aviso: runs do commit ${sha.slice(0, 7)}: ${e.message.split("\n")[0].slice(0, 160)}\n`);
        }
      }
      const checks = raw.map((c) => {
        const url = c.details_url ?? c.html_url ?? null;
        const runId = runIdOf(c);
        const wf = runId ? runCache.get(runId) : null;
        const conclusion = String(c.conclusion ?? "").toUpperCase();
        let status = checkRunStatus(String(c.status ?? "").toUpperCase(), conclusion);
        // Job que segue queued/in_progress num run já concluído (cancelado, runner que nunca veio)
        // deixaria o wait pendente até o timeout: vale a conclusão do run.
        if (status === "pending" && String(wf?.status).toLowerCase() === "completed") status = checkRunStatus("COMPLETED", String(wf.conclusion).toUpperCase());
        return {
          name: wf?.name ? `${wf.name} / ${c.name}` : c.name,
          status,
          url,
          runId,
          ...(wf?.path ? { workflow: wf.path.split("/").pop() } : {}),
          ...(conclusion === "STARTUP_FAILURE" ? { cause: "startup_failure" } : {}),
        };
      });
      // Nenhum job do Actions ainda, mas run disparado (fila longa, Actions instável): conta como CI
      // pendente, para o `ci wait` não concluir "nenhuma CI" com só os checks externos prontos (#218).
      // Só nesse caso: com algum job, os checks dele já dizem o estado, e o cache (relido toda volta
      // aqui, pelo noJobs) não fica com run velho segurando o wait.
      for (const [id, r] of noJobs ? runCache : []) {
        if (String(r.status ?? "").toLowerCase() === "completed") continue;
        checks.push({ name: `${r.name ?? "workflow"} (${String(r.status ?? "queued").toLowerCase()})`, status: "pending", url: r.html_url ?? null, runId: id, ...(r.path ? { workflow: r.path.split("/").pop() } : {}) });
      }
      // Status externos (API de status antiga): o combinado já traz só o último de cada contexto.
      const combined = ghRead(["api", `repos/${ctx.repo}/commits/${sha}/status?per_page=100`]);
      for (const st of combined?.statuses ?? []) {
        checks.push({ name: st.context, status: contextStatus(String(st.state).toUpperCase()), url: st.target_url ?? null, runId: st.target_url?.match(/\/runs\/(\d+)/)?.[1] ?? null });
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
        const sha = headSha(n);
        for (const r of sha ? workflowRuns(sha) : []) {
          const runId = String(r.id);
          if (r.conclusion !== "startup_failure" || checks.some((c) => c.runId === runId)) continue;
          checks.push({ name: r.name, status: "failure", url: r.html_url ?? null, runId, ...(r.path ? { workflow: r.path.split("/").pop() } : {}), cause: "startup_failure" });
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
    /** Release de uma tag: null se não existe. */
    releaseView(tag) {
      let d;
      try {
        d = ghRead(["api", `repos/${ctx.repo}/releases/tags/${encodeURIComponent(tag)}`]);
      } catch (e) {
        if (/HTTP 404|Not Found/i.test(e.message)) return null;
        throw e;
      }
      return {
        tag: d.tag_name,
        name: d.name ?? null,
        url: d.html_url,
        draft: Boolean(d.draft),
        prerelease: Boolean(d.prerelease),
        publishedAt: d.published_at ?? null,
        commit: d.target_commitish ?? null,
        assets: (d.assets ?? []).map((x) => x.name),
      };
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
      if (!b) return { ok: false, skipped: true, hint: "sem board configurado em .harness/config.json" };
      // Projects v2 só existe no GraphQL: sem ele (sessões na nuvem), o board fica de fora com aviso.
      const r = run("gh", ["project", "item-add", String(b.number), "--owner", b.owner, "--url", url], { cwd: ctx.root });
      if (r.code === 0) return { ok: true };
      const err = r.stderr.trim() || r.stdout.trim() || `gh saiu com ${r.code}`;
      if (NO_GRAPHQL.test(err)) return { ok: false, skipped: true, hint: `board pulado: o GitHub Projects pede GraphQL, indisponível aqui (${err.split("\n")[0].slice(0, 160)})` };
      return { ok: false, hint: err };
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
      // Exclusão barrada: regra `deletion` do ruleset (Restrict deletions) ou proteção clássica sem allow_deletions.
      let blocksDeletion = types.includes("deletion");
      if (!blocksDeletion && classic.stdout.trim() === "true") {
        const del = run("gh", ["api", `repos/${ctx.repo}/branches/${encodeURIComponent(branch)}/protection`, "--jq", ".allow_deletions.enabled"], { cwd: ctx.root });
        blocksDeletion = del.code === 0 && del.stdout.trim() === "false";
      }
      return { state: isProtected ? "protected" : "unprotected", rules: types, blocksDeletion };
    },

    /** Liga a issue `n` como sub-issue de `parent` (API REST de sub-issues; pede o id, não o número). */
    issueLinkParent(parent, n) {
      // A leitura do id repete em erro de rede (ghRead); o POST não, para não duplicar o efeito.
      let d;
      try {
        d = ghRead(["api", `repos/${ctx.repo}/issues/${n}`]);
      } catch (e) {
        return { ok: false, hint: e.message };
      }
      const id = d?.id;
      if (!id) return { ok: false, hint: `não foi possível obter o id da issue #${n}` };
      // Já é sub-issue desse pai (nova tentativa): nada a fazer.
      if (String(d.parent_issue_url ?? "").toLowerCase().endsWith(`/repos/${ctx.repo}/issues/${parent}`.toLowerCase())) return { ok: true, already: true };
      const r = run("gh", ["api", "-X", "POST", `repos/${ctx.repo}/issues/${parent}/sub_issues`, "-F", `sub_issue_id=${id}`], { cwd: ctx.root });
      return r.code === 0 ? { ok: true } : { ok: false, hint: r.stderr.trim() || r.stdout.trim() || `gh saiu com ${r.code}` };
    },

    /** Liga a branch à issue (aparece em "Development" no GitHub). */
    branchFromIssue(n, branch, base) {
      // Só existe no GraphQL: sem ele, a branch fica só no git (o PR com "Closes #N" faz a ligação).
      const r = run("gh", ["issue", "develop", String(n), ...R, "--name", branch, "--base", base], { cwd: ctx.root });
      if (r.code === 0) return { ok: true };
      const err = r.stderr.trim() || r.stdout.trim();
      return { ok: false, hint: NO_GRAPHQL.test(err) ? `sem GraphQL aqui; a branch segue só no git (${err.split("\n")[0].slice(0, 160)})` : err };
    },
  };
}

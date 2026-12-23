#!/usr/bin/env node
// forge — interface única para o GitHub (gh). Os commands do harness nunca chamam gh direto.
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { loadContext } from "./lib/config.mjs";
import { finish, latestTag, prChecks, releaseSha, releaseWorkflow, skipNote, start, syncState } from "./lib/flow.mjs";
import { CAUSES, closingRefs, getForge, summarize, waitOutcome } from "./lib/forge.mjs";
import { renderResume, resumeState } from "./lib/resume.mjs";
import { harnessRepo } from "./lib/marketplace.mjs";
import { fail, parseArgs, print, readStdin } from "./lib/sh.mjs";

const HELP = `forge — operações de forge (GitHub, via gh api REST) com uma interface estável

  forge info                                   forge, repo canônico, branch padrão, usuário
  forge start N --type T [--worktree] [--hotfix] [--epic E]
                                               confere a issue, busca a base, cria a branch (ou o worktree com
                                               wt new), liga à issue e publica com push -u
  forge resume                                 estado da tarefa para retomar: branch, issue, commits, mudanças,
                                               último gates, progress.json do sdd e o diário da issue
  forge harness-repo [--plugin flow]           repo do harness, lido do marketplace em .claude/settings.json
  forge issue create --title T [--body B | --body-file F|-] [--assignee U] [--parent N] [--label L1,L2]
                                               --parent: liga como sub-issue de N (épico); vínculo
                                               falhou: a issue sai no stdout e o exit é 3
  forge issue view N                           título, estado, autor, labels, corpo e comentários
  forge issue list [--state open|closed|all] [--label L] [--assignee U] [--search T] [--limit 50]
                                               --search: título ou corpo contém T (sem a busca do GitHub)
  forge issue close N [--comment C] [--reason completed|not-planned]
  forge issue reopen N [--comment C]           reabre (ex.: fechada por engano no merge); o comentário vai depois
  forge issue comment N (--body B | --body-file F|-)
  forge issue edit N [--title T] [--body B | --body-file F|-]   troca título e/ou corpo (sem nenhum: exit 2)
  forge issue link N --parent P                liga a issue N como sub-issue de P (já ligada: ok)

  issue create|view|list|comment|edit|link aceitam --repo owner/repo (outro repo, ex.: o do harness). Em outro repo,
  o board e o assignee do projeto não se aplicam (só --assignee explícito) e --parent é um épico de lá.
  forge pr create --title T --base B [--head H] [--body B | --body-file F|-] [--draft] [--skip-checks "motivo"]
                                               recusa sem gates verde no HEAD, com branch fora do remoto ou atrás da
                                               base, título fora de Conventional Commits ou sem "Closes #<issue>";
                                               --skip-checks registra o motivo na descrição
  forge pr view [N|branch]                     padrão: PR aberto da branch atual
  forge pr list [--author U] [--base B] [--state open|closed|all] [--limit 50]
  forge pr close N [--comment C]
  forge pr merge N [--method merge|squash|rebase] [--keep-branch] [--base B]
                                               --base: só mescla se a base do PR for B
  forge pr refs N                              issues que o PR resolve (número da branch + linhas "Closes #N")
  forge pr finish N [--close-body]             depois do merge: volta à base (pull --ff-only), wt rm, branch -d,
                                               fecha as issues pelas regras de source e atualiza o PR de release
  forge pr comment N (--body B | --body-file F|-)
  forge pr edit-body N (--body B | --body-file F|-)
  forge ci status [PR] [--ref R] [--workflow W]  checks normalizados: success|failure|pending|cancelled|skipped
  forge ci wait [PR] [--ref R] [--workflow W] [--interval 15] [--timeout 2400] [--appear 120]
                                               --ref: checks de um commit, branch ou tag (ex.: o merge na main),
                                               não de um PR; --workflow: só os do arquivo (release.yml) ou nome
  forge ci logs RUN_ID [--tail 200]            log só dos jobs que falharam
  forge ci rerun RUN_ID
  forge release watch [SHA | --pr N] [--workflow W] [--timeout 1800] [--appear 300] [--interval 15]
                                               espera o run do workflow de release (padrão: release.yml) no commit de
                                               merge do PR (ou no SHA; padrão: topo da produção) e mostra a última tag
  forge release sync                           integração × produção depois da release: in-sync | behind | diverged,
                                               com a contagem left/right e o PR de sincronização
  forge release view TAG                       release publicada da tag (exit 1 se não existe)
  forge board add URL                          GitHub Projects (GraphQL; sem ele, ignora com aviso)
  forge branch-link ISSUE BRANCH BASE          gh issue develop (GraphQL; sem ele, ignora com aviso)

Todas aceitam --json. Exit 0 = ok; 1 = falha; 2 = uso incorreto; em ci wait, 1 = CI falhou, 3 = sem CI,
4 = só falhas de infraestrutura (cota do Actions, workflow que não iniciou): nada a corrigir na branch.`;

/** Sufixo de um check com falha de infraestrutura. */
const causeNote = (c) => (c.cause ? `  [${CAUSES[c.cause] ?? c.cause}]` : "");

async function body(a) {
  if (a.body !== undefined && a.body !== true) return String(a.body);
  if (a["body-file"] === "-") return await readStdin();
  if (a["body-file"]) return readFileSync(a["body-file"], "utf8");
  return undefined;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const [area, verb, ...rest] = a._;
  if (!area || a.help) return print(HELP);
  const ctx = loadContext();
  const json = Boolean(a.json);
  // Só lê o repo local: precisa funcionar sem gh e sem rede, numa sessão que acabou de assumir a tarefa.
  if (area === "resume") {
    const s = resumeState(ctx);
    return print(json ? s : renderResume(s), json);
  }
  if (area === "harness-repo") {
    if (a.plugin === true) fail("--plugin pede um nome", 2);
    const h = harnessRepo(ctx.root, { plugin: a.plugin ?? "flow" });
    // O forge fala com o host do remote da sessão: marketplace em outro host mandaria a issue a um homônimo.
    const host = ctx.remote.host ?? "github.com";
    if (h.host !== host) fail(`o marketplace ${h.marketplace} está em ${h.host}, mas o remote da sessão é ${host}: o forge não alcança ${h.repo} daqui`);
    delete h.host;
    return print(json ? h : h.repo, json);
  }
  const f = getForge(ctx);
  // --repo só nos verbos que o respeitam: em qualquer outro, agir no repo da sessão seria agir no repo errado.
  if (a.repo !== undefined && !(area === "issue" && ["create", "view", "list", "comment", "edit", "link"].includes(verb))) {
    fail(`--repo não vale em \`forge ${[area, verb].filter(Boolean).join(" ")}\`: só em issue create|view|list|comment|edit|link`, 2);
  }
  // --repo: issue em outro repo (o do harness, para achados). O mesmo repo da sessão segue o fluxo normal.
  const target = () => {
    if (a.repo === undefined) return { f, other: false, repo: ctx.repo };
    if (a.repo === true) fail("--repo pede um valor (owner/repo)", 2);
    const repo = String(a.repo);
    // Segmento "." ou ".." viraria outro caminho na API (repos/../..).
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split("/").some((x) => /^\.+$/.test(x))) fail(`--repo inválido: ${repo} (use owner/repo)`, 2);
    if (repo.toLowerCase() === String(ctx.repo).toLowerCase()) return { f, other: false, repo: ctx.repo };
    return { f: getForge({ ...ctx, repo, config: { ...ctx.config, board: null, assignee: null } }), other: true, repo };
  };
  const labels = () => {
    if (a.label === undefined) return [];
    if (a.label === true) fail("--label pede um valor", 2);
    return String(a.label).split(",").map((x) => x.trim()).filter(Boolean);
  };

  const prRef = (x) => {
    if (x) return x;
    const pr = f.prFind(ctx.branch);
    if (!pr) fail(`nenhum PR aberto para a branch ${ctx.branch}`);
    return pr.number;
  };

  /** Alvo da CI: o PR (número ou o da branch atual) ou, com --ref, um commit, branch ou tag. */
  const ciTarget = (x) => {
    if (a.ref === undefined) return prRef(x);
    if (x) fail("use o número do PR ou --ref, não os dois", 2);
    if (a.ref === true || !String(a.ref).trim()) fail("--ref sem valor", 2);
    return { ref: String(a.ref) };
  };
  /** Checks do alvo; com --workflow, só os desse arquivo (release.yml) ou nome de workflow. */
  if (a.workflow === true || (a.workflow !== undefined && !String(a.workflow).trim())) fail("--workflow sem valor", 2);
  const w = a.workflow === undefined ? null : String(a.workflow);
  const ofWorkflow = (c) => !w || c.workflow === w || c.workflow === `${w}.yml` || c.name === w || c.name.startsWith(`${w} / `);
  const ciChecks = (n) => f.ciStatus(n).filter(ofWorkflow);
  /** Diagnóstico de infraestrutura; o run que não iniciou entra como check e passa pelo mesmo filtro. */
  const ciDiagnose = (n, checks) => {
    f.ciDiagnose(n, checks);
    for (let i = checks.length - 1; i >= 0; i--) if (!ofWorkflow(checks[i])) checks.splice(i, 1);
  };

  const key = ["info", "branch-link", "start"].includes(area) ? area : `${area} ${verb ?? ""}`.trim();
  switch (key) {
    case "info": {
      const info = f.repoInfo();
      return print({ forge: f.name, repo: info.fullName, defaultBranch: info.defaultBranch, url: info.url, deleteBranchOnMerge: info.deleteBranchOnMerge, user: f.whoami(), branch: ctx.branch, pm: ctx.pm.name }, true);
    }
    case "start": {
      if (!a.type || a.type === true) fail("--type é obrigatório (feat, fix, chore…)", 2);
      if (a.epic === true || (a.epic !== undefined && !/^[1-9]\d*$/.test(String(a.epic)))) fail("--epic pede o número do épico", 2);
      const r = start(ctx, f, { issue: verb ?? fail("número da issue", 2), type: a.type, worktree: Boolean(a.worktree), hotfix: Boolean(a.hotfix), epic: a.epic ?? null });
      return print(json ? r : [...r.steps, `branch ${r.branch} (base ${r.base})${r.worktree ? `: continue em ${r.worktree}` : ""}`].join("\n"), json);
    }
    case "issue create": {
      if (!a.title) fail("--title é obrigatório", 2);
      if (a.parent !== undefined && !/^[1-9]\d*$/.test(String(a.parent))) fail(`--parent inválido: ${a.parent}`, 2);
      const t = target();
      // Outro repo: sem o assignee do projeto (nem @me) e sem o board; só o --assignee explícito.
      const assignee = t.other ? (a.assignee ?? null) : (a.assignee ?? ctx.config.assignee ?? undefined);
      const r = t.f.issueCreate({ title: a.title, body: await body(a), assignee, labels: labels() });
      if (!t.other && ctx.config.board) {
        const b = f.boardAdd(r.url);
        if (!b.ok) process.stderr.write(`aviso: board: ${b.hint}\n`);
      }
      // Falha no vínculo: a issue já existe e vai para o stdout (quem repetir não cria outra),
      // mas o comando sai com 3 para o erro não passar despercebido (#193).
      const p = a.parent === undefined ? { ok: true } : t.f.issueLinkParent(a.parent, r.number);
      print(json ? r : `#${r.number} ${r.url}`, json);
      if (!p.ok) {
        const where = t.other ? ` --repo ${t.repo}` : "";
        process.stderr.write(`erro: #${r.number} criada, mas não ligada como sub-issue de ${t.other ? t.repo : ""}#${a.parent}: ${p.hint}\n`);
        process.stderr.write(`para ligar (não recrie a issue): forge issue link ${r.number} --parent ${a.parent}${where}\n`);
        process.exitCode = 3;
      }
      return;
    }
    case "issue link": {
      const n = rest[0];
      if (!n || !/^[1-9]\d*$/.test(n)) fail("número da issue", 2);
      if (a.parent === undefined || !/^[1-9]\d*$/.test(String(a.parent))) fail(`--parent inválido: ${a.parent}`, 2);
      const t = target();
      const p = t.f.issueLinkParent(a.parent, n);
      const ref = `${t.other ? t.repo : ""}#${a.parent}`;
      if (!p.ok) fail(`#${n} não ligada como sub-issue de ${ref}: ${p.hint}`);
      return print(`#${n} ${p.already ? "já era" : "ligada como"} sub-issue de ${ref}`);
    }
    case "issue view":
      return print(target().f.issueView(rest[0] ?? fail("número da issue", 2), { comments: true }), true);
    case "issue list": {
      const limit = Number(a.limit ?? 50);
      if (!Number.isInteger(limit) || limit < 1) fail(`--limit inválido: ${a.limit}`, 2);
      if (a.search === true) fail("--search pede um texto", 2);
      if (a.label === true) fail("--label pede um valor", 2);
      const list = target().f.issueList({ state: a.state ?? "open", label: a.label, assignee: a.assignee, search: a.search, limit });
      return print(json ? list : list.map((i) => `#${i.number} ${i.title}${i.labels.length ? ` [${i.labels.join(", ")}]` : ""}`).join("\n") || "nenhuma issue", json);
    }
    case "issue comment":
      const t = target();
      t.f.issueComment(rest[0] ?? fail("número da issue", 2), (await body(a)) ?? fail("--body ou --body-file", 2));
      return print(`comentário em ${t.other ? t.repo : ""}#${rest[0]}`);
    case "issue edit": {
      const n = rest[0];
      if (!n || !/^[1-9]\d*$/.test(n)) fail("número da issue", 2);
      if (a.title === true || (a.title !== undefined && !String(a.title).trim())) fail("--title pede um texto", 2);
      if (a.body === true || a["body-file"] === true) fail("--body e --body-file pedem um valor", 2);
      const text = await body(a);
      // Edit sobrescreve: corpo vazio (pipe que falhou, arquivo vazio) apagaria a issue sem aviso.
      if (text !== undefined && !text.trim()) fail("corpo vazio: nada foi alterado (edit troca o corpo inteiro)", 2);
      if (a.title === undefined && text === undefined) fail("nada para editar: use --title, --body ou --body-file", 2);
      const t = target();
      t.f.issueEdit(n, { ...(a.title !== undefined && { title: String(a.title).trim() }), ...(text !== undefined && { body: text }) });
      return print(`${t.other ? t.repo : ""}#${n} editada (${[a.title !== undefined && "título", text !== undefined && "corpo"].filter(Boolean).join(" e ")})`);
    }
    case "issue close":
      if (a.comment === true) fail("--comment pede um texto", 2);
      f.issueClose(rest[0] ?? fail("número da issue", 2), { comment: a.comment, reason: a.reason });
      return print(`#${rest[0]} fechada${a.reason === "not-planned" ? " (não planejada)" : ""}`);
    case "issue reopen":
      if (a.comment === true) fail("--comment pede um texto", 2);
      f.issueReopen(rest[0] ?? fail("número da issue", 2), { comment: a.comment });
      return print(`#${rest[0]} reaberta`);
    case "pr create": {
      if (!a.title || !a.base) fail("--title e --base são obrigatórios", 2);
      if (a["skip-checks"] === true) fail("--skip-checks pede o motivo, que vai para a descrição do PR", 2);
      let text = await body(a);
      // Pré-checagem só para o PR da branch atual (o de sincronização de release usa --head de outra branch).
      if (!a.head || a.head === ctx.branch) {
        const problems = prChecks(ctx, { title: a.title, base: a.base, body: text ?? "" });
        if (problems.length && !a["skip-checks"]) fail(`PR não criado:\n${problems.map((p) => `  - ${p}`).join("\n")}\n(com motivo real: --skip-checks "motivo", registrado na descrição)`);
        if (problems.length) text = `${text ?? ""}${skipNote(a["skip-checks"], problems)}`;
      }
      const r = f.prCreate({ title: a.title, base: a.base, head: a.head, body: text, draft: Boolean(a.draft), assignee: a.assignee ?? ctx.config.assignee ?? undefined });
      if (ctx.config.board) {
        const b = f.boardAdd(r.url);
        if (!b.ok) process.stderr.write(`aviso: board: ${b.hint}\n`);
      }
      return print(json ? r : `#${r.number} ${r.url}`, json);
    }
    case "pr view": {
      const pr = rest[0] ? f.prView(rest[0]) : f.prFind(ctx.branch);
      if (!pr) fail(`nenhum PR aberto para a branch ${ctx.branch}`, 1);
      return print(pr, true);
    }
    case "pr merge": {
      const n = rest[0] ?? fail("número do PR", 2);
      const pr = f.prView(n);
      if (pr.state !== "open") fail(`PR #${n} está ${pr.state}`);
      if (pr.mergeable === false) fail(`PR #${n} tem conflito com ${pr.base}`);
      // --base: o merge só vale para essa base (o guard libera sub-PR de epic sem OK confiando nisto).
      if (a.base === true || process.argv.filter((x) => x === "--base" || x.startsWith("--base=")).length > 1) fail("--base pede um único valor", 2);
      if (a.base !== undefined && pr.base !== String(a.base)) fail(`PR #${n} tem base ${pr.base}, não ${a.base}: nada mesclado`);
      const keep = Boolean(a["keep-branch"]) || [ctx.config.branches.integration, ctx.config.branches.production].includes(pr.head);
      const res = f.prMerge(n, { method: a.method ?? "merge", deleteBranch: !keep });
      // O texto diz o que aconteceu: o merge saiu (exit 0) mesmo que a branch remota tenha ficado.
      if (keep) return print(`PR #${n} mesclado em ${pr.base} (branch de origem mantida)`);
      return print(`PR #${n} mesclado em ${pr.base}${res.deleted ? " e branch remota apagada" : `; branch remota ${pr.head} mantida (${res.reason})`}`);
    }
    case "pr finish": {
      const r = finish(ctx, f, rest[0] ?? fail("número do PR", 2), { closeBody: Boolean(a["close-body"]), defaultBranch: f.repoInfo().defaultBranch });
      if (json) return print(r, true);
      const lines = [...r.steps, r.closed.length ? `issues fechadas: ${r.closed.map((x) => `#${x}`).join(", ")}` : "nenhuma issue fechada aqui"];
      for (const p of r.pending) lines.push(`pendente: #${p.number} (${p.reason})`);
      if (r.release) lines.push(`PR de release #${r.release} atualizado`);
      return print(lines.join("\n"));
    }
    case "pr refs": {
      const pr = f.prView(rest[0] ?? prRef());
      const refs = closingRefs(pr);
      const out = refs.map((r) => {
        try {
          const i = f.issueView(r.number);
          return { ...r, state: i.state, isPr: i.isPr, title: i.title };
        } catch {
          return { ...r, state: "desconhecido" };
        }
      });
      return print({ pr: pr.number, base: pr.base, refs: out }, true);
    }
    case "pr list": {
      const list = f.prList({ author: a.author, base: a.base, state: a.state ?? "open", limit: Number(a.limit ?? 50) });
      return print(json ? list : list.map((p) => `#${p.number}\t${p.head} → ${p.base}\t${p.author}\t${p.title}`).join("\n") || "nenhum PR", json);
    }
    case "pr close":
      f.prClose(rest[0] ?? fail("número do PR", 2), { comment: a.comment });
      return print(`PR #${rest[0]} fechado`);
    case "pr comment":
      f.prComment(prRef(rest[0]), (await body(a)) ?? fail("--body ou --body-file", 2));
      return print("comentário publicado");
    case "pr edit-body":
      f.prEditBody(prRef(rest[0]), (await body(a)) ?? fail("--body ou --body-file", 2));
      return print("descrição atualizada");
    case "ci status": {
      const n = ciTarget(rest[0]);
      const checks = ciChecks(n);
      if (["failure", "none"].includes(summarize(checks).state)) ciDiagnose(n, checks);
      const s = summarize(checks);
      if (json) return print({ ...s, checks }, true);
      return print([`estado: ${s.state}`, ...checks.map((c) => `  ${c.status.padEnd(9)} ${c.name}${c.runId ? `  (run ${c.runId})` : ""}${causeNote(c)}`)].join("\n"));
    }
    case "ci wait": {
      const n = ciTarget(rest[0]);
      const interval = Number(a.interval ?? 15) * 1000;
      const deadline = Date.now() + Number(a.timeout ?? 2400) * 1000;
      const appearBy = Date.now() + Number(a.appear ?? 120) * 1000;
      let last = "";
      for (;;) {
        const checks = ciChecks(n);
        const s = summarize(checks);
        const line = `${new Date().toISOString().slice(11, 19)} ${s.state} ${JSON.stringify(s.counts)}`;
        if (line.slice(9) !== last) process.stderr.write(line + "\n");
        last = line.slice(9);
        const appearExpired = Date.now() > appearBy;
        let out = waitOutcome(checks, { appearExpired });
        // Fim com falha ou sem CI: procura causa de infraestrutura (cota, workflow que não iniciou).
        if (out && out.exit !== 0) {
          ciDiagnose(n, checks);
          out = waitOutcome(checks, { appearExpired });
        }
        if (out?.state === "none") {
          const ext = out.external.length ? `; só checks externos: ${out.external.join(", ")}` : "";
          print(json ? { state: "none", checks } : `nenhuma CI disparada (paths-ignore, [skip ci] ou workflow ausente)${ext}`, json);
          process.exit(3);
        }
        if (out) {
          const fs = summarize(checks);
          const head = out.infra ? `CI: ${fs.state} (infraestrutura, não a branch)` : `CI: ${fs.state}`;
          print(json ? { ...fs, ...(out.infra ? { infra: true } : {}), checks } : [head, ...checks.filter((c) => c.status !== "success").map((c) => `  ${c.status} ${c.name} run=${c.runId ?? "-"} ${c.url ?? ""}${causeNote(c)}`)].join("\n"), json);
          process.exit(out.exit);
        }
        if (Date.now() > deadline) fail("timeout esperando a CI");
        await sleep(interval);
      }
    }
    case "release view": {
      const r = f.releaseView(rest[0] ?? fail("TAG", 2));
      if (!r) fail(`nenhuma release da tag ${rest[0]}`);
      if (json) return print(r, true);
      return print([`${r.tag}${r.name && r.name !== r.tag ? ` — ${r.name}` : ""}${r.draft ? " (rascunho)" : ""}${r.prerelease ? " (pré-release)" : ""}`, `  publicada: ${r.publishedAt ?? "-"}`, `  ${r.url}`, ...(r.assets.length ? [`  assets: ${r.assets.join(", ")}`] : [])].join("\n"));
    }
    case "ci logs":
      return print(f.ciLogs(rest[0] ?? fail("RUN_ID", 2), { tail: Number(a.tail ?? 200) }));
    case "ci rerun": {
      const r = f.ciRerun(rest[0] ?? fail("RUN_ID", 2));
      if (!r.ok) fail(r.hint);
      return print("rerun solicitado");
    }
    case "release watch": {
      const workflow = releaseWorkflow(ctx, a.workflow) ?? fail("sem .github/workflows/release.yml: informe --workflow <arquivo>", 2);
      if (a.pr === true) fail("--pr pede o número do PR", 2);
      const merged = a.pr ? f.prView(a.pr).mergeCommit ?? fail(`PR #${a.pr} sem commit de merge (ainda não mesclado?)`) : null;
      const sha = releaseSha(ctx, merged ?? rest[0]);
      const production = ctx.config.branches.production;
      const secs = (k, dflt) => {
        const v = Number(a[k] ?? dflt);
        if (!Number.isFinite(v) || v < 0) fail(`--${k} pede segundos (número ≥ 0): ${a[k]}`, 2);
        return v;
      };
      const [timeout, appear, interval] = [secs("timeout", 1800), secs("appear", 300), secs("interval", 15)];
      const deadline = Date.now() + timeout * 1000;
      const appearBy = Date.now() + appear * 1000;
      let last = "";
      for (;;) {
        const run = f.runList({ workflow, branch: production }).find((r) => r.sha === sha);
        const line = run ? `${run.status} run ${run.id}` : `aguardando o run de ${workflow} para ${sha.slice(0, 7)}`;
        if (line !== last) process.stderr.write(`${new Date().toISOString().slice(11, 19)} ${line}\n`);
        last = line;
        if (!run && Date.now() > appearBy) {
          print(json ? { state: "none", workflow, sha } : `nenhum run de ${workflow} para ${sha.slice(0, 7)} em ${production} (paths-ignore, [skip ci] ou workflow ausente)`, json);
          process.exit(3);
        }
        if (run && !["pending"].includes(run.status)) {
          const tag = run.status === "success" ? latestTag(ctx) : null;
          print(json ? { state: run.status, workflow, sha, run: run.id, url: run.url, tag } : run.status === "success" ? `release ok: ${workflow} run ${run.id}${tag ? `, última tag ${tag}` : ""}` : `release ${run.status}: forge ci logs ${run.id} (${run.url})`, json);
          process.exit(run.status === "success" ? 0 : 1);
        }
        if (Date.now() > deadline) fail("timeout esperando o release");
        await sleep(interval * 1000);
      }
    }
    case "release sync": {
      const s = syncState(ctx, f);
      print(json ? s : `${s.state}: ${s.left} ${s.right} (${s.integration}...${s.production}) — ${s.hint}${s.pr ? `\nPR de sincronização: #${s.pr.number} ${s.pr.url ?? ""}` : ""}`, json);
      process.exit(s.state === "in-sync" ? 0 : 1);
    }
    case "board add": {
      const r = f.boardAdd(rest[0] ?? fail("URL", 2));
      if (!r.ok && !r.skipped) fail(`board: ${r.hint}`);
      return print(r.ok ? "adicionado ao board" : `ignorado: ${r.hint}`);
    }
    case "branch-link": {
      const [issue, branch, base] = [verb, ...rest];
      if (!issue || !branch || !base) fail("uso: forge branch-link ISSUE BRANCH BASE", 2);
      const r = f.branchFromIssue(issue, branch, base);
      return print(r.ok ? `branch ${branch} ligada à #${issue}` : `ignorado: ${r.hint}`);
    }
    default:
      fail(`subcomando desconhecido: ${a._.join(" ")}\n\n${HELP}`, 2);
  }
}

main().catch((e) => fail(e.message));

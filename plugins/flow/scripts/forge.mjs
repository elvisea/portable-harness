#!/usr/bin/env node
// forge — interface única para o GitHub (gh). Os commands do harness nunca chamam gh direto.
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { loadContext } from "./lib/config.mjs";
import { finish, latestTag, prChecks, releaseSha, releaseWorkflow, skipNote, start, syncState } from "./lib/flow.mjs";
import { CAUSES, closingRefs, getForge, summarize, waitOutcome } from "./lib/forge.mjs";
import { renderResume, resumeState } from "./lib/resume.mjs";
import { fail, parseArgs, print, readStdin } from "./lib/sh.mjs";

const HELP = `forge — operações de forge (GitHub, via gh) com uma interface estável

  forge info                                   forge, repo canônico, branch padrão, usuário
  forge start N --type T [--worktree] [--hotfix] [--epic E]
                                               confere a issue, busca a base, cria a branch (ou o worktree com
                                               wt new), liga à issue e publica com push -u
  forge resume                                 estado da tarefa para retomar: branch, issue, commits, mudanças,
                                               último gates, progress.json do sdd e o diário da issue
  forge issue create --title T [--body B | --body-file F|-] [--assignee U] [--parent N]
                                               --parent: liga como sub-issue de N (épico)
  forge issue view N                           título, estado, autor, labels, corpo e comentários
  forge issue list [--state open|closed|all] [--label L] [--assignee U] [--limit 50]
  forge issue close N [--comment C] [--reason completed|not-planned]
  forge issue comment N (--body B | --body-file F|-)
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
  forge ci status [PR]                         checks normalizados: success|failure|pending|cancelled|skipped
  forge ci wait [PR] [--interval 15] [--timeout 2400] [--appear 120]
  forge ci logs RUN_ID [--tail 200]            log só dos jobs que falharam
  forge ci rerun RUN_ID
  forge release watch [SHA | --pr N] [--workflow W] [--timeout 1800] [--appear 300] [--interval 15]
                                               espera o run do workflow de release (padrão: release.yml) no commit de
                                               merge do PR (ou no SHA; padrão: topo da produção) e mostra a última tag
  forge release sync                           integração × produção depois da release: in-sync | behind | diverged,
                                               com a contagem left/right e o PR de sincronização
  forge board add URL                          GitHub Projects
  forge branch-link ISSUE BRANCH BASE          gh issue develop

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
  const f = getForge(ctx);

  const prRef = (x) => {
    if (x) return x;
    const pr = f.prFind(ctx.branch);
    if (!pr) fail(`nenhum PR aberto para a branch ${ctx.branch}`);
    return pr.number;
  };

  const key = ["info", "branch-link", "start"].includes(area) ? area : `${area} ${verb ?? ""}`.trim();
  switch (key) {
    case "info": {
      const info = f.repoInfo();
      return print({ forge: f.name, repo: info.fullName, defaultBranch: info.defaultBranch, url: info.url, user: f.whoami(), branch: ctx.branch, pm: ctx.pm.name }, true);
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
      const r = f.issueCreate({ title: a.title, body: await body(a), assignee: a.assignee ?? ctx.config.assignee ?? undefined });
      if (ctx.config.board) {
        const b = f.boardAdd(r.url);
        if (!b.ok) process.stderr.write(`aviso: board: ${b.hint}\n`);
      }
      // A issue já existe: falha no vínculo só avisa, para quem repetir não criar outra.
      if (a.parent !== undefined) {
        const p = f.issueLinkParent(a.parent, r.number);
        if (!p.ok) process.stderr.write(`aviso: sub-issue de #${a.parent} não ligada: ${p.hint}\n`);
      }
      return print(json ? r : `#${r.number} ${r.url}`, json);
    }
    case "issue view":
      return print(f.issueView(rest[0] ?? fail("número da issue", 2), { comments: true }), true);
    case "issue list": {
      const limit = Number(a.limit ?? 50);
      if (!Number.isInteger(limit) || limit < 1) fail(`--limit inválido: ${a.limit}`, 2);
      const list = f.issueList({ state: a.state ?? "open", label: a.label, assignee: a.assignee, limit });
      return print(json ? list : list.map((i) => `#${i.number} ${i.title}${i.labels.length ? ` [${i.labels.join(", ")}]` : ""}`).join("\n") || "nenhuma issue", json);
    }
    case "issue comment":
      f.issueComment(rest[0] ?? fail("número da issue", 2), (await body(a)) ?? fail("--body ou --body-file", 2));
      return print(`comentário em #${rest[0]}`);
    case "issue close":
      f.issueClose(rest[0] ?? fail("número da issue", 2), { comment: a.comment, reason: a.reason });
      return print(`#${rest[0]} fechada${a.reason === "not-planned" ? " (não planejada)" : ""}`);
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
      f.prMerge(n, { method: a.method ?? "merge", deleteBranch: !keep });
      return print(`PR #${n} mesclado em ${pr.base}${keep ? " (branch de origem mantida)" : " e branch remota apagada"}`);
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
      const n = prRef(rest[0]);
      const checks = f.ciStatus(n);
      if (["failure", "none"].includes(summarize(checks).state)) f.ciDiagnose(n, checks);
      const s = summarize(checks);
      if (json) return print({ ...s, checks }, true);
      return print([`estado: ${s.state}`, ...checks.map((c) => `  ${c.status.padEnd(9)} ${c.name}${c.runId ? `  (run ${c.runId})` : ""}${causeNote(c)}`)].join("\n"));
    }
    case "ci wait": {
      const n = prRef(rest[0]);
      const interval = Number(a.interval ?? 15) * 1000;
      const deadline = Date.now() + Number(a.timeout ?? 2400) * 1000;
      const appearBy = Date.now() + Number(a.appear ?? 120) * 1000;
      let last = "";
      // A consulta aos runs (job preso num run já concluído) custa uma chamada por run: a cada 4 voltas.
      for (let poll = 0; ; poll++) {
        const checks = f.ciStatus(n, { runs: poll % 4 === 0 });
        const s = summarize(checks);
        const line = `${new Date().toISOString().slice(11, 19)} ${s.state} ${JSON.stringify(s.counts)}`;
        if (line.slice(9) !== last) process.stderr.write(line + "\n");
        last = line.slice(9);
        const appearExpired = Date.now() > appearBy;
        let out = waitOutcome(checks, { appearExpired });
        // Fim com falha ou sem CI: procura causa de infraestrutura (cota, workflow que não iniciou).
        if (out && out.exit !== 0) {
          f.ciDiagnose(n, checks);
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

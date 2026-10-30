#!/usr/bin/env node
// githook — chamado pelos git hooks que o `harness sync` instala: githook pre-push <remote> <url> | githook commit-msg <arquivo>.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadContext } from "./lib/config.mjs";
import { run } from "./lib/sh.mjs";
import { checkCommitMsg, checkPush, parseScopes, protectedBranches } from "./lib/githooks.mjs";

const [hook, ...args] = process.argv.slice(2);
let ctx;
try {
  ctx = loadContext();
} catch (e) {
  process.stderr.write(`harness (${hook}): ${e.message}\n`);
  process.exit(1);
}

let reason = null;
if (hook === "pre-push") {
  // Só o remote da config (origin): push num fork ou espelho não passa pela regra.
  const [remote, url] = args;
  const stdin = readFileSync(0, "utf8");
  if (remote === ctx.remote.name || (url && url === ctx.remote.url)) reason = checkPush(stdin, protectedBranches(ctx.config.branches));
} else if (hook === "commit-msg") {
  const scopesFile = [ctx.root, ctx.mainRoot].map((d) => join(d, ".harness", "scopes.md")).find(existsSync);
  const commentChar = run("git", ["config", "--get", "core.commentChar"], { cwd: ctx.root }).stdout.trim();
  const scopes = parseScopes(scopesFile ? readFileSync(scopesFile, "utf8") : null);
  reason = checkCommitMsg(readFileSync(args[0], "utf8"), scopes, commentChar && commentChar !== "auto" ? commentChar : "#");
} else {
  process.stderr.write(`harness: hook desconhecido "${hook}"\n`);
  process.exit(1);
}

if (reason) {
  process.stderr.write(`harness (${hook}): ${reason}\n`);
  process.exit(1);
}

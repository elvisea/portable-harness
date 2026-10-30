#!/usr/bin/env node
// githook — chamado pelos git hooks que o `harness sync` instala: githook pre-push <remote> <url> | githook commit-msg <arquivo>.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadContext } from "./lib/config.mjs";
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
  reason = checkPush(readFileSync(0, "utf8"), protectedBranches(ctx.config.branches));
} else if (hook === "commit-msg") {
  const scopesFile = [ctx.root, ctx.mainRoot].map((d) => join(d, ".harness", "scopes.md")).find(existsSync);
  reason = checkCommitMsg(readFileSync(args[0], "utf8"), parseScopes(scopesFile ? readFileSync(scopesFile, "utf8") : null));
} else {
  process.stderr.write(`harness: hook desconhecido "${hook}"\n`);
  process.exit(1);
}

if (reason) {
  process.stderr.write(`harness (${hook}): ${reason}\n`);
  process.exit(1);
}

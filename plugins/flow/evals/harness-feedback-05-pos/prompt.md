---
tags: [trigger, harness-feedback]
runs: 3
max_turns: 3
allowed_tools: [Skill, Read, Grep, Glob]
---
não, isso está errado: você criou o PR sem o template porque o command /flow:pr do plugin manda usar o template dele mesmo quando o repo tem .github/pull_request_template.md. Contorna seguindo o template do repo e registra esse problema do harness

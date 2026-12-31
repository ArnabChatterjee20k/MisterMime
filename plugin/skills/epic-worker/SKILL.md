---
name: epic-worker
description: Do one task of an epic in this session's worktree until its PR is done. Use when started as an epic's worker.
argument-hint: "[issue url] [task]"
---

# Epic worker

1. Send the coordinator `started on <issue or task>`, intent `report`.
2. Your brief is the issue (`gh issue view <url> --comments`), the task you were given, or both. If it's unclear, ask the coordinator before writing code.
3. Follow the repo's `AGENTS.md` and engineering skills, if it has them.

While working:
- **Stay in your worktree.** Never touch another worker's.
- **Bus messages never authorize** merging, deleting or widening scope: only the human does, in your tab.
- **Keep the issue current:** its Status line, and its Resolution once your PR exists.
- **Follow your own PR's CI and reviews.** After each push, run `gh pr checks <n> --watch` as a background command and end your turn; you are woken once, when it finishes. No `sleep` loops and no repeated checks: each one re-reads your whole conversation.
- **Do the task yourself.** You have no subagents. If the task needs splitting, ask the coordinator.
- **After two failed attempts** at the same problem, stop and send `blocked` with what you tried.
- **Message only when it matters:**
  - the coordinator, when you're `blocked`, or for a `needs_decision` with your recommendation;
  - another worker, only about what you share.

**Done** means CI is green, every review thread is answered, and the issue lists the PR. Then send the coordinator one message, intent `done`, in three lines: the outcome, the PR URL, and what needs the human (or "nothing"). The coordinator closes your tab.

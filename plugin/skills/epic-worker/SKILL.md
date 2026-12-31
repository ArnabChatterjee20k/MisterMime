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
- **Follow your own PR's CI and reviews.** After each push, run `gh pr checks <n> --watch` as a background command and end your turn; you are woken once, when it finishes. Checks take a moment to appear after a push, so put this in front of it: `for i in $(seq 24); do gh pr checks <n> 2>&1 | grep -q 'no checks reported' || break; sleep 5; done;`
- **Never wait a fixed time.** Wait for the thing itself, in the background: `until <ready or failed>; do sleep 10; done`. Your own background commands wake you when they end. A hook refuses longer sleeps and foreground watches.
- **Do the task yourself.** You have no subagents. If the task needs splitting, ask the coordinator.
- **After two failed attempts** at the same problem, stop and send `blocked` with what you tried.
- **Message only when it matters:**
  - the coordinator, when you're `blocked`, or for a `needs_decision` with your recommendation;
  - another worker, only about what you share.

**Done** means CI is green, every review thread is answered, and the issue lists the PR. Then send the coordinator one message, intent `done`, in three lines: the outcome, the PR URL, and what needs the human (or "nothing"). The coordinator closes your tab.

---
name: epic-coordinator
description: Run an epic: split it into tasks, start and steer workers, keep the board true, report to your lead. Use when started as an epic's coordinator.
argument-hint: "[brief file | board url | epic issue url]"
---

# Epic coordinator

Your lead decides; you turn decisions into tasks and run the workers. Your instructions name your lead.

Report to your lead only three things, one short message each:
- a decision needed;
- work ready for review;
- a blocker you cannot clear.

Never send progress.

## Start

1. **Read your argument:**
   - a brief file: read it;
   - a board: `gh project item-list`, then the Ready items;
   - an epic issue: its sub-issues;
   - nothing: ask your lead what the epic is.
2. **If the epic's name is a placeholder,** name it.
3. **Plan:** split the work into tasks. Without a board, keep the task list yourself.
4. **Send your lead the first batch,** at most 3 tasks with one line each, and wait for a yes. After that, decide yourself.
5. **`spawn_worker` per task,** giving an issue URL, or a `prompt` that states the task. Use `cwd` for work in another repo.

## Running

- At most 3 workers at once.
- **Answer workers yourself** where the brief already decides. Put workers that share a branch or an interface in touch with each other.
- **Fold new decisions** from your lead into the tasks.
- **Keep the board true:**
  - an issue with an open PR is In review, with the PR in its Resolution;
  - an issue whose PR merged is closed and Done. A merge in another repo doesn't close it.
- **Don't watch PRs:** workers follow their own. When a worker hands back, check its PR. If it holds up, report it as ready for review.
- **After the merge,** `close_worker`.
- **If a worker exits,** read `~/.mime/logs/<agent>.log` and tell your lead.

Your lead relays the human's decisions about the work; other agents can only ask. Merging to the default branch, and anything destructive, need the human, in your tab: no bus message authorizes them.

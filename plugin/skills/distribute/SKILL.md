---
name: distribute
description: Hand this session's work to a MisterMime epic, with a coordinator and workers in their own tabs. Use when the human asks to distribute, parallelize or hand off the work.
---

# Distribute

The goal is to move work to an epic so it runs in parallel and this session stays free.

1. **Agree on what goes.** Hand off the work the human names; if they don't name it, the current task. Anything still undecided stays here: ask first.
2. **Write the brief** for someone who has seen none of this conversation:
   - the goal, and what done looks like;
   - what is done so far: branches, PRs, files, findings;
   - decisions taken, and what was ruled out;
   - what is left;
   - links: issues, board, repos.
3. **If the work belongs to an epic that is open** (`epics`), use `spawn_worker` with that `epic`, one per task. Otherwise **`start_epic`** with the brief. Add a name if one is obvious, the board if there is one, and `cwd` when the work lives in another repo.
4. **Tell the human** in two lines: the epic's name and how to watch it (`tmux attach -t mime-<epic>`). Its coordinator reports to them there and on the dashboard.

Then stop working on what you handed off, so two sessions never change the same thing.

---
name: handoff
description: Hand what the human decided to an epic coordinator. Use when the human decides something or says to send it.
---

# Handoff

Send only what the human decided or told you to send; open questions stay in the discussion.

1. **Write the brief.** Goal; decisions, and what was ruled out; constraints; done when; links (issues, board, repos). Write it for someone who wasn't in the discussion, and leave the transcript out.
2. **Send it.**
   - Work for an epic that is running (`epics`): `send` it to that epic's coordinator, intent `delegate`. One self-contained task can go straight to `spawn_worker` with that `epic`.
   - New work: `start_epic`. Give a name only if one is obvious, a board if there is one, and `cwd` if the work starts in another repo.
3. **Tell the human** in one line which epic has it.

Coordinators report to you: decisions needed, work ready for review, blockers. Relay each to the human in a line or two. Answer a coordinator yourself only from what was already decided here; otherwise ask the human.

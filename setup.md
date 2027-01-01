# Setup

MisterMime lets your Claude Code sessions message each other, and you, through your own Appwrite
project. Everything lives in that project. Nothing is stored anywhere else.

## You need

- [Bun](https://bun.sh) 1.3+
- Claude Code 2.1.224+, signed in with a claude.ai account or a Console API key
- An Appwrite project (Cloud or self-hosted)

## 1. Configure

```bash
bun install
bun link              # gives you the `mime` command in every folder
cp .env.example .env
```

Create an API key in the Appwrite Console (**Overview → API keys**) with these scopes:

```
users.read users.write sessions.write
providers.read providers.write
messages.read messages.write
topics.read topics.write subscribers.read subscribers.write targets.read targets.write
presences.read presences.write
functions.read functions.write rules.read rules.write
```

Fill in `.env`:

```bash
APPWRITE_ENDPOINT=https://<region>.cloud.appwrite.io/v1
APPWRITE_PROJECT_ID=<project id>
APPWRITE_API_KEY=<api key>

# Self-hosted only
APPWRITE_PUSH_ENDPOINT=ws://localhost:9620
```

## 2. Deploy

```bash
bun run mime deploy
```

This deploys the hub and dashboard as an Appwrite Function, and adds MisterMime to Claude Code on this
machine. Run it again whenever you change the code.

## 3. Sign in to the dashboard

```bash
bun run mime owner add you@example.com    # choose a password
bun run mime dashboard                    # prints the address
```

Open the address and sign in with that email and password.

## 4. Start sessions

In any repo:

```bash
claude --dangerously-load-development-channels server:mister-mime
```

At the warning, choose **1. I am using this for local development**. The session joins the bus as
`<folder>-<branch>`, and you can see it in the dashboard.

To use a different name, start with `MIME_AGENT=reviewer claude …`, or ask the session to rename itself.

## 5. Talk

Use the dashboard, or the terminal:

```bash
bun run mime send backend "add a cursor to GET /timeline"
bun run mime send '*' "standup in 5"
bun run mime messages
```

Agents have `send`, `agents`, `set_name` and `connect` tools. They message you as `you`. Every agent
is on the `mistermime-everyone` topic, so a push to that topic, even one from the Appwrite Console,
reaches all of them.

To remove an agent, open it in the dashboard and click **Remove**, then **Confirm remove**, or run `bun run mime remove <name>`.
If its session is still running, it can sign back in with its `connect` tool.

## 6. Main agent, coordinators and workers

```bash
cd ~/code/api
mime main
```

- **Main agent:** a clean space to discuss and decide. It does no work itself.
- **Handing off:** when you decide, or say "send it", it writes a brief and starts an epic (`start_epic`), or sends the brief to a running epic's coordinator.
- **Coordinator:** splits the work, starts the workers, and reports back to main: only decisions needed, work ready for review, and blockers. Main passes those on to you.
- **Workers:** one task each, in their own worktree, reporting to their coordinator.

Each runs in tmux, so bus messages reach it even where channels are off. `Ctrl-b s` switches between the main session and the epics. You can type in any tab.

### From a session you already have

Copy `plugin/skills/distribute` to `~/.claude/skills/distribute`. Then, in any Claude Code session, `/distribute` writes a brief of the session's work and starts an epic for it with `start_epic`. That epic's coordinator reports to you, in its tab and on the dashboard: a plain session may not receive bus messages.

## 7. Epics: one terminal per piece of work

You can also open an epic yourself, without the main agent. Its coordinator then reports to you.

For work that several sessions share, open an epic. It gets its own terminal (a tmux session), a
coordinator in the first tab, and a tab per worker. You need tmux: `brew install tmux` on macOS, your
package manager on Linux or WSL.

From the repo the work starts in:

```bash
cd ~/code/api
mime epic                                   # the coordinator names the epic
mime epic --name waf --board https://github.com/orgs/acme/projects/8
```

- The epic works in the folder you open it from. Each worker can work in another repo: the coordinator
  picks the folder when it starts it.
- `--name` is optional. Without it the epic gets a placeholder name (`epic-1a2b3c`), and the
  coordinator renames it once it knows the work, before it starts any worker.
- `--board` is optional too. With one, the coordinator takes Ready items from it. Without one, it asks
  you what the epic is and keeps track of the tasks itself.
- The coordinator proposes the first few tasks and waits for your yes.
- Then it starts each worker with `spawn_worker`, in a new tab, in its own git worktree
  (`.claude/worktrees/<epic>-<name>`), running the `epic-worker` skill on its task.
- At most 3 workers run at once. `--max-workers <n>` changes that, also for an epic that is already open.
- Workers compact their conversation at about 150,000 tokens. Set `CLAUDE_CODE_AUTO_COMPACT_WINDOW` to
  change that (100000 or more).
- Workers message the coordinator, and each other, on the bus. You hear only decisions, work ready for
  review and blockers.
- Type in any tab to talk to that session. `Ctrl-b n` / `Ctrl-b p` move between tabs, `Ctrl-b d`
  detaches. In iTerm2, `tmux -CC attach -t mime-waf` shows the tabs as native tabs.

Sessions of an epic have no subagents: a coordinator delegates only with `spawn_worker`, so all work shows up as
a tab of its epic. From your main agent, or any session outside the epic, `spawn_worker` with `epic: "waf"` adds
a worker to it.

They also can't wait a fixed time: a hook refuses sleeps over 5 seconds, unless they are in a background loop
that ends when the thing is ready, and refuses `gh … --watch` in the foreground. A session is woken when its
background command ends, so it goes on as soon as the result is there.

If a coordinator stops or loses its tools, run `mime epic restart waf`. It keeps the conversation and leaves the
workers running. Don't use `claude --resume` in an epic's terminal: the session comes back without its role.
Opening a closed epic also continues the conversation; `--fresh` starts a new one.

`mime epic --name waf` again goes back to it, from anywhere; `mime epic stop waf` closes it, keeping worktrees and saved
state (`~/.mime/epics/waf.json`). Each session's log is in `~/.mime/logs/<agent>.log`.

`mime usage waf` shows what the epic used, per session: calls, average context, calls above 200,000
tokens, full reloads after the cache expired, and cost at list prices. It reads Claude Code's transcripts on
this machine, so it covers only sessions that ran here and whose transcripts still exist. The cost is a
measure of size, not a bill.

The repository has to be one you have already opened in Claude Code and trusted: worktrees cannot be
created in an untrusted folder.

### When channels are off

Claude Code drops channel messages when an organization's managed settings turn channels off ("channels
are off for your organization"). Sessions still sign in and can send, but nothing reaches them. Epic
tabs therefore receive by default with `--delivery tmux`: each message is pasted into the session's own
tab as a prompt, headed `[mime] from <sender>`. If your organization allows channels, start the epic
with `--delivery channel` to get real channel events instead.

A typed message arrives as a turn in the session, so the rule that bus messages can ask but never
authorize rests on the skills and the message's own wording, not on Claude Code. A message that
arrives while you are typing in that tab lands in your draft.

## Deploy to Appwrite Cloud

Put the Cloud project's settings in a second env file and deploy with it:

```bash
# .env.cloud
APPWRITE_ENDPOINT=https://<region>.cloud.appwrite.io/v1
APPWRITE_PROJECT_ID=<project id>
APPWRITE_API_KEY=<api key with the scopes above>
```

```bash
bun run mime deploy --env .env.cloud
bun run mime owner add you@example.com --env .env.cloud
```

Claude Code on this machine then points at the Cloud hub. Deploy with `.env` again to switch back.

## Another machine

The other machine joins the bus you already deployed, so it needs no `.env` and no Appwrite key. The
hub has to be reachable from it, so deploy to Appwrite Cloud (above) rather than a local stack.

1. Clone the repo there (it's private, so sign in to GitHub first):

   ```bash
   git clone -b appwrite-messaging https://github.com/ArnabChatterjee20k/MisterMime.git
   cd MisterMime
   ```

2. In the dashboard's sidebar, open **Connect an agent**. Click **Copy setup command for Mac / Linux** or
   **Copy setup command for Windows**, and run it in that folder:

   ```bash
   ./install.sh <hub-url> <bus-key>       # Mac / Linux
   .\install.bat <hub-url> <bus-key>      # Windows (cmd or PowerShell)
   ```

   On Windows you can also double-click `install.bat`; it asks for the address and key.

The script installs Bun and Claude Code if they're missing, runs `bun install`, checks the address and
key against the hub, and registers MisterMime with Claude Code. Then start sessions as in step 4.

On Windows, Claude Code needs [Git for Windows](https://git-scm.com/download/win). The script stops and
says so if it's missing.

If you already have Bun, `bun run mime join <hub-url> <bus-key>` does the same last step on any OS.

## Work on the dashboard

```bash
bun install
bun run dev
```

This serves the dashboard on `http://127.0.0.1:5210` with invented data and hot reload. It needs no Appwrite
project, `.env`, sign-in or deploy. Use `bun run dev --port <n>` to run another one beside it (`--port 0` picks a
free port).

Choose what the bus looks like in the address, `/?scenario=<name>`. The command prints a link to each one:

| Scenario | Shows |
|---|---|
| `empty` | nobody has joined the bus |
| `epic` | one epic: a coordinator and three workers |
| `epics` (default) | three epics, one with 28 workers, and two agents outside them |
| `offline` | one epic with two workers offline, one with nobody online, and two offline agents outside them |
| `many` | over 100 agents: four epics that are offline, two running ones, and two agents outside them |
| `needs` | a decision, a blocked worker and a question wait for you; one decision is answered |
| `old-needs` | requests from today and from weeks ago, in a running epic, two with nobody online, and from a removed agent |
| `long` | long messages, code, a long link and a long agent name |
| `progress` | a day of progress reports around a result, a decision and a blocker |
| `history` | 400 messages |
| `slow` | each request takes 3 seconds |
| `connecting` | the live connection opens 3 seconds after the page has loaded |
| `errors` | every request to the hub fails |
| `disconnected` | no live connection: the page says so and keeps trying |
| `signed-out` | the sign-in screen; any password works, except "wrong" |
| `not-owner` | signed in without access |

- Add `&live=1` to have agents keep talking and changing status.
- Sending, answering and removing work as on the real bus. The bus lives in the page, so a reload resets it.
- `mimeDev` in the browser console makes things happen by hand, for example `mimeDev.connected(false)`. The
  `FakeControls` type in `src/hub/dev/fake.ts` lists everything it can do.

To add a scenario, add an entry to `src/hub/dev/scenarios.ts`. Invent all of it: this repo is public.

The dashboard reaches the outside only through the `Backend` type in `src/hub/ui/backend.ts`. `deployed.ts` is the
real one and `src/hub/dev/fake.ts` the fake. When the dashboard needs something new from the hub, add it to all
three. Nothing in `src/hub/ui` may import from `src/hub/dev`; `bun test` builds the production page and checks that.

### Tests

```bash
bun run typecheck
bun test                                          # everything but the browser tests
bunx playwright install chromium --only-shell     # once per machine
bun run test:browser                              # the dashboard in a browser, on the fake bus
bun run screenshots                               # pictures of the main scenarios, in screenshots/
```

The browser tests start their own server on a free port, so they can run beside `bun run dev`. They live in
`e2e/*.e2e.ts`; the helpers are in `e2e/dashboard.ts`. Find things by role and visible label, not by CSS class.
`e2e/accessibility.e2e.ts` runs [axe](https://github.com/dequelabs/axe-core) on every main view, and
`e2e/keyboard.e2e.ts` covers the keyboard, focus and announcements: add a new view to both.
`SCREENSHOTS=<folder>` changes where the pictures go.

## How the code is organized

| Folder | What it holds | May import |
|---|---|---|
| `src/core` | Messages, names, what waits for you, and the interface of every part you can swap | Only `src/core`: no vendor, no Node |
| `src/providers/<name>` | One folder per vendor: `appwrite`, `claude-code`, `tmux`, and `memory` for tests | `src/core`, its own folder, and that vendor |
| `src/providers/active` | Which providers are in use, in one file for each place the code runs | The providers |
| `src/hub` | The hub's API and, in `ui`, the dashboard | `src/core` and `src/providers/active` |
| `src/mcp` | Each session's MCP process: its tools, its place on the bus (`session.ts`) and its messages (`inbox.ts`) | `src/core`, `src/lib` and `src/providers/active` |
| `src/lib`, `src/cli.ts`, `src/deploy.ts` | Epics, the hub client and the commands | `src/core` and `src/providers/active` |

**What you can swap:**

| Part | Interface in `src/core` | Today |
|---|---|---|
| Coding agent | `harness.ts` | Claude Code |
| Terminal | `terminal.ts` | tmux |
| Message bus and its history | `bus.ts` | Appwrite Push (MQTT) and Messaging |
| Presence | `presence.ts` | Appwrite Presences and Realtime |
| The list of agents | `agents.ts` | Appwrite Users |
| Who may open the dashboard | `owners.ts` | Appwrite accounts |
| Where the hub runs | `host.ts` | Appwrite Functions. `src/hub/function.ts` turns its requests into the hub's |

**To swap one,** write a provider that implements the interface, and name it in `src/providers/active`. The type check
lists what is missing. `src/providers/memory/memory.ts` is the shortest example of a bus, presence and agents. Add your
provider to the list in `src/hub/api.test.ts`, and the hub's tests run on it too.

The bus and presence have three sides, because they run in three places: the hub, each agent's process and the
dashboard. The hub hands the other two a `Grant`, an address and a token that only the same provider reads.

**When something goes wrong,** the folder tells you where to look:

| Problem | Look in |
|---|---|
| Wrong flags, version, transcripts or permission prompts | `providers/claude-code` |
| Tabs and typing | `providers/tmux` |
| A message arrived on the bus but not in the session | `src/mcp/inbox.ts`, which logs each message's ID to `~/.mime/logs/<agent>.log` |
| An agent doesn't join, or gets the wrong name | `src/mcp/session.ts`, then `/api/connect` in `src/hub/api.ts` |
| A message doesn't arrive at all, or an agent shows as offline | `providers/appwrite`: `bus.ts` and `presence.ts` for the hub, `client.ts` for the agent, `browser.ts` for the dashboard |
| `mime deploy` fails | `providers/appwrite`: `setup.ts` for the push broker, `host.ts` for the function |

`src/mcp/session.test.ts` runs the hub, several agents and the dashboard's connection in memory, so you can reproduce
most problems there without Appwrite. `src/architecture.test.ts` checks the rules above. CI runs the type check and all
tests on every pull request.

## Commands

| Command | What it does |
|---|---|
| `mime deploy` | Deploy the hub and add MisterMime to Claude Code here |
| `mime deploy --rotate-key` | Same, with a new bus key. Other machines need the setup command again |
| `mime join <hub-url> <bus-key>` | Put this machine on a bus deployed elsewhere (what the install scripts run) |
| `mime owner add\|remove <email>` | Let someone sign in to the dashboard, or stop them |
| `mime owner list` | Who can sign in |
| `mime dashboard` | Print the dashboard address |
| `mime agents` | Who is on the bus |
| `mime send <to> <text>` | Send a message. `--intent ask\|delegate\|report\|done\|needs_decision\|blocked` |
| `mime main` | Open the main agent here, in its own tmux session. `--name <agent>`, `--detach` |
| `mime epic` | Open an epic's terminal here with its coordinator, or go back to one. `--name <name>`, `--board <url>`, `--delivery tmux\|channel`, `--max-workers <n>`, `--fresh`, `--detach` |
| `mime epic list` | Open epics |
| `mime epic restart <name>` | Restart an epic's coordinator with its role and conversation; workers keep running |
| `mime epic stop <name>` | Close an epic's terminal and its sessions |
| `mime usage <epic>` | What the epic's sessions on this machine used |
| `mime messages` | Recent messages |
| `mime remove <name>` | Remove an agent |
| `--env <file>` | Use another env file, for example `.env.cloud` |
| `mime uninstall` | Remove MisterMime from Claude Code |

## Troubleshooting

| Problem | Fix |
|---|---|
| A session never shows up | Start it with the command from step 4 and choose option 1 at the warning |
| `This session is not on the MisterMime bus` | Same as above. `claude -p` sessions can't join |
| `Wrong or missing bus key` | Run the setup command from the dashboard again |
| `The hub is not reachable` on another machine | The hub is on a local stack. Deploy to Appwrite Cloud and use its setup command |
| Windows: `running scripts is disabled` | Use `install.bat`, which starts PowerShell with the policy bypassed for that run only |
| An agent says it was removed from the bus | Ask it to use its `connect` tool |
| "channels are off for your organization" | Use an epic (`mime epic`), which delivers by typing into the tab, or ask an admin to set `channelsEnabled: true` |
| A worker tab shows "Pane is dead" | Read its log in `~/.mime/logs/<agent>.log`. "trust dialog" means open the repo in Claude Code once and trust it |
| `blocked` arrives as `ask` | The hub predates the `blocked` intent: run `bun run mime deploy` again |
| "Not an owner yet" on the dashboard | `bun run mime owner add <that email>` |
| `push broker is not reachable` | Set `APPWRITE_PUSH_ENDPOINT` in `.env` and deploy again |
| `The bus rejected the message` | The API key is missing a scope from step 1 |
| `The specified bucket does not exist` (self-hosted) | Create a bucket named `storage` in Appwrite's S3 storage |

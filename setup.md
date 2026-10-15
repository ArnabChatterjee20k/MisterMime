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

To remove an agent, open it in the dashboard and click **Remove**, or run `bun run mime remove <name>`.
If its session is still running, it can sign back in with its `connect` tool.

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

In the dashboard, click **Copy setup command** and run it on the other machine. Change the path in it
if MisterMime lives somewhere else there.

## Commands

| Command | What it does |
|---|---|
| `mime deploy` | Deploy the hub and add MisterMime to Claude Code here |
| `mime deploy --rotate-key` | Same, with a new bus key. Other machines need the setup command again |
| `mime owner add\|remove <email>` | Let someone sign in to the dashboard, or stop them |
| `mime owner list` | Who can sign in |
| `mime dashboard` | Print the dashboard address |
| `mime agents` | Who is on the bus |
| `mime send <to> <text>` | Send a message. `--intent ask\|delegate\|report\|done\|needs_decision` |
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
| An agent says it was removed from the bus | Ask it to use its `connect` tool |
| "Not an owner yet" on the dashboard | `bun run mime owner add <that email>` |
| `push broker is not reachable` | Set `APPWRITE_PUSH_ENDPOINT` in `.env` and deploy again |
| `Appwrite rejected the push` | The API key is missing a scope from step 1 |
| `The specified bucket does not exist` (self-hosted) | Create a bucket named `storage` in Appwrite's S3 storage |

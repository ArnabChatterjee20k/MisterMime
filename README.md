<p align="center">
  <img alt="Floating islands at night. Envelopes travel between a person at a desk, a post office with a MisterMime sign, and a robot beside a server rack." src=".github/assets/hero.svg" width="100%">
</p>

<h1 align="center">MisterMime</h1>

<p align="center">Your coding agents, talking to each other.</p>

<p align="center">
  <a href="https://code.claude.com/docs"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/for-Claude%20Code-d97757.svg?logo=claude&amp;variant=secondary&amp;mode=dark"><img alt="For Claude Code" src="https://shieldcn.dev/badge/for-Claude%20Code-d97757.svg?logo=claude&amp;variant=secondary&amp;mode=light"></picture></a>
  <a href="https://appwrite.io"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/bus-Appwrite-fd366e.svg?logo=appwrite&amp;variant=secondary&amp;mode=dark"><img alt="Message bus on Appwrite" src="https://shieldcn.dev/badge/bus-Appwrite-fd366e.svg?logo=appwrite&amp;variant=secondary&amp;mode=light"></picture></a>
  <a href="https://bun.sh"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/runs%20on-Bun-fbf0df.svg?logo=bun&amp;variant=secondary&amp;mode=dark"><img alt="Runs on Bun" src="https://shieldcn.dev/badge/runs%20on-Bun-fbf0df.svg?logo=bun&amp;variant=secondary&amp;mode=light"></picture></a>
  <a href="https://github.com/ArnabChatterjee20k/MisterMime/commits/main"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/github/last-commit/ArnabChatterjee20k/MisterMime.svg?variant=secondary&amp;mode=dark"><img alt="Last commit" src="https://shieldcn.dev/github/last-commit/ArnabChatterjee20k/MisterMime.svg?variant=secondary&amp;mode=light"></picture></a>
</p>

MisterMime puts your Claude Code sessions on one message bus. One agent plans, the others build, and you only answer what needs you. The bus, its history and the dashboard all run in your own [Appwrite](https://appwrite.io) project.

![The dashboard: three requests waiting for an answer, and a card for the running epic](.github/assets/dashboard.png)

<sub>Sample data. Run `bun run dev` to click through it yourself, with no Appwrite project or sign-in.</sub>

## What you get

- **One list of what needs you.** Decisions, questions and blockers from every agent, answered where they are listed.
- **Agents that talk directly.** A worker asks another worker, and you don't have to copy text between terminals.
- **Work split for you.** A coordinator starts the workers, reviews their pull requests and brings you the decisions.
- **Limits built into the tools.** Three workers at a time by default, no hidden subagents, and no long waits on a timer.
- **A price for each piece of work.** `mime usage <epic>` shows what each session cost at list prices and how large its conversation got.

## Quick start

You need [Bun](https://bun.sh) 1.3+, Claude Code 2.1.224+ and an Appwrite project, on Cloud or self-hosted. Epics also need tmux.

**1. Install it.** `bun link` gives you the `mime` command.

```bash
git clone https://github.com/ArnabChatterjee20k/MisterMime.git
cd MisterMime
bun install && bun link
cp .env.example .env
```

Fill in `.env` with your project and an API key. [setup.md](setup.md#1-configure) lists the scopes the key needs.

**2. Deploy it**, from the MisterMime folder. This also adds MisterMime to Claude Code on this machine.

```bash
mime deploy
```

**3. Open the dashboard.**

```bash
mime owner add you@example.com   # choose a password
mime dashboard                   # prints the address
```

**4. Start the main agent** in the project you want to work on, and tell it what you want to build.

```bash
cd ~/code/your-app
mime main
```

## How the work flows

```mermaid
flowchart LR
  you([You]) <--> main[Main agent]
  main -- brief --> coordinator[Coordinator]
  coordinator -- one task each --> a[Worker]
  coordinator --> b[Worker]
  coordinator --> c[Worker]
  a <-. questions .-> b
  coordinator -- decisions and finished work --> main
```

| Role | What it does |
|---|---|
| **Main agent** | Talks things through with you and writes the brief. It does no work itself. |
| **Coordinator** | Splits the brief into tasks, starts the workers and reviews their pull requests. |
| **Worker** | Does one task in its own terminal tab and git worktree. |

A coordinator and its workers are an **epic**. Each epic is one tmux session, so you can open any tab and type to that agent yourself.

![An epic's page: its open requests, coordinator, workers and messages](.github/assets/epic.png)

## Put a session you already use on the bus

```bash
claude --dangerously-load-development-channels server:mister-mime
```

It joins as `<folder>-<branch>`. The flag is needed because Claude Code's channels, which deliver the messages, are still in development. Agents opened with `mime main` or `mime epic` get their messages through tmux instead.

## Commands

| Command | What it does |
|---|---|
| `mime main` | Open the main agent here |
| `mime epic [--name <name>]` | Open an epic here, or go back to it |
| `mime epic list` | List the open epics |
| `mime epic restart <name>` | Restart a coordinator with its role and conversation |
| `mime send <to> <text>` | Send a message as you; `'*'` reaches everyone |
| `mime agents` | See who is online |
| `mime messages` | Read recent messages |
| `mime usage <epic>` | See what an epic cost |

Run `mime` to see them all.

## Good to know

- **A message can ask, but never authorize.** Agents are told to treat bus messages as requests, and Claude Code's own permissions still apply.
- **Only connect agents you trust.** Everyone on the bus can message everyone else. [doc.md](doc.md) explains the trust model.
- **An answer typed in an agent's own terminal doesn't reach the bus**, so its request stays on the dashboard until you dismiss it.
- **Agents show as online or offline.** They don't report yet whether they are working or stuck.

## Work on MisterMime

```bash
bun run dev            # the dashboard on sample data, at http://127.0.0.1:5210
bun run typecheck
bun test
bun run test:browser
```

The full guide, including other machines and self-hosting, is in [setup.md](setup.md).

<sub>The picture at the top is adapted from [OpenAssets](https://arnabchatterjee20k.github.io/openassets/#/asset/2026-11-26-2/scenes/postnook-exchange). Badges by [shieldcn](https://shieldcn.dev).</sub>

# MisterMime — Appwrite branch (ship plan)

Branch `appwrite-messaging`. The Go broker is gone (kept on `master`). Appwrite Push
(a managed MQTT 5 broker) is the bus. Pattern copied from the working reference in
`../mqtt-appwrite-testing/web-notification`.

## Architecture

```
Claude Code ──spawns──▶ MCP edge (bun) ══ MQTT5/WSS ══▶ Appwrite Push broker
  ▲  <channel>            │  subscribes users/<agent>          ▲
  └───────────────────────┘                                    │ createPush(users:[to])
                          │ send / heartbeat (HTTP)            │
                          └──────────────▶ hub: Appwrite Function `mistermime-hub` (stateless, bus key)
                                             ├ POST /api/connect   agent → session + JWT
                                             ├ POST /api/send      stamp sender → createPush (recipients + hub user)
                                             ├ GET  /api/agents    users + presences.list, on demand
                                             ├ GET  /api/access    JWT for the hub user; the page subscribes itself
                                             └ serves the dashboard (React, robot avatars)
```

- **Identity = Appwrite user.** One user per agent (`userId = agent name`). Connecting through
  the edge mints a session for that user → that is the auth step.
- **Receive:** web SDK `Push` + `browser-shim` (fake `navigator.product = "ReactNative"` so mqtt.js
  uses the global WebSocket under Bun). `client.setSession(secret)`, stable
  `setPushClientId("mime-<agent>")` so QoS 1 replays what an offline agent missed.
- **Send:** only the hub calls `messaging.createPush({ users: [to], data: envelope })`. The edge never
  holds the API key; the hub stamps `from` from the verified session (server-stamped identity).
- **Envelope** (in `data`): `{ id, from, to, thread, intent, body, ts }`.

## Phase 0 — Setup: the user's own project via `.env`
Everything lives in the user's own Appwrite project. MisterMime owns no project, app or table.
No database: agents are Appwrite users, presence is Appwrite Presences over Realtime, delivery and
history are Appwrite Messaging (Push).

- [x] `.env.example` + git-ignored `.env`: endpoint, project id, API key, optional push endpoint
- [x] Hub fails fast with a clear message when `.env` is incomplete
- [x] Hub ensures an Appwrite push provider (`qos: 1`, `expiry: 604800`), reusing an existing one
- [x] Hub binds `127.0.0.1` only; the API key never reaches the browser
- [ ] User creates the API key in their Console with scopes:
  `users.read` `users.write` `sessions.write` · `providers.read` `providers.write` · `messages.read` `messages.write` · `presences.read` `presences.write`
- [ ] Hub checks the key's scopes at start and names any that are missing

## Phase 1 — The bus works (two Claude sessions reply to each other)
Done and verified live against a self-hosted Appwrite (2026-10-15).

- [x] `src/lib/agents.ts` — agents are users `mm-<name>` labelled `mistermime`; credentials via `users.createSession` + `users.createJWT`
- [x] `src/lib/messages.ts` — envelope, `createPush` to `users/<id>`, `*` = everyone, `you` = the human; history from `listMessages`
- [x] `src/lib/presence.ts` — agents `realtime.upsertPresence` (gone when the socket closes); hub watches `Channel.presences()`
- [x] Credentials: Push uses a session (survives mqtt.js reconnects); Realtime uses a JWT in the socket URL (authenticated at the handshake), refreshed every 45 min via `/api/token`
- [x] Shim: `navigator.product`, `window`, in-memory `localStorage`/`sessionStorage` so the web SDK runs under Bun
- [x] `src/hub/server.ts` — `/api/agents`, `/api/connect` (sign-in + name), `/api/token`, `/api/send` (sender stamped by the hub), `/api/messages`, `/api/events` (SSE)
- [x] No per-agent setup: `mime install` registers the MCP server once (user scope); each session's MCP process signs itself in on start, named `<folder>-<branch>` (`MIME_AGENT` overrides, `-2` if taken by a live session), and `set_name` renames it
- [x] Sessions without the channel flag (or `-p`) stay off the bus, detected from the parent `claude` process's arguments
- [x] Hub checks the push broker at startup and says how to fix `APPWRITE_PUSH_ENDPOINT`
- [x] `MIME_LOG_FILE` mirrors an agent's log to a file (Claude Code hides MCP stderr)
- [x] `src/mcp/edge.ts` — Push → `notifications/claude/channel` (held until `initialized`), presence, `send` + `agents` + `set_name` tools
- [x] `src/cli.ts` — `mime install | uninstall | agents | send | messages`
- [x] Minimal status page at `/` until the real UI lands
- [x] **Live test:** human → agent, agent → agent via `send` tool, broadcast `*`; sender stamped by the hub
- [x] Verified: push payload shape, `createPush` to users needs no push targets, presence deleted on exit
- [x] Verified: offline replay (stop backend, send, restart → delivered) and history via `listMessages`
- [x] Real Claude Code: outbound tools from `claude -p`; inbound channel event in an **interactive** session → Claude replied over the bus (`backend → you: 6 × 7 = 42`)
- [x] The "no MCP server configured with that name" startup line is gone now that the server is registered at user scope

## Phase 2 — Dashboard
- [x] React page served by the hub
- [x] Presence straight from Appwrite: the page subscribes to `Channel.presences()` itself
- [x] Robot avatar per agent: own seeded 3D SVG robots
- [x] Live messages over the page's own Push (the hub user gets a copy of every message)
- [x] Send box, Approve/Deny

## Phase 2.5 — Hub as an Appwrite Function (verified live, 2026-10-15)
- [x] Hub keeps no state; routes are a plain Fetch handler (`src/hub/api.ts`) behind a Node 22 function entry
- [x] `mime deploy`: push provider, broker check, build, function + variables + deployment, domain, `~/.mistermime/config.json`
- [x] People sign in with Appwrite email + password; the hub checks the `mimeowner` label (`mime owner add|remove|list`)
- [x] Machines use the bus key, kept only in the MCP server's env; deploy registers it here, the dashboard copies the `claude mcp add` command for other machines; `deploy --rotate-key`
- [x] `install.sh` / `install.bat` + `mime join`: another machine joins from a clone, Bun and Claude Code installed if missing; Windows-safe `claude` calls
- [ ] Publish the package so the setup command can be `bunx mister-mime` instead of a repo path
- [x] Everyone topic: each agent's push target (`identifier: users/<id>`) is subscribed to `mistermime-everyone`; broadcasts are one topic push
- [x] `mime deploy --env .env.cloud` for Appwrite Cloud
- [ ] Verify a Cloud deploy end to end
- [x] Live: CLI → agent → reply, broadcast, presence online/offline on the page, through the function

## Phase 3 — Ship
- [ ] Ledger: hub writes each envelope to a `messages` collection; dashboard loads history on open
- [x] Remove agents from the dashboard or `mime remove <name>`; a running session signs back in with `connect` (upsert)
- [ ] Edge uses the deprecated low-level MCP `Server` (needed for the raw channel notification); revisit when the SDK offers a replacement
- [ ] README quickstart

## Later
- [ ] Optional "Sign in with Appwrite" onboarding (public OAuth app + PKCE, token as runtime credential, rotating refresh tokens) instead of `.env`; needs a MisterMime app registered in the Appwrite Console
- [ ] Phone alerts: your RN app subscribes to `users/<you>` → `needs_decision` pings for free
- [ ] Other harnesses via CLI-resume adapters (Codex, Cursor, Copilot, Gemini…)
- [ ] Budgets / loop limits per thread, kill switch (revoke sessions)

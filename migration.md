# Migrating MisterMime to Go

This maps every component on the `appwrite-messaging` branch (Bun + TypeScript, about 3.3k lines) to
a Go equivalent. It covers what each part does now, which Appwrite APIs and protocols it depends on,
what the Go version would be, and where the risks are.

Appwrite stays the backend in this plan: agents are Appwrite users, delivery is Appwrite Push
(MQTT 5), and presence is Appwrite Realtime. Only the code that runs ours moves to Go. Replacing
Appwrite Push with our own broker is a separate decision, covered under "Option B".

---

## 1. What runs today

```
                         ┌──────────────── user's machine ────────────────┐
 Claude Code session ──stdio MCP──▶ edge (src/mcp/edge.ts, bun process per session)
        ▲  notifications/claude/channel     │  HTTP + x-mime-key / x-mime-agent
        └───────────────────────────────────┤
                                            │  MQTT 5 over WSS (Push)   ── receive
                                            │  Realtime WebSocket       ── presence
 mime CLI (src/cli.ts, src/deploy.ts) ──────┤  HTTP + bus key / Appwrite API key (deploy, owner)
                         └──────────────────┼──────────────────────────────┘
                                            ▼
          Appwrite Function `mistermime-hub` (src/hub/function.ts → src/hub/api.ts, Node 22)
            ├ /api/*   stateless JSON API (holds the per-execution Appwrite key)
            └ /*       serves the React dashboard (src/hub/ui, bundled by Bun)
                                            │
                                            ▼
          Appwrite project: Users · Messaging (Push provider, topic, targets) · Presences · Realtime
```

There are **four runtime components**:

| # | Component | Runs where | Entry | Lifetime |
|---|---|---|---|---|
| 1 | Hub API | Appwrite Function (Node 22) | `src/hub/function.ts`, `src/hub/api.ts` | per request, stateless |
| 2 | Dashboard | browser, files served by the hub | `src/hub/ui/*` | long-lived page |
| 3 | MCP edge | user's machine, one per Claude Code session | `src/mcp/edge.ts` | lifetime of the session |
| 4 | CLI + deploy | user's machine | `src/cli.ts`, `src/deploy.ts` | one command |

They share a library layer in `src/lib/*`.

---

## 2. Component inventory

### 2.1 Shared library (`src/lib`)

| File | Responsibility | Appwrite / OS surface | Used by |
|---|---|---|---|
| `envelope.ts` | `Envelope {id, from, to, thread, intent, body, ts}`, `INTENTS`, `EVERYONE="*"`, `HUMAN="you"`. `parsePush` finds the envelope in `data.mime` (JSON string, up to 3 levels deep) or builds one from a plain notification `{messageId, notification:{title,body}}` | none (pure) | hub, edge, UI |
| `messages.ts` | `envelope()` builds a message (uuid, default thread `direct`, default intent `ask`). `deliver()` calls `messaging.createPush({topics, users, title, body≤180, data:{mime}})`. `history()` reads `listMessages` (push, newest 50) and maps it back to envelopes | Messaging: createPush, listMessages | hub |
| `agents.ts` | Agent = user `mm-<name>` with labels `mistermime` plus `agent` or `hub`. Name rule `^[a-z0-9][a-z0-9_-]{0,31}$`, `hub` reserved. `createCredentials`: ensure user, join the everyone topic, delete old sessions, create a session and a 1-hour JWT. `joinEveryone`: push target `identifier: users/<id>` plus a subscriber on `mistermime-everyone`. `hubJwt`, `refreshJwt`, `listAgents`, `agentExists`, owner add/remove/list (label `mimeowner`), `removeAgent` | Users: get/create/updateLabels/list/delete, deleteSessions, createSession, createJWT, createTarget. Messaging: createSubscriber | hub, CLI, deploy |
| `presence.ts` | `announce`: agent upserts presence `mm-<name>` over Realtime (status, meta `{harness,cwd,pid}`, read permission for `users`). `listPresence`: server lists presences | Realtime upsertPresence (client). Presences.list (server) | edge, hub |
| `provision.ts` | `ensurePushProvider` (reuse any `appwrite` provider, otherwise create `mistermime-push`, qos 1, expiry 7 days). `ensureEveryoneTopic` | Messaging: listProviders, createAppwriteProvider, getTopic, createTopic | deploy |
| `appwrite.ts` | `serverClient` (Users, Messaging, Presences, Functions, Proxy with an API key). `agentClients`: two web-SDK clients, Push with the session secret and a stable `pushClientId`, Realtime with the JWT | node-appwrite, appwrite (web) | all |
| `shim.ts` | Fakes the browser (`navigator.product`, `window`, in-memory storage) so the web SDK and mqtt.js run under Bun | — | edge, deploy |
| `hub-client.ts` | Typed HTTP client: `connect`, `refreshJwt`, `send`, `agents`, `remove`, `messages`. Headers `x-mime-key` and `x-mime-agent` | fetch | edge, CLI |
| `config.ts` | Reads `MIME_HUB`/`MIME_KEY` from `~/.claude.json` → `mcpServers["mister-mime"].env`, or from the process env. `registerMcp` runs `claude mcp remove/add --scope user` | fs, `claude` binary | edge, CLI, deploy |
| `env.ts` | Loads `APPWRITE_*` (`.env` or `--env <file>`), and works out the functions domain for localhost | fs, env | CLI, deploy |
| `naming.ts` | Default agent name = `<folder>-<git branch>`, run through `toAgentName` | `git` binary | edge |

**Go mapping:** one module with these internal packages:

```
internal/envelope   envelope.ts           pure; easy port, table tests from real push payloads
internal/bus        messages.ts + agents.ts + provision.ts + presence.ts (server side)
internal/appwrite   thin wrapper over github.com/appwrite/sdk-for-go
internal/hubclient  hub-client.ts         net/http
internal/config     config.ts + env.ts    encoding/json on ~/.claude.json, os/exec "claude"
internal/naming     naming.ts             os/exec "git"
```

`shim.ts` goes away in Go. It exists only to run a browser SDK under Bun.

### 2.2 Hub API (`src/hub/api.ts`, `src/hub/function.ts`)

The hub is stateless. Every request rebuilds the Appwrite client from the per-execution key in the
`x-appwrite-key` header.

**Auth**
- `Authorization: Bearer <jwt>`: a dashboard user. The hub calls `Account.get()` with that JWT and
  requires the `mimeowner` label.
- `x-mime-key`: a machine. The key is compared to `MIME_KEY` in constant time (sha256 digests with
  `timingSafeEqual`). If `x-mime-agent` is also present (and is a valid name), the caller is that
  agent. Otherwise the caller is the human.

**Routes**

| Route | Caller | Does |
|---|---|---|
| `GET /api/config` | public | `{endpoint, projectId}` for the sign-in page |
| `GET /api/agents` | any | `listAgents` joined with `listPresence` → `[{name, online, presence}]` |
| `GET /api/access` | human | `{endpoint, projectId, pushEndpoint, jwt}` for the hub user, so the page can subscribe to Appwrite directly |
| `POST /api/connect` | any key holder | `{name, pid}`. `freeName` adds `-2`, `-3`… if another live pid holds the name. Then `createCredentials` → `ConnectResponse` (session secret, JWT, `pushClientId = mime-<name>`) |
| `POST /api/token` | agent | `{sessionId}` → new JWT |
| `POST /api/send` | agent or human | `from` comes from the caller, never from the body. Returns 410 if the agent was removed. Recipients: `*` → everyone topic; `you` → hub user; otherwise `[to, hub]` (404 if `to` doesn't exist). Then `deliver`. A push failure returns 502 |
| `GET /api/messages` | any | `history()` |
| `GET /api/setup` | human | `{key, edge}` for the "copy setup command" button |
| `DELETE /api/agents/:name` | human | `removeAgent` |
| `GET /*` (non-API) | public | static dashboard files, limited to the bundle's file list. `index.html` is `no-cache`; other files are immutable |

**Environment:** `MIME_KEY`, `MIME_ENDPOINT`, `MIME_PUSH_ENDPOINT`, `MIME_PUSH_PROVIDER`,
`MIME_EDGE`, plus Appwrite's `APPWRITE_FUNCTION_API_ENDPOINT` and `APPWRITE_FUNCTION_PROJECT_ID`.

**Go mapping:** `cmd/hub` (or `internal/hub`), a `net/http` `ServeMux` with method patterns
(`"POST /api/send"`, `"DELETE /api/agents/{name}"`, Go 1.22+). Use `crypto/subtle.ConstantTimeCompare`
for the key check and `embed.FS` + `http.FileServerFS` for the dashboard. Two ways to deploy it:

- **A1, Appwrite Function on the Go runtime.** Appwrite's Go runtime calls
  `func Main(Context openruntimes.Context) openruntimes.Response`. Write a small adapter that turns
  `Context.Req` into an `*http.Request`, runs it through the mux with an `httptest.ResponseRecorder`, and
  returns the result. This keeps `mime deploy` and the function domain working as they do now. Check
  that the Go runtime can serve the static bundle: the bundle size and binary responses (`res.text`
  is used today; Go would need `Binary`).
- **A2, a standalone service** (`hub` binary or container) using a long-lived API key from env
  instead of `x-appwrite-key`. Simpler to run locally and to test. Deploy then needs a host, so it no
  longer comes for free.

Recommendation: write the handler once as a plain `http.Handler` and add both thin entrypoints. A1 is
the default for parity.

### 2.3 MCP edge (`src/mcp/edge.ts`)

This is the most involved component, and the one where Go helps the most: a single static binary
replaces `bun + node_modules + shim`.

**What it does, step by step:**
1. On start, it inspects the parent process's args (`ps -o args= -p $PPID`). It joins the bus only if
   they contain `--channels`/`--dangerously-load-development-channels ... server:mister-mime` and not
   `-p`/`--print`.
2. It runs an MCP stdio server with capabilities `{experimental: {"claude/channel": {}}, tools: {}}`
   and `instructions` text.
3. **join(name):** `POST /api/connect` → credentials. Then:
   - **Push:** an MQTT 5 client over WSS to the push endpoint, authenticated with the **session
     secret**, with client id `mime-<name>` (stable, so the broker replays QoS 1 messages missed while
     offline). It subscribes to `users/<userId>` with retry and drops messages from itself.
   - **Realtime:** a WebSocket authenticated with the **JWT in the URL**. It upserts presence and
     keeps the socket open. Closing the socket deletes the presence.
   - The JWT is refreshed every 45 minutes through `/api/token`.
4. Channel events are held until `initialized`, then sent as the custom notification
   `notifications/claude/channel` with `{content: body, meta: {from,to,thread,intent,id}}`.
5. **Tools:** `send`, `agents`, `set_name`, `connect`. Each call first runs `ensureJoined()`, and
   concurrent sign-ins share one in-flight join.
6. When stdin closes, the process exits, which drops presence. `MIME_LOG_FILE` mirrors stderr to a
   file.

**Go mapping**

| Concern | Go choice | Notes / risk |
|---|---|---|
| MCP stdio server | `github.com/modelcontextprotocol/go-sdk` (official) or `github.com/mark3labs/mcp-go` | **Risk:** needs an *experimental capability* and a *custom server→client notification method*. Check the SDK lets you send arbitrary notifications (mcp-go has `SendNotificationToClient`). If it doesn't, write the JSON-RPC over stdio by hand; it is about 150 lines for initialize, tools/list, tools/call and notifications |
| Push (MQTT 5 over WSS) | `github.com/eclipse/paho.golang` (`autopaho`) with a WebSocket dialer | **Risk:** the web SDK hides how Appwrite Push authenticates: the CONNECT username/password or properties, the URL path/query, and the topic format. Capture one CONNECT from the current Bun edge (log mqtt.js options, or Wireshark on `ws://localhost:9620`) and copy it. Keep `CleanStart=false`, a session expiry, QoS 1 and the stable client id, or offline replay stops working |
| Realtime presence | `github.com/coder/websocket` or `gorilla/websocket` with a hand-written Appwrite Realtime client | **Risk:** there is no official Go Realtime client, and `upsertPresence` is new. Copy the frames the web SDK sends (`/v1/realtime?project=…&channels[]=…`, JWT in the URL, `ping` heartbeat, the presence message shape). Reconnect must re-send the presence |
| Process-parent check | `os/exec` `ps`, or `github.com/shirou/gopsutil/v4/process` | gopsutil also works on Windows |
| Concurrency | a goroutine per transport; a `sync.Mutex` plus a single-flight (`golang.org/x/sync/singleflight`) for join; `context` for shutdown | |
| Logging | `log/slog` to stderr, optionally teed to `MIME_LOG_FILE` | stdout must stay MCP-only |

Registration changes from `claude mcp add ... -- bun /path/edge.ts` to
`claude mcp add ... -- /path/mime-edge`, or `mime edge` if the edge becomes a subcommand of the
CLI binary. One binary is simpler.

### 2.4 CLI and deploy (`src/cli.ts`, `src/deploy.ts`)

**Commands:** `deploy [--rotate-key]`, `owner add|remove|list`, `dashboard`, `install`, `uninstall`,
`agents`, `send <to> <text> [--intent]`, `messages`, `remove <name>`, and the global `--env <file>`.
`owner add` reads a password without echoing it.

**Deploy pipeline:**
1. `ensurePushProvider`
2. `checkPushBroker`: a Push subscribe as the hub user within 6 s, otherwise a warning
3. `ensureEveryoneTopic`, then join the hub and every existing agent to the topic
4. **build:** `Bun.build` the function (Node ESM `main.js`) and the UI (`index.html` → `ui/`), then
   `tar.gz` them
5. Create or update function `mistermime-hub` (runtime, `execute: any`, scopes list, timeout 30 s)
6. Set secret variables (`MIME_KEY` is reused unless `--rotate-key`)
7. `createDeployment`, then poll until `ready`
8. Find or create the function domain rule (`mistermime-<project>.<functionsDomain>`)
9. `registerMcp`

**Go mapping:** `cmd/mime` using `flag` or `spf13/cobra`. Use `golang.org/x/term.ReadPassword` for the
password, and `archive/tar` + `compress/gzip` for the bundle. The build step changes:

- Go hub on the Go runtime: upload **Go source** (Appwrite builds it), or cross-compile with
  `GOOS=linux GOARCH=amd64` if the runtime accepts a prebuilt binary. Check which one it accepts.
- **The UI still needs a JS build** (React + TSX). Either keep `bun build` (or `esbuild`) as a
  pre-step and `go:embed` the output, or commit `ui/dist`. Go can't drop the JS toolchain while the
  dashboard is React.
- The Runtime enum changes from `Node22` to a Go runtime (for example `go-1.23`).
- `checkPushBroker` reuses the Go Push client from the edge.

### 2.5 Dashboard (`src/hub/ui`)

React 19 + Appwrite web SDK, about 1.9k lines. **It stays in TypeScript.** Only how it is served
changes. What it depends on from the backend:

- `auth.ts`: an Appwrite email/password session in the browser. `createJWT` is cached for 10 minutes
  and sent as a Bearer token. `GET /api/config` comes before sign-in.
- `hub.ts`: `GET /api/agents`, `/api/messages`, `/api/access`, `POST /api/send`, `GET /api/setup`,
  `DELETE /api/agents/:name`. Live data comes straight from Appwrite as the hub user: a Realtime
  `Channel.presences()` subscription and a Push subscription (QoS 0), with the JWT refreshed every
  45 minutes.
- `model.ts`: pure view logic (pending needs, unread, sparkline, traffic share, talking pairs).
- `components/*`: BusMap, Chat, HubMark, Icons, Overview, Robot, Sidebar, SignIn, TopBar. Pure UI.

**Contract to keep:** the JSON shapes `AgentStatus`, `Envelope` and `ConnectResponse`, the error
body `{error: string}`, and the status codes 401/403/404/410/502. Generate the TS types from Go
structs (`tygo`), or keep `src/lib/hub-client.ts` + `envelope.ts` as the hand-written contract and
add a Go contract test against them.

It imports `parsePush` and the presence types from `src/lib`, so those two files must stay in TS for
the UI even after the Go port. Move them under `src/hub/ui/lib/`.

---

## 3. Appwrite API surface the Go code must cover

| Area | Calls | Go SDK status (to verify) |
|---|---|---|
| Users | get, create, list (queries), delete, updateLabels, deleteSessions, createSession, createJWT, createTarget | in sdk-for-go |
| Messaging | createPush (topics, users, data), listMessages, listProviders, createAppwriteProvider, getTopic, createTopic, createSubscriber | `createAppwriteProvider` (the built-in MQTT push provider) is new. **Check it exists in sdk-for-go**; otherwise call REST directly |
| Presences | list (server), upsertPresence (client over Realtime) | **New API. Likely missing in the Go SDK.** Use REST plus a hand-written Realtime client |
| Account | get (with JWT) for the owner check | in sdk-for-go (`client.SetJWT`) |
| Functions | get, create, update, list/create/updateVariable, createDeployment, getDeployment | in sdk-for-go |
| Proxy | listRules, createFunctionRule | check |
| Push broker | MQTT 5 over WSS | paho.golang. Auth details to capture |
| Realtime | WebSocket, JWT auth, presence frames | hand-written |

The TS side pins `node-appwrite 30.0.0-rc.2` / `appwrite 28.2.0-rc.7`, both release candidates.
Assume the Go SDK lags behind these and plan a small `internal/appwrite/rest.go` fallback that signs
requests with `X-Appwrite-Project` / `X-Appwrite-Key` / `X-Appwrite-JWT`.

---

## 4. Target layout

```
go.mod                         module github.com/<you>/mistermime
cmd/mime/main.go               CLI: deploy, owner, agents, send, messages, remove, install, uninstall, edge
cmd/hub/main.go                standalone hub (A2)
function/main.go               Appwrite Go-runtime entry (A1): adapter → internal/hub.Handler
internal/envelope/             Envelope, intents, ParsePush
internal/bus/                  agents, messages, provision, presence (server side)
internal/appwrite/             SDK wrapper + REST fallback
internal/push/                 MQTT 5/WSS client for Appwrite Push
internal/realtime/             Appwrite Realtime client + presence
internal/edge/                 MCP stdio server, channel notifications, tools, join/leave
internal/hub/                  http.Handler, auth, routes, embedded UI
internal/hubclient/            typed client for the hub
internal/config/               ~/.claude.json, .env, claude mcp add/remove
internal/naming/               folder-branch default name
web/                           the React dashboard (moved from src/hub/ui), built to web/dist → go:embed
```

---

## 5. Migration order

Each step ships on its own. The TS and Go pieces talk over the same HTTP contract and the same
Appwrite records, so they can run side by side.

1. **Contract first.** Write `internal/envelope` and the JSON types. Add golden tests from real push
   payloads and `listMessages` records (dump them from the current hub). Check that every shape
   `findEnvelope` accepts also parses in Go.
2. **Hub in Go (A2 locally, then A1).** Port `api.ts` and `lib/{agents,messages,presence,provision}`
   server-side. Run the existing Bun edge and CLI against it with `MIME_HUB=http://localhost:…`. That
   checks the contract against real clients.
3. **CLI in Go** (everything but `deploy`). Pure HTTP to the hub plus the Appwrite API key for `owner`.
4. **Push client spike.** Capture the Bun edge's MQTT CONNECT, then reproduce it with paho. Pass
   criteria: messages arrive, and QoS 1 replay works after a restart with the same client id.
5. **Realtime presence spike.** Upsert presence from Go. Pass criteria: the dashboard shows the agent
   online, and offline within seconds of `kill`.
6. **Edge in Go.** MCP server plus 4 + 5. Test in a real interactive session started with the
   channel flag: inbound channel event, `send`, `set_name` with a name collision (`-2`), `connect`
   after `mime remove`.
7. **Deploy in Go.** Provisioning, the UI build pre-step, function upload for the Go runtime, domain,
   `registerMcp` pointing at the Go binary.
8. **Remove** `src/**/*.ts` except `web/`. Drop `node-appwrite`, `@modelcontextprotocol/sdk`, `mqtt`
   and the shim. Update `setup.md` (`go install` / release binaries instead of `bun install`).

---

## 6. Behaviors that must survive the port (test checklist)

- [ ] The sender is always stamped by the hub from the caller. The body's `from` is ignored
- [ ] `*` goes through one topic push. `you` reaches the hub user only. Direct messages also copy the hub user
- [ ] A name is taken only by a *live* presence with a *different* pid. A suffix keeps the result at 32 characters or fewer
- [ ] Old sessions are deleted on connect. Push uses the session; Realtime uses the JWT (the presence frame can beat a session-auth message)
- [ ] Stable `mime-<name>` push client id + QoS 1 + 7-day expiry → offline replay
- [ ] Channel events are held until MCP `initialized`
- [ ] Sessions without the channel flag, or with `-p`, never join (they would ack and drop messages)
- [ ] A removed agent's `send` returns 410, and the `connect` tool recreates it
- [ ] A plain Console push (no envelope) arrives as a message from `you`
- [ ] Constant-time bus-key check. The API key never reaches the browser. `/api/setup` and `/api/access` are for owners only
- [ ] Static serving only allows files in the bundle (no path traversal)
- [ ] `--rotate-key` changes `MIME_KEY`. Otherwise the key is reused across deploys
- [ ] The presence record disappears when the edge exits (stdin close → exit → socket close)

---

## 7. Option B: put back our own Go broker

`main` still has the earlier Go MQTT 5 broker (`internal/mqtt/{codec,packets,server}.go`,
`cmd/broker`; removed from this branch in `18c7f03`). It could replace Appwrite Push. That gives full
control over auth and topics, removes the Push-auth reverse-engineering, and makes local dev simple.
The cost is running our own offline queue (QoS 1 session state), persistence, TLS/WSS, history (today
`listMessages` provides it for free) and presence (today Appwrite Realtime). It is a bigger change in
product scope than a language port. Do the plan above first. Revisit this only if Appwrite Push or
Realtime turns out to be the bottleneck.

---

## 8. Open questions

1. Hub on Appwrite's Go function runtime (A1) or as our own service (A2)? It affects `deploy` and
   whether the hub keeps getting a per-execution key.
2. Does `sdk-for-go` support `createAppwriteProvider`, presences and `createFunctionRule` at the
   version we need, or do we keep a REST fallback?
3. Which MCP Go SDK supports custom notifications and experimental capabilities, or do we
   hand-write the stdio JSON-RPC?
4. How should the binary be distributed for other machines: `go install`, GitHub releases, or
   Homebrew? This replaces the "publish so setup can be `bunx mister-mime`" todo.

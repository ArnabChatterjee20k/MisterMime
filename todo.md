# MisterMime — Build Plan (layer by layer)

Built in dependency order: each layer leans on the ones above it. Legend:
`✅ done` · `[ ] todo` · `» ` dependency/ordering note.

---

## Layer 0 — Foundations (done)

- ✅ MQTT 5 wire library (`internal/mqtt`: codec, packets, server)
- ✅ Pluggable `Handler` interface (utopia-style) + default `Broker`
- ✅ Broker entrypoint (`cmd/broker`)
- ✅ Unit + integration tests (codec, packets, matching, real-socket delivery)
- ✅ Node MCP edge (inbound channel push) + `mime` CLI (send/tail)
- [ ] Config loading (env + file) shared by broker/edge/dispatcher
- [ ] Structured logging (leveled, JSON option) across all binaries
- [ ] Graceful shutdown (drain connections, close listeners)

---

## Layer 1 — Broker: Auth & Identity

> The first gate. Everything downstream (ACLs, stamped identity, audit) needs it.

- [ ] Token model: issue/store tokens → identity (agent id, team, role)
- [ ] CONNECT auth: validate username/password **and** v5 enhanced auth (auth-method/auth-data)
- [ ] Reject unauthenticated CONNECT (`ReasonNotAuthorized`), close socket
- [ ] Map token → `Connection.Identity` + `Connection.Prefix` (isolation key)
- [ ] **Server-stamped sender**: identity comes from the token, never the message body
- [ ] Token revocation (feeds the kill switch in Layer 3)
- [ ] Token store backend (start: file/SQLite; pluggable)
- [ ] Tests: accept/deny, spoofed-sender rejection, revoked-token refusal

---

## Layer 2 — Broker: Ledger & Durability

> The durable record. "Persist before deliver" so nothing is lost offline.

- [ ] SQLite message log (schema: id, thread, sender, recipient, intent, body, refs, status, ts)
- [ ] Write-ahead: persist in `OnPublish` **before** fan-out
- [ ] Message id + per-thread monotonic sequence
- [ ] Message state machine: `pending → delivered → handled`
- [ ] Offline queue per subscriber (store when no live subscriber matches)
- [ ] QoS 1 end-to-end: deliver at QoS 1, track in-flight, handle PUBACK, retransmit on reconnect
- [ ] Session persistence: honor `cleanStart=false` + session expiry; resume cursor
- [ ] Replay on reconnect: drain queued messages in order
- [ ] **Idempotency/dedup** by message id (replay must not double-deliver)
- [ ] Dead-letter: messages never acked past TTL → DLQ topic/table
- [ ] Retained messages (needed for presence in Layer 3)
- [ ] Tests: crash/restart durability, offline→drain, dedup, DLQ

---

## Layer 3 — Broker: Routing, Perms, Presence & Limits

> Policy on top of the ledger.

- [ ] Topic ACLs: per-identity publish/subscribe allowlists (grant/deny in `OnSubscribe`, drop in `OnPublish`)
- [ ] Presence: retained `agents/<id>/status` + MQTT **last-will** (online/offline)
- [ ] Shared subscriptions (`$share/...`) for the task queue
- [ ] Claim + lease: exactly-one-taker on `team/<p>/tasks`, lease expiry → redelivery
- [ ] Per-thread **turn/loop limits** (stop A↔B ping-pong + fan-out amplification)
- [ ] **Budgets**: token/$/message caps per thread **and** per time window, hard stop
- [ ] Rate limiting / flood protection (per connection)
- [ ] **Kill switch**: one command revokes token(s), pauses/drains everything
- [ ] Message envelope schema + version field (forward-compat)
- [ ] Tests: ACL enforcement, presence transitions, claim contention, budget cutoff, kill switch

---

## Layer 4 — Broker: MQTT 5 completeness & transports

> Harden the protocol surface; add what the dashboard/remote needs.

- [ ] Keep-alive reaping (close clients silent past keepAlive×1.5 → last-will fires)
- [ ] Topic alias, maximum packet size, receive maximum
- [ ] WebSocket transport (browser/dashboard clients)
- [ ] TLS transport
- [ ] Telemetry/metrics hooks (packets, connections, subs, delivery counts)
- [ ] (Decide) QoS 2 (PUBREC/REL/COMP) — likely skip; document the choice

---

## Layer 5 — MCP edge: Connection & Channel push

> The thin per-session stdio bridge (Node now; maybe Go later — needs channel-capability spike).
> Inbound delivery is a **swappable edge** (see "Delivery transports" after L7); channels is the primary one.

- [ ] Connect to broker **with token** (not anonymous)
- [ ] Reconnect/backoff; surface broker-down state
- [ ] Subscribe to this agent's topics (inbox, team broadcast/tasks/contract)
- [ ] **Lifecycle gating**: buffer channel pushes until MCP `initialized`, then flush
- [ ] **Payload-as-untrusted-data**: delimit/escape body before it becomes a `<channel>`
- [ ] Inbound **sender gating** + per-thread budget check at the edge
- [ ] Carry `sender`/`thread`/`intent`/`id` as channel `meta`
- [ ] Tests: handshake, buffered-before-init, delimiting, reconnect

---

## Layer 6 — MCP edge: Tools (agent's outbound/reply path)

> Inbound via channel, outbound via tools. Identity stamped here too.

- [ ] `send(to, body, intent?, thread?)` → publish; **server-stamped sender**
- [ ] `inbox()` → pull unread (for pull-mode clients / catch-up)
- [ ] `ack(id)` → flip `pending → delivered` in ledger
- [ ] `claim(topic)` → take a shared-queue task (lease)
- [ ] **Action boundary**: a tool call can request work but never authorize a privileged host action on its own
- [ ] Local cache / outbox: dedupe inbound, queue outbound while broker down
- [ ] Tests: send round-trip, ack state change, claim exclusivity, offline outbox

---

## Layer 7 — Session management & Dispatcher (Go supervisor)

> Where goroutines+channels belong: headless/always-on agents Go actually owns.

- [ ] Session ↔ agent identity registry (who is which `MIME_AGENT`)
- [ ] SessionStart hook: drain offline queue when a Claude Code session reconnects
- [ ] Dispatcher: start/resume offline sessions via `claude -p --resume`
- [ ] Supervisor: one goroutine + channel per managed headless agent; restart policy
- [ ] **Human gate on session initiation** (starting/resuming is tighter than delivering)
- [ ] Presence announce/last-will wiring from the edge
- [ ] Provisioning: token issuance per agent, **`.mcp.json` generation**, `mime up` launch wrapper
- [ ] Tests: drain-on-reconnect, resume dispatch, supervisor restart

---

## Delivery transports (swappable edge)

> The broker / ledger / ACL layers never change with transport. Delivery is chosen
> per participant by capability. Inbound varies; **outbound is always MCP tools**
> (`send`/`ack`/`claim`), regardless of how messages arrive.

**Inbound transports**
- [x] **MCP channels** — *primary* (Claude Code). Sanctioned; per-session stdio; proven end-to-end. ✅
- [ ] **UDS cross-session** — *alternative* (Claude Code). Central + addressable by pid/socket (solves channels' no-addressing limit); **undocumented/reverse-engineered**; needs peer-token scavenged from `~/.claude`. **» VERIFY the socket path + capability-file token scheme against current Claude Code (2.1.288) before relying on it.**
- [ ] **CLI resume** — *fallback* (offline sessions + non-Claude harnesses). Spawn the vendor CLI to resume the exact session; message on **stdin**.
- [ ] **Native SDK subscribe** — SDK agents (coordinator/workers); no edge needed.

**Per-vendor adapter** = `discover(session_id)` + `resume_command()`. Reference table (from magents):

| Harness | Discovery source | Live transport | CLI-resume (message on stdin) |
|---|---|---|---|
| Claude Code | `~/.claude/sessions/{pid}.json` | channels (ours) / UDS | `claude -p --verbose --output-format stream-json --resume <id>` |
| Codex | `state_{n}.sqlite` → `threads` | framed UDS `ipc/ipc.sock` | `codex exec --json -C <cwd> resume <id> -` |
| Cursor | `state.vscdb` → `composerHeaders` | none | `cursor-agent -p --output-format stream-json --resume <id> --workspace <cwd>` |
| Copilot | `session-store.db` → `sessions` | none | `copilot --resume=<id> --output-format json` |
| Gemini | `~/.gemini/tmp/*/chats/*.json(l)` | none | `gemini --resume <id> --output-format stream-json` |
| Grok | `active_sessions.json` | none | `grok --cwd <cwd> --resume <id> --output-format streaming-json --prompt-file /dev/stdin` |
| OpenCode | `opencode.db` → `session` | none | `opencode run --format json --dir <cwd> --session <id>` |

- [ ] Transport-selection logic per participant (capability detection → pick channels | UDS | CLI-resume | SDK)
- [ ] Per-vendor binary overrides via env (`MIME_<VENDOR>_BIN`)
- [ ] **Safety:** message always to child **stdin**, never argv; session id as a discrete arg (no shell interpolation)
- [ ] Supervisor indirection for spawned CLIs (env isolation + handshake), like magents' `__supervise`

---

## Layer 8 — Coordinator (SDK agent, always-on)

- [ ] Subscribe natively; route tasks; summarize for the human
- [ ] Enforce loop limits; escalate `needs_decision`
- [ ] Holds **no privileged tools** (routes only)
- [ ] Runs under the Layer 7 supervisor

---

## Layer 9 — Management plane (HTTP API)

> Control + visibility. Needs its own auth.

- [ ] API auth (admin tokens, separate from bus tokens)
- [ ] Tokens: issue / list / revoke
- [ ] Agents: list + presence/status
- [ ] Threads: list / tail / full history
- [ ] Message log query (by thread/sender/time/state)
- [ ] ACL + budget + loop-limit config endpoints
- [ ] Kill switch endpoint
- [ ] Permission relay (approve an agent's privileged action remotely)
- [ ] Metrics + health/readiness
- [ ] Live updates to clients (SSE/WebSocket)

---

## Layer 10 — Frontend / Dashboard

- [ ] Auth/login
- [ ] Live thread view + message flow (realtime via WS/SSE)
- [ ] Per-agent status board (presence, current task)
- [ ] Thread history browser
- [ ] Controls: kill switch, approve `needs_decision`, permission relay
- [ ] Budgets/limits visibility + editing

---

## Cross-cutting (run throughout, not a final phase)

**Safety** (from the design doc)
- [ ] Server-stamped identity (L1/L6) · action boundary (L6) · payload-as-untrusted-data (L5)
- [ ] Capability scoping per agent (declared tool allowlists)
- [ ] Budgets + loop limits (L3) · claim leases (L3) · kill switch (L3/L9)
- [ ] Full audit trail (every message: who stamped it, which policy allowed it, delivery+ack)
- [ ] Permission relay (L9)

**Security / ops**
- [ ] TLS everywhere (L4/L9) · secret/token storage · input validation on every boundary

**Quality**
- [ ] Testing tiers: unit (done) → integration (broker+edge) → e2e (Go+Node+`claude`) → load
- [ ] `-race` in CI; `go vet` + linter
- [ ] CI pipeline (test/vet/lint/build) + release binaries

**Delivery**
- [ ] Config management (env + file, per component)
- [ ] Observability: structured logs, metrics (Prometheus?), basic tracing
- [ ] Packaging: static binaries, install script, optional Docker image
- [ ] Docs: README, architecture, runbook (kept minimal until stable)

---

## Future

- [ ] **A2A migration**: task states already borrow from A2A — swap transport without redesign
- [ ] Single-toolchain: port the MCP edge to Go (gated on the `claude/channel` capability spike)
- [ ] Remote participants (CI, render workers, monitoring) as first-class bus clients

---

## Suggested execution order

`L1 auth → L2 ledger → L3 routing/perms/presence/limits → L5 edge conn → L6 tools → L7 dispatcher → L8 coordinator → L9 API → L10 frontend`
(L4 broker-hardening slots in before L10 when the dashboard needs WS/TLS.)

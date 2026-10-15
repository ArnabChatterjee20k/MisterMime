import type { AgentStatus } from "../../../lib/hub-client";
import type { Envelope } from "../../../lib/messages";
import type { PresenceEvent } from "../hub";
import {
  clock,
  EVERYONE,
  lastHour,
  pluralize,
  robotStatus,
  sparkline,
  START_COMMAND,
  talkingPairs,
  trafficShare,
  type Need,
} from "../model";
import { BusMap } from "./BusMap";
import { ArrowUpRight, CheckIcon } from "./Icons";
import { HubMark } from "./HubMark";
import { Robot } from "./Robot";

type Props = {
  agents: AgentStatus[];
  messages: Envelope[];
  presence: PresenceEvent[];
  needs: Need[];
  motion: boolean;
  now: number;
  onAgent: (name: string) => void;
  onEveryone: () => void;
};

type ActivityItem = { id: string; who: string; text: string; ts: string; color: string };

function activity(messages: Envelope[], presence: PresenceEvent[]): ActivityItem[] {
  const fromMessages = messages.slice(-8).map((m) => ({
    id: m.id,
    who: m.from,
    text: `messaged ${m.to === EVERYONE ? "everyone" : m.to}: ${m.body}`,
    ts: m.ts,
    color: m.intent === "needs_decision" ? "#f5b544" : "#ededf0",
  }));
  const fromPresence = presence.map((p) => ({
    id: p.id,
    who: p.who,
    text: p.online ? "came online" : "went offline",
    ts: p.ts,
    color: p.online ? "#4ade80" : "#63636b",
  }));
  return [...fromMessages, ...fromPresence].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 5);
}

export function Overview({ agents, messages, presence, needs, motion, now, onAgent, onEveryone }: Props) {
  const online = agents.filter((agent) => agent.online);
  const recent = lastHour(messages, now);
  const threads = new Set(recent.map((m) => m.thread)).size;
  const decisions = needs.filter((need) => need.kind === "decision").length;
  const questions = needs.length - decisions;
  const needsSub = needs.length
    ? [decisions && pluralize(decisions, "decision"), questions && pluralize(questions, "question")].filter(Boolean).join(" · ")
    : "Nothing waiting";
  const summary = `${online.length} of ${agents.length} agents online. ${
    needs.length ? `${pluralize(needs.length, "thing needs", "things need")} you.` : "Nothing needs you."
  }`;

  if (agents.length === 0) {
    return (
      <div className="scroll">
        <div className="empty">
          <HubMark size={120} motion={motion} />
          <h1 className="title">No agents yet</h1>
          <p style={{ margin: 0 }}>
            Register MisterMime once with <code className="mono">bun run mime install</code>, then start a session in any repo.
            It joins the bus by itself, named after its folder and branch.
          </p>
          <code className="cmd" style={{ width: "100%" }}>{START_COMMAND}</code>
        </div>
      </div>
    );
  }

  return (
    <div className="scroll">
      <div className="page-head">
        <div>
          <h1 className="title">Overview</h1>
          <p className="subtitle">{summary}</p>
        </div>
        <button type="button" className="btn-primary" onClick={onEveryone}>
          Message everyone
        </button>
      </div>

      <div className="cards">
        <div className={needs.length ? "card coral" : "card"}>
          <span className="card-label">Needs you</span>
          <span className="card-value">{needs.length}</span>
          <span className="card-foot ellipsis">{needsSub}</span>
          <button
            type="button"
            className="arrow"
            aria-label="Open what needs you"
            onClick={() => (needs[0] ? onAgent(needs[0].message.from) : undefined)}
          >
            <ArrowUpRight color={needs.length ? "#FFFFFF" : "#C8C8CE"} />
          </button>
        </div>
        <div className="card">
          <span className="card-label">Online</span>
          <span className="card-value">
            {online.length}
            <small>/{agents.length}</small>
          </span>
          <div className="stack">
            {online.slice(0, 6).map((agent) => (
              <div key={agent.name}>
                <Robot seed={agent.name} size={22} status={robotStatus(agent)} motion={false} />
              </div>
            ))}
          </div>
          <button type="button" className="arrow" aria-label="Open the everyone channel" onClick={onEveryone}>
            <ArrowUpRight />
          </button>
        </div>
        <div className="card">
          <span className="card-label">Messages · last hour</span>
          <div className="value-row">
            <span className="card-value">{recent.length}</span>
            <div className="spark" aria-hidden="true">
              {sparkline(messages, now).map((count, index) => (
                <span key={index} style={{ height: Math.max(3, Math.min(30, count * 6)) }} />
              ))}
            </div>
          </div>
          <span className="card-foot">across all agents</span>
        </div>
        <div className="card">
          <span className="card-label">Active threads</span>
          <span className="card-value">{threads}</span>
          <span className="card-foot">in the last hour</span>
        </div>
      </div>

      <BusMap agents={agents} share={trafficShare(recent)} talking={talkingPairs(messages, now)} motion={motion} onOpen={onAgent} />

      <div className="two-col">
        <section className="panel" aria-label="Needs you">
          <h2>Needs you</h2>
          <div className="need-list">
            {needs.length === 0 && (
              <p className="muted-p" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <CheckIcon />
                All clear. Nothing is waiting on you.
              </p>
            )}
            {needs.slice(0, 3).map((need) => {
              const agent = agents.find((a) => a.name === need.message.from);
              return (
                <div key={need.message.id} className="need-row">
                  <Robot seed={need.message.from} size={34} status={robotStatus(agent)} motion={motion} />
                  <div className="row-text">
                    <span className="ellipsis" style={{ fontSize: 13.5, color: "#d4d4d8" }}>
                      <span className="strong">{need.message.from}</span> {need.message.body}
                    </span>
                    <span className="mono-dim">
                      {clock(need.message.ts)} · {need.kind === "decision" ? "needs decision" : "question"}
                    </span>
                  </div>
                  <button type="button" className="btn-ghost" onClick={() => onAgent(need.message.from)}>
                    Open
                  </button>
                </div>
              );
            })}
          </div>
        </section>
        <section className="panel" aria-label="Recent activity">
          <h2>Recent activity</h2>
          {activity(messages, presence).map((item) => (
            <div key={item.id} className="act-row">
              <span className="dot" style={{ width: 7, height: 7, background: item.color }} />
              <span className="ellipsis" style={{ flex: 1, minWidth: 0, fontSize: 13.5, color: "#d4d4d8" }}>
                <span className="strong">{item.who}</span> {item.text}
              </span>
              <span className="mono-dim" style={{ flexShrink: 0 }}>{clock(item.ts)}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

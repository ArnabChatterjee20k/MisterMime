import { useEffect, useState } from "react";
import type { AgentStatus } from "../../../lib/hub-client";
import { START_COMMAND, STATUS_COLOR, groupByEpic, robotStatus, statusText, type EpicMember, type Need, type View } from "../model";
import { BellIcon, BroadcastIcon, CheckIcon, ChevronDown, ChevronRight, GridIcon } from "./Icons";
import { HubMark } from "./HubMark";
import { Robot } from "./Robot";

type Props = {
  agents: AgentStatus[];
  view: View;
  onView: (view: View) => void;
  needs: Need[];
  unread: (name: string) => number;
  motion: boolean;
  query: string;
  setupCommand: (os: "unix" | "windows") => Promise<string>;
};

const NEED_REASON = {
  decision: { text: "Wants a decision", color: "#F2948A" },
  question: { text: "Asked you something", color: "#F5B544" },
};

export function Sidebar({ agents, view, onView, needs, unread, motion, query, setupCommand }: Props) {
  const [needsOpen, setNeedsOpen] = useState(false);
  const [copied, setCopied] = useState<{ os: "unix" | "windows"; state: "copied" | "failed" } | null>(null);

  useEffect(() => {
    if (!needsOpen) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && setNeedsOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [needsOpen]);

  const q = query.trim().toLowerCase();
  const shown = agents.filter((agent) => !q || agent.name.includes(q));
  const { epics, rest } = groupByEpic(shown);
  const plain = (list: AgentStatus[]): EpicMember[] => list.map((agent) => ({ agent, role: null }));
  const groups = [
    ...epics.map(({ epic, members }) => ({ key: `epic:${epic}`, title: epic, empty: "", list: members })),
    { key: "online", title: "Online", empty: "No one online", list: plain(rest.filter((agent) => agent.online)) },
    { key: "offline", title: "Offline", empty: "No one offline", list: plain(rest.filter((agent) => !agent.online)) },
  ];
  const online = agents.filter((agent) => agent.online).length;
  const current = (name: string) => view.kind === "agent" && view.name === name;

  return (
    <aside className="side" aria-label="Agents">
      <div className="side-inner">
        <div className="brand">
          <HubMark size={36} motion={motion} />
          <div className="brand-name">MisterMime</div>
        </div>

        <button type="button" className="nav" aria-current={view.kind === "overview" ? "page" : undefined} onClick={() => onView({ kind: "overview" })}>
          <GridIcon />
          <span className="nav-label">Overview</span>
        </button>
        <button type="button" className="nav" aria-current={view.kind === "everyone" ? "page" : undefined} onClick={() => onView({ kind: "everyone" })}>
          <BroadcastIcon />
          <span className="nav-label">Everyone</span>
          <span className="count">{online}</span>
        </button>

        <div className="menu-wrap">
          {needsOpen && <button type="button" className="backdrop" aria-label="Close menu" tabIndex={-1} onClick={() => setNeedsOpen(false)} />}
          <button type="button" className="nav" aria-expanded={needsOpen} aria-haspopup="menu" onClick={() => setNeedsOpen((open) => !open)}>
            <BellIcon />
            <span className="nav-label">Needs you</span>
            <span className="badge" style={{ background: needs.length ? "#c8483f" : "#1c1c22", color: needs.length ? "#fff" : "#a1a1aa" }}>
              {needs.length}
            </span>
            <ChevronDown />
          </button>
          {needsOpen && (
            <div className="menu" role="menu" aria-label="Agents that need you">
              {needs.length === 0 && (
                <div className="menu-empty">
                  <CheckIcon />
                  All clear. Nothing is waiting on you.
                </div>
              )}
              {needs.map((need) => {
                const agent = agents.find((a) => a.name === need.message.from);
                return (
                  <button
                    key={need.message.id}
                    type="button"
                    role="menuitem"
                    className="menu-item"
                    onClick={() => {
                      setNeedsOpen(false);
                      onView({ kind: "agent", name: need.message.from });
                    }}
                  >
                    <Robot seed={need.message.from} size={30} status={robotStatus(agent)} motion={motion} />
                    <div className="row-text">
                      <span className="row-name ellipsis" style={{ fontSize: 13 }}>{need.message.from}</span>
                      <span className="ellipsis" style={{ fontSize: 11.5, color: NEED_REASON[need.kind].color }}>
                        {NEED_REASON[need.kind].text}
                      </span>
                    </div>
                    <ChevronRight />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {groups.map((group) => (
          <div key={group.key} style={{ display: "contents" }}>
            <div className="group-title">
              {group.title} · {group.list.length}
            </div>
            {group.list.length === 0 && <div className="group-empty">{group.empty}</div>}
            {group.list.map(({ agent, role }) => {
              const status = robotStatus(agent);
              const count = unread(agent.name);
              return (
                <button
                  key={agent.name}
                  type="button"
                  className="agent-row"
                  aria-current={current(agent.name) ? "page" : undefined}
                  aria-label={`${agent.name}${role ? `, ${role}` : ""}, ${statusText(agent)}${count ? `, ${count} unread` : ""}`}
                  onClick={() => onView({ kind: "agent", name: agent.name })}
                >
                  <div className="avatar">
                    <Robot seed={agent.name} size={38} status={status} motion={motion} />
                    <span className="status" style={{ background: STATUS_COLOR[status] }} />
                  </div>
                  <div className="row-text">
                    <span className="row-head">
                      <span className="row-name ellipsis" style={{ color: agent.online ? "#ededf0" : "#a1a1aa" }}>{agent.name}</span>
                      {role && <span className={`role-tag role-${role}`}>{role}</span>}
                    </span>
                    <span className="row-sub ellipsis">
                      {(agent.presence?.meta.harness ?? "Claude Code") + " · " + statusText(agent)}
                    </span>
                  </div>
                  <span className="badge" style={{ background: "#8b9bff", color: "#09090b", visibility: count ? "visible" : "hidden" }}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        ))}

        <div className="connect-card">
          <div>
            <span style={{ fontWeight: 500 }}>Start a session on the bus</span>
            <code className="cmd">{START_COMMAND}</code>
            <span style={{ color: "var(--dim)", fontSize: 12.5 }}>
              New machine? Clone the repo there, then run the setup command from its folder. It installs Bun and Claude Code if needed.
            </span>
            {(["unix", "windows"] as const).map((os) => (
              <button
                key={os}
                type="button"
                className="join-button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(await setupCommand(os));
                    setCopied({ os, state: "copied" });
                  } catch {
                    setCopied({ os, state: "failed" });
                  }
                  setTimeout(() => setCopied(null), 2500);
                }}
              >
                {copied?.os === os
                  ? copied.state === "copied" ? "Copied setup command" : "Couldn't copy"
                  : os === "windows" ? "Copy setup command for Windows" : "Copy setup command for Mac / Linux"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}

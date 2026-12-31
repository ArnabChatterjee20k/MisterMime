import type { ReactNode } from "react";
import type { AgentStatus } from "../../../lib/hub-client";
import type { Envelope } from "../../../lib/messages";
import { ago, type Epic, type Team } from "../epics";
import type { HubStatus, PresenceEvent } from "../hub";
import { EVERYONE, pluralize } from "../model";
import { AgentLink } from "./AgentLink";
import { ConnectCard, type SetupCommand } from "./ConnectCard";
import { Waiting } from "./ConnectionStatus";
import { EpicCard } from "./EpicCard";
import { HubMark } from "./HubMark";

type Props = {
  status: HubStatus;
  team: Team;
  agents: AgentStatus[];
  messages: Envelope[];
  presence: PresenceEvent[];
  queue: ReactNode;
  unread: (name: string) => number;
  motion: boolean;
  now: number;
  setupCommand: SetupCommand;
};

type ActivityItem = { id: string; who: string; text: string; ts: string };

function activity(messages: Envelope[], presence: PresenceEvent[]): ActivityItem[] {
  const fromMessages = messages.slice(-8).map((m) => ({
    id: m.id,
    who: m.from,
    text: `to ${m.to === EVERYONE ? "everyone" : m.to}: ${m.body}`,
    ts: m.ts,
  }));
  const fromPresence = presence.map((p) => ({ id: p.id, who: p.who, text: p.online ? "came online" : "went offline", ts: p.ts }));
  return [...fromMessages, ...fromPresence].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 6);
}

export function Overview({ status, team, agents, messages, presence, queue, unread, motion, now, setupCommand }: Props) {
  if (agents.length === 0) {
    if (status !== "ready") {
      return (
        <div className="scroll">
          <h1 className="title">Overview</h1>
          <Waiting status={status} />
        </div>
      );
    }
    return (
      <div className="scroll">
        <div className="empty">
          <HubMark size={120} motion={motion} />
          <h1 className="title">No agents yet</h1>
          <p>
            Register MisterMime once with <code className="mono">bun run mime install</code>. After that every session you start
            appears here by itself, named after its folder and branch.
          </p>
          <ConnectCard setupCommand={setupCommand} />
        </div>
      </div>
    );
  }

  const running = team.epics.filter((epic) => epic.running);
  const finished = team.epics.filter((epic) => !epic.running);
  const online = agents.filter((agent) => agent.online).length;
  const cards = (epics: Epic[]) => (
    <div className="epic-cards">
      {epics.map((epic) => (
        <EpicCard key={epic.name} epic={epic} motion={motion} now={now} />
      ))}
    </div>
  );
  const links = (list: AgentStatus[]) => (
    <ul className="plain-list agent-grid">
      {list.map((agent) => (
        <li key={agent.name}>
          <AgentLink agent={agent} unread={unread(agent.name)} motion={motion} />
        </li>
      ))}
    </ul>
  );
  const othersOnline = team.others.filter((agent) => agent.online);
  const othersOffline = team.others.filter((agent) => !agent.online);

  return (
    <div className="scroll">
      <header className="page-head">
        <div>
          <h1 className="title">Overview</h1>
          <p className="subtitle">
            {pluralize(running.length, "epic")} running, {online} of {pluralize(agents.length, "agent")} online
          </p>
        </div>
        <a className="btn-ghost" href="#/everyone">
          Message everyone
        </a>
      </header>

      {queue}

      <section aria-labelledby="epics-title">
        <h2 id="epics-title">Epics</h2>
        {running.length > 0 ? cards(running) : <p className="quiet">No epic is running.</p>}
        {finished.length > 0 && (
          <details className="fold">
            <summary>Finished epics · {finished.length}</summary>
            {cards(finished)}
          </details>
        )}
      </section>

      {team.others.length > 0 && (
        <section aria-labelledby="others-title">
          <h2 id="others-title">Agents outside epics</h2>
          {othersOnline.length > 0 && links(othersOnline)}
          {othersOffline.length > 0 && (
            <details className="fold">
              <summary>Offline · {othersOffline.length}</summary>
              {links(othersOffline)}
            </details>
          )}
        </section>
      )}

      <section aria-labelledby="activity-title">
        <h2 id="activity-title">Recent activity</h2>
        <ul className="plain-list activity">
          {activity(messages, presence).map((item) => (
            <li key={item.id}>
              <p className="ellipsis">
                <strong>{item.who}</strong> {item.text}
              </p>
              <time dateTime={item.ts}>{ago(item.ts, now)}</time>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

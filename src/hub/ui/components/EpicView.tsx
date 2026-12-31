import { useState, type ReactNode } from "react";
import { busiestFirst, stateCounts, type Epic } from "../epics";
import type { HubStatus } from "../hub";
import { pluralize, type Requests, type SortedNeeds } from "../model";
import { AgentLink } from "./AgentLink";
import { Waiting } from "./ConnectionStatus";
import { EpicMessages } from "./EpicMessages";

type Props = {
  name: string;
  // Missing while the list loads, and for an epic that doesn't exist (any more).
  epic: Epic | undefined;
  status: HubStatus;
  queue: (needs: SortedNeeds, epic: string) => ReactNode;
  requests: Requests;
  unread: (name: string) => number;
  motion: boolean;
  now: number;
};

// A big epic starts with its busiest workers, so its messages stay close.
const FIRST_WORKERS = 8;

export function EpicView({ name, epic, status, queue, requests, unread, motion, now }: Props) {
  const [all, setAll] = useState(false);

  if (!epic) {
    return (
      <div className="scroll">
        <h1 className="title">{name}</h1>
        {status === "ready" ? (
          <p className="quiet">
            No agent belongs to this epic now. <a href="#/">See the epics there are</a>.
          </p>
        ) : (
          <Waiting />
        )}
      </div>
    );
  }

  const workers = epic.workers.map((member) => member.agent);
  const fold = workers.length > FIRST_WORKERS + 2;
  const listed = fold && !all ? busiestFirst(workers).slice(0, FIRST_WORKERS) : workers;
  const states = stateCounts(workers).map(({ state, count }) => `${count} ${state}`).join(" · ");

  return (
    <div className="scroll">
      <header>
        <p className="kicker">Epic</p>
        <h1 className="title">{epic.name}</h1>
        <p className="subtitle">{workers.length ? `${pluralize(workers.length, "worker")}: ${states}` : "No workers yet"}</p>
      </header>

      {Object.values(epic.needs).some((list) => list.length > 0) && queue(epic.needs, epic.name)}

      <div className="epic-cols">
        <div className="epic-members">
          <section aria-labelledby="coordinator-title">
            <h2 id="coordinator-title">Coordinator</h2>
            {epic.coordinator ? (
              <AgentLink agent={epic.coordinator} unread={unread(epic.coordinator.name)} motion={motion} />
            ) : (
              <p className="quiet">This epic has no coordinator.</p>
            )}
          </section>
          {workers.length > 0 && (
            <section aria-labelledby="workers-title">
              <h2 id="workers-title">Workers</h2>
              <ul className="plain-list" id="workers">
                {listed.map((agent) => (
                  <li key={agent.name}>
                    <AgentLink agent={agent} epic={epic.name} unread={unread(agent.name)} motion={motion} />
                  </li>
                ))}
              </ul>
              {fold && (
                <button type="button" className="btn-ghost" aria-expanded={all} aria-controls="workers" onClick={() => setAll(!all)}>
                  {all ? "Show fewer" : `Show all ${workers.length} workers`}
                </button>
              )}
            </section>
          )}
        </div>
        <EpicMessages messages={epic.messages} requests={requests} now={now} />
      </div>
    </div>
  );
}

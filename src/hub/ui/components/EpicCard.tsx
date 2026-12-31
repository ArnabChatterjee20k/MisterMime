import { ago, busiestFirst, stateCounts, waitingText, type Epic } from "../epics";
import { STATUS_COLOR, pluralize, robotStatus, statusText } from "../model";
import { epicHref } from "../route";
import { plainText } from "./Markdown";
import { Robot } from "./Robot";

const FACES = 6;

// An epic at a glance. The whole card opens the epic.
export function EpicCard({ epic, motion, now }: { epic: Epic; motion: boolean; now: number }) {
  const { coordinator, latest } = epic;
  const workers = busiestFirst(epic.workers.map((member) => member.agent));
  return (
    <article className="epic-card">
      <header>
        <h3>
          <a href={epicHref(epic.name)}>{epic.name}</a>
        </h3>
        {epic.needs.current.length > 0 && <span className="badge badge-need">{waitingText(epic.needs.current.length)}</span>}
      </header>

      <div className="epic-lead">
        {coordinator ? (
          <>
            <Robot seed={coordinator.name} size={40} status={robotStatus(coordinator)} motion={motion} />
            <div className="agent-text">
              <span className="agent-name">{coordinator.name}</span>
              <span className="agent-sub">
                <span className="dot" style={{ background: STATUS_COLOR[robotStatus(coordinator)] }} />
                coordinator · {statusText(coordinator)}
              </span>
            </div>
          </>
        ) : (
          <p className="quiet">No coordinator</p>
        )}
      </div>

      <div className="epic-workers">
        <span className="epic-count">{workers.length ? pluralize(workers.length, "worker") : "No workers yet"}</span>
        {workers.length > 0 && (
          <span className="faces" aria-hidden="true">
            {workers.slice(0, FACES).map((agent) => (
              <Robot key={agent.name} seed={agent.name} size={24} status={robotStatus(agent)} motion={false} />
            ))}
            {workers.length > FACES && <span>+{workers.length - FACES}</span>}
          </span>
        )}
        <span className="epic-states">
          {stateCounts(workers).map(({ state, count }) => (
            <span key={state}>
              <span className="dot" style={{ background: STATUS_COLOR[state] }} />
              {count} {state}
            </span>
          ))}
        </span>
      </div>

      <div className="epic-latest">
        {latest ? (
          <>
            <span className="epic-latest-head">
              {latest.kind === "result" ? "Latest result" : "Latest update"} · {ago(latest.message.ts, now)}
            </span>
            <p>{plainText(latest.message.body)}</p>
          </>
        ) : (
          <p className="quiet">No results yet</p>
        )}
      </div>
    </article>
  );
}

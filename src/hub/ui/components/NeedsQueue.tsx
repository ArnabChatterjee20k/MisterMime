import type { AgentStatus } from "../../../lib/hub-client";
import { ago } from "../epics";
import { robotStatus, type Need } from "../model";
import { agentHref, epicHref } from "../route";
import { CheckIcon } from "./Icons";
import { Robot } from "./Robot";

type Props = {
  // Newest first.
  needs: Need[];
  agents: AgentStatus[];
  epicOf: (agent: string) => string | undefined;
  now: number;
  motion: boolean;
};

const kindOf = ({ message, kind }: Need) => (message.intent === "blocked" ? "Blocked" : kind === "decision" ? "Decision" : "Question");

// Everything that waits for the human's answer. "Answer" opens the conversation it was asked in.
export function NeedsQueue({ needs, agents, epicOf, now, motion }: Props) {
  return (
    <section className={needs.length ? "needs has-needs" : "needs"} aria-labelledby="needs-title">
      <h2 id="needs-title" tabIndex={-1}>
        Needs you {needs.length > 0 && <span className="badge badge-need">{needs.length}</span>}
      </h2>
      {needs.length === 0 && (
        <p className="needs-clear">
          <CheckIcon />
          All clear. Nothing is waiting on you.
        </p>
      )}
      {needs.length > 0 && (
        <ul>
          {needs.map((need) => {
            const { id, from, body, ts } = need.message;
            const epic = epicOf(from);
            return (
              <li key={id} className="need">
                <Robot seed={from} size={36} status={robotStatus(agents.find((agent) => agent.name === from))} motion={motion} />
                <div className="need-text">
                  <p className="need-meta">
                    <span className={`need-kind kind-${kindOf(need).toLowerCase()}`}>{kindOf(need)}</span>
                    <span className="need-from">{from}</span>
                    {epic && (
                      <span>
                        in <a href={epicHref(epic)}>{epic}</a>
                      </span>
                    )}
                    <time dateTime={ts}>{ago(ts, now)}</time>
                  </p>
                  <p className="need-body">{body}</p>
                </div>
                <a className="btn-light" href={agentHref(from)} aria-label={`Answer ${from}`}>
                  Answer
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

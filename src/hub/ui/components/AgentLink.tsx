import type { AgentStatus } from "../../../lib/hub-client";
import { splitName } from "../epics";
import { STATUS_COLOR, pluralize, robotStatus, statusText } from "../model";
import { agentHref } from "../route";
import { Robot } from "./Robot";

type Props = {
  agent: AgentStatus;
  // Set inside an epic's own view, where the epic's name in front of every worker is only noise.
  epic?: string;
  unread?: number;
  current?: boolean;
  motion: boolean;
};

// One agent, wherever agents are listed. Opens its conversation. The name wraps and is never cut.
export function AgentLink({ agent, epic, unread = 0, current, motion }: Props) {
  const status = robotStatus(agent);
  const [prefix, own] = splitName(agent.name, epic);
  const state = agent.role === "coordinator" ? `coordinator · ${statusText(agent)}` : statusText(agent);
  // Starts with the words on the screen, so that saying them to a voice control finds the link.
  const label = [agent.name, state, unread && pluralize(unread, "new message"), agent.role === "worker" && "worker"].filter(Boolean).join(", ");
  return (
    <a className="agent-link" href={agentHref(agent.name)} aria-current={current ? "page" : undefined} aria-label={label}>
      <Robot seed={agent.name} size={34} status={status} motion={motion} />
      <span className="agent-text">
        <span className={agent.online ? "agent-name" : "agent-name is-off"}>
          {prefix && <span className="name-prefix">{prefix}</span>}
          {own}
        </span>{" "}
        <span className="agent-sub">
          <span className="dot" style={{ background: STATUS_COLOR[status] }} />
          {state}
        </span>
      </span>{" "}
      {unread > 0 && <span className="badge badge-unread">{unread} new</span>}
    </a>
  );
}

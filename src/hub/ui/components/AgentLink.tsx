import type { AgentStatus } from "../../../lib/hub-client";
import type { EpicRole } from "../../../lib/presence";
import { splitName } from "../epics";
import { STATUS_COLOR, robotStatus, statusText } from "../model";
import { agentHref } from "../route";
import { Robot } from "./Robot";

type Props = {
  agent: AgentStatus;
  role?: EpicRole | null;
  // Set inside an epic's own view, where the epic's name in front of every worker is only noise.
  epic?: string;
  unread?: number;
  current?: boolean;
  motion: boolean;
};

// One agent, wherever agents are listed. Opens its conversation. The name wraps and is never cut.
export function AgentLink({ agent, role, epic, unread = 0, current, motion }: Props) {
  const status = robotStatus(agent);
  const [prefix, own] = splitName(agent.name, epic);
  const label = [agent.name, role, statusText(agent), unread && `${unread} unread`].filter(Boolean).join(", ");
  return (
    <a className="agent-link" href={agentHref(agent.name)} aria-current={current ? "page" : undefined} aria-label={label}>
      <Robot seed={agent.name} size={34} status={status} motion={motion} />
      <span className="agent-text">
        <span className={agent.online ? "agent-name" : "agent-name is-off"}>
          {prefix && <span className="name-prefix">{prefix}</span>}
          {own}
        </span>
        <span className="agent-sub">
          <span className="dot" style={{ background: STATUS_COLOR[status] }} />
          {role ? `${statusText(agent)} · ${role}` : statusText(agent)}
        </span>
      </span>
      {unread > 0 && <span className="badge badge-unread">{unread}</span>}
    </a>
  );
}

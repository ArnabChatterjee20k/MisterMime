import type { AgentStatus } from "../../../lib/hub-client";
import { robotStatus, statusText, STATUS_COLOR } from "../model";
import { HubMark } from "./HubMark";
import { Robot } from "./Robot";

type Props = {
  agents: AgentStatus[];
  share: (name: string) => number;
  talking: [string, string][];
  motion: boolean;
  onOpen: (name: string) => void;
};

const WIDTH = 1000;
const HEIGHT = 440;
const HUB: [number, number] = [500, 210];
const RING = 2 * Math.PI * 29;
const HUB_RING = 2 * Math.PI * 42;

// Agents sit on an ellipse around the hub, starting at the top and going clockwise.
function layout(names: string[]) {
  const positions = new Map<string, [number, number]>();
  names.forEach((name, index) => {
    const angle = -Math.PI / 2 + (index / names.length) * Math.PI * 2;
    positions.set(name, [HUB[0] + 390 * Math.cos(angle), HUB[1] + 145 * Math.sin(angle)]);
  });
  return positions;
}

function curve(a: [number, number], b: [number, number], bend: number) {
  const cx = (a[0] + b[0]) / 2 + (b[1] - a[1]) * bend;
  const cy = (a[1] + b[1]) / 2 - (b[0] - a[0]) * bend;
  return `M ${a[0].toFixed(1)} ${a[1].toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
}

export function BusMap({ agents, share, talking, motion, onOpen }: Props) {
  const names = agents.map((agent) => agent.name).sort();
  const positions = layout(names);
  const online = agents.filter((agent) => agent.online).length;
  const hubArc = agents.length ? (online / agents.length) * HUB_RING : 0;
  const byName = new Map(agents.map((agent) => [agent.name, agent]));

  return (
    <section className="panel" aria-label="Bus" style={{ gap: 8 }}>
      <div className="panel-head">
        <h2 style={{ margin: 0 }}>Bus</h2>
        <span className="legend">
          <span>
            <svg width="18" height="4" aria-hidden="true"><line x1="0" y1="2" x2="18" y2="2" stroke="#5A5A64" strokeWidth="1.6" /></svg>
            connected
          </span>
          <span>
            <svg width="18" height="4" aria-hidden="true"><line x1="0" y1="2" x2="18" y2="2" stroke="#5A5A64" strokeWidth="1.6" strokeDasharray="4 3" /></svg>
            offline
          </span>
          <span>
            <svg width="18" height="4" aria-hidden="true"><line x1="0" y1="2" x2="18" y2="2" stroke="#8B9BFF" strokeWidth="1.6" /></svg>
            talking now
          </span>
        </span>
      </div>
      <div className="map-scroll">
        <div className="map">
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true" key={motion ? "moving" : "still"}>
            {talking.map(([a, b]) => {
              const from = positions.get(a);
              const to = positions.get(b);
              if (!from || !to) return null;
              const d = curve(from, to, 0.18);
              return (
                <g key={`${a}|${b}`}>
                  <path d={d} fill="none" stroke="#8B9BFF" strokeOpacity="0.45" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
                  {motion && (
                    <circle r="3" fill="#8B9BFF">
                      <animateMotion path={d} dur="4s" keyPoints="0;1;0" keyTimes="0;0.5;1" calcMode="linear" repeatCount="indefinite" />
                    </circle>
                  )}
                </g>
              );
            })}
            {names.map((name, index) => {
              const agent = byName.get(name)!;
              const d = curve(HUB, positions.get(name)!, 0.12);
              return (
                <g key={name}>
                  <path
                    d={d}
                    fill="none"
                    stroke="#5A5A64"
                    strokeOpacity={agent.online ? 0.9 : 0.5}
                    strokeWidth="1.5"
                    strokeDasharray={agent.online ? undefined : "5 5"}
                    vectorEffect="non-scaling-stroke"
                  />
                  {motion && agent.online && (
                    <circle r="2.6" fill="#EDEDF0">
                      <animateMotion path={d} dur={`${(2.6 + (index % 4) * 0.5).toFixed(1)}s`} begin={`-${(index * 0.7).toFixed(1)}s`} repeatCount="indefinite" />
                    </circle>
                  )}
                </g>
              );
            })}
          </svg>

          <div className="hub-node" style={{ top: `${(HUB[1] / HEIGHT) * 100}%` }}>
            <div className="hub-ring">
              <svg width="92" height="92" viewBox="0 0 92 92" aria-hidden="true">
                <circle cx="46" cy="46" r="42" fill="#0D0D10" stroke="#2C2C33" strokeWidth="3" />
                <circle cx="46" cy="46" r="42" fill="none" stroke="#4ADE80" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${hubArc.toFixed(1)} ${HUB_RING.toFixed(1)}`} transform="rotate(-90 46 46)" />
              </svg>
              <div className="bot">
                <HubMark size={64} motion={motion} />
              </div>
            </div>
            <span style={{ fontSize: 14, fontWeight: 600 }}>mistermime</span>
            <span style={{ fontSize: 11.5, color: "#8b8b94", fontVariantNumeric: "tabular-nums" }}>
              {online} connected
            </span>
          </div>

          {names.map((name) => {
            const agent = byName.get(name)!;
            const [x, y] = positions.get(name)!;
            const status = robotStatus(agent);
            const pct = share(name);
            return (
              <button
                key={name}
                type="button"
                className="node"
                style={{ left: `${(x / WIDTH) * 100}%`, top: `${(y / HEIGHT) * 100}%` }}
                aria-label={`Open chat with ${name}, ${statusText(agent)}`}
                onClick={() => onOpen(name)}
              >
                <div className="node-ring">
                  <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
                    <circle cx="32" cy="32" r="29" fill="#0D0D10" stroke="#24242A" strokeWidth="3" />
                    <circle
                      cx="32"
                      cy="32"
                      r="29"
                      fill="none"
                      stroke={agent.online ? STATUS_COLOR[status] : "#3A3A44"}
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeDasharray={`${((pct / 100) * RING).toFixed(1)} ${RING.toFixed(1)}`}
                      transform="rotate(-90 32 32)"
                    />
                  </svg>
                  <div className="bot">
                    <Robot seed={name} size={46} status={status} motion={motion} />
                  </div>
                  <span className="node-pct">{pct}%</span>
                </div>
                <span className="node-name ellipsis" style={{ color: agent.online ? "#ededf0" : "#a1a1aa" }}>{name}</span>
                <span className="node-sub">{statusText(agent)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { LABEL } from "../../../providers/claude-code/about";
import type { AgentStatus, SendInput } from "../../../core/hub";
import type { Envelope } from "../../../core/envelope";
import { broadcasts, conversationWith, dayOf, EVERYONE, robotStatus, STATUS_COLOR, statusText, type Requests } from "../model";
import { epicHref, type View } from "../route";
import { SendIcon } from "./Icons";
import { Robot } from "./Robot";
import { Thread } from "./Thread";

type Props = {
  view: Extract<View, { kind: "agent" } | { kind: "everyone" }>;
  agents: AgentStatus[];
  // The epic the open agent belongs to.
  epic: string | undefined;
  messages: Envelope[];
  requests: Requests;
  motion: boolean;
  send: (input: SendInput) => Promise<Envelope>;
  onRemove: (name: string) => Promise<void>;
};

export function Chat({ view, agents, epic, messages, requests, motion, send, onRemove }: Props) {
  const [draft, setDraft] = useState("");
  // Removing asks once more inline: the first click arms it, the second removes.
  const [removing, setRemoving] = useState<"idle" | "armed" | "busy">("idle");
  useEffect(() => setRemoving("idle"), [view]);
  const [error, setError] = useState("");
  // Sending, so a second Enter doesn't send it twice.
  const busy = useRef(false);
  // How many times you sent from the message box.
  const [sent, setSent] = useState(0);
  const agent = view.kind === "agent" ? agents.find((a) => a.name === view.name) : undefined;
  const target = view.kind === "agent" ? view.name : EVERYONE;
  const shown = useMemo(() => (target === EVERYONE ? broadcasts(messages) : conversationWith(messages, target)), [messages, target]);
  const online = agents.filter((a) => a.online);

  useEffect(() => {
    setDraft("");
    setError("");
  }, [target]);

  async function submit() {
    if (!draft.trim() || busy.current) return;
    busy.current = true;
    setError("");
    try {
      await send({ to: target, body: draft.trim() });
    } catch (failure) {
      return setError(`Not sent: ${failure instanceof Error ? failure.message : String(failure)}`);
    } finally {
      busy.current = false;
    }
    setDraft("");
    setSent((count) => count + 1);
  }

  let hint = "Enter to send · Shift+Enter for a new line";
  if (view.kind === "everyone") hint = `Delivers to every agent: ${online.length} online now, the rest when they reconnect`;
  else if (agent && !agent.online) hint = `${agent.name} is offline. It gets this when its session starts again.`;

  return (
    <>
      <div className="chat-head">
        {view.kind === "agent" ? (
          <>
            <Robot seed={view.name} size={64} status={robotStatus(agent)} motion={motion} />
            <div className="row-text" style={{ gap: 8 }}>
              <div className="chat-name">
                <h1 className="chat-title">{view.name}</h1>
                <span className="chat-status">
                  <span className="dot" style={{ width: 7, height: 7, background: STATUS_COLOR[robotStatus(agent)] }} />
                  {agent ? statusText(agent) : "unknown"}
                </span>
              </div>
              <div className="chips">
                {epic && (
                  <a href={epicHref(epic)}>
                    Epic: {epic}
                  </a>
                )}
                <span className="harness">{agent?.presence?.meta.harness ?? LABEL}</span>
                {agent?.presence?.meta.cwd && <span>{agent.presence.meta.cwd}</span>}
              </div>
            </div>
            <button
              type="button"
              className="remove-button"
              data-armed={removing !== "idle" || undefined}
              aria-disabled={removing === "busy"}
              onBlur={() => removing === "armed" && setRemoving("idle")}
              onClick={async () => {
                if (removing === "busy") return;
                if (removing === "idle") return setRemoving("armed");
                setRemoving("busy");
                try {
                  await onRemove(view.name);
                } catch (failure) {
                  setRemoving("idle");
                  setError(`Not removed: ${failure instanceof Error ? failure.message : String(failure)}`);
                }
              }}
            >
              {removing === "idle" ? "Remove" : removing === "armed" ? "Confirm remove" : "Removing…"}
            </button>
          </>
        ) : (
          <>
            <div className="bigstack">
              {online.slice(0, 5).map((a) => (
                <div key={a.name}>
                  <Robot seed={a.name} size={38} status={robotStatus(a)} motion={motion} />
                </div>
              ))}
            </div>
            <div className="row-text" style={{ gap: 6 }}>
              <h1 className="chat-title">Everyone</h1>
              <span style={{ fontSize: 13, color: "#a1a1aa", fontVariantNumeric: "tabular-nums" }}>
                {online.length} online · {agents.length - online.length} offline
              </span>
            </div>
          </>
        )}
      </div>

      <Thread
        key={target}
        messages={shown}
        requests={requests}
        agents={agents}
        name={view.kind === "agent" ? view.name : undefined}
        today={dayOf(Date.now())}
        sent={sent}
        send={send}
      />

      <div className="composer">
        <div className="composer-box">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submit();
              }
            }}
            placeholder={view.kind === "agent" ? `Message ${view.name}…` : "Message every agent…"}
            aria-label="Message"
            rows={2}
          />
          <button
            type="button"
            className="send"
            aria-label="Send message"
            onClick={() => void submit()}
            aria-disabled={!draft.trim()}
          >
            <SendIcon color="currentColor" />
          </button>
        </div>
        {error ? (
          <p className="hint is-error" role="alert">
            {error}
          </p>
        ) : (
          <p className="hint ellipsis">{hint}</p>
        )}
      </div>
    </>
  );
}

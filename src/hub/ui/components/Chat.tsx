import { useEffect, useRef, useState } from "react";
import type { AgentStatus, SendInput } from "../../../lib/hub-client";
import type { Envelope } from "../../../lib/messages";
import {
  broadcasts,
  clock,
  conversationWith,
  EVERYONE,
  INTENT_STYLE,
  isAnswered,
  robotStatus,
  STATUS_COLOR,
  statusText,
  YOU,
} from "../model";
import { epicHref, type View } from "../route";
import { NoMessages } from "./ConnectionStatus";
import { SendIcon } from "./Icons";
import { Robot } from "./Robot";

type Props = {
  view: Extract<View, { kind: "agent" } | { kind: "everyone" }>;
  agents: AgentStatus[];
  // The epic the open agent belongs to.
  epic: string | undefined;
  messages: Envelope[];
  motion: boolean;
  send: (input: SendInput) => Promise<Envelope>;
  onRemove: (name: string) => Promise<void>;
};

export function Chat({ view, agents, epic, messages, motion, send, onRemove }: Props) {
  const [draft, setDraft] = useState("");
  // Removing asks once more inline: the first click arms it, the second removes.
  const [removing, setRemoving] = useState<"idle" | "armed" | "busy">("idle");
  useEffect(() => setRemoving("idle"), [view]);
  const [error, setError] = useState("");
  const thread = useRef<HTMLDivElement>(null);
  const agent = view.kind === "agent" ? agents.find((a) => a.name === view.name) : undefined;
  const target = view.kind === "agent" ? view.name : EVERYONE;
  const shown = view.kind === "agent" ? conversationWith(messages, view.name) : broadcasts(messages);
  const online = agents.filter((a) => a.online);

  // Keep the newest message in view.
  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [shown.length, target]);

  useEffect(() => {
    setDraft("");
    setError("");
  }, [target]);

  async function submit(body: string, extra: Partial<SendInput> = {}) {
    if (!body.trim()) return;
    try {
      setError("");
      await send({ to: extra.to ?? target, body: body.trim(), ...extra });
      if (!extra.to) setDraft("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  let hint = "Enter to send · Shift+Enter for a new line";
  if (view.kind === "everyone") hint = `Delivers to every agent: ${online.length} online now, the rest when they reconnect`;
  else if (agent && !agent.online) hint = `${agent.name} is offline. It gets this when its session starts again.`;
  if (error) hint = error;

  return (
    <>
      <div className="chat-head">
        {view.kind === "agent" ? (
          <>
            <Robot seed={view.name} size={64} status={robotStatus(agent)} motion={motion} />
            <div className="row-text" style={{ gap: 8 }}>
              <div className="chat-name">
                <h1 className="chat-title">{view.name}</h1>
                <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "#c8c8ce", flexShrink: 0 }}>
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
                <span>{agent?.presence?.meta.harness ?? "Claude Code"}</span>
                {agent?.presence?.meta.cwd && <span>{agent.presence.meta.cwd}</span>}
              </div>
            </div>
            <button
              type="button"
              className="remove-button"
              data-armed={removing !== "idle" || undefined}
              disabled={removing === "busy"}
              onBlur={() => removing === "armed" && setRemoving("idle")}
              onClick={async () => {
                if (removing === "idle") return setRemoving("armed");
                setRemoving("busy");
                try {
                  await onRemove(view.name);
                } catch (failure) {
                  setRemoving("idle");
                  setError(failure instanceof Error ? failure.message : "Could not remove it");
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

      <div className="thread" ref={thread}>
        {shown.length === 0 && (
          <div className="empty" style={{ fontSize: 13.5 }}>
            <NoMessages>{view.kind === "agent" ? `No messages with ${view.name} yet.` : "Nothing sent to everyone yet."}</NoMessages>
          </div>
        )}
        {shown.map((message) =>
          message.from === YOU ? (
            <div key={message.id} className="mine">
              <div className="bubble">{message.body}</div>
              <span className="mono-dim">
                {clock(message.ts)} · {message.to === EVERYONE ? "to everyone" : `to ${message.to}`}
              </span>
            </div>
          ) : (
            <Theirs key={message.id} message={message} agents={agents} messages={messages} onReply={submit} />
          ),
        )}
      </div>

      <div className="composer">
        <div className="composer-box">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submit(draft);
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
            onClick={() => void submit(draft)}
            style={{ background: draft.trim() ? "#ededf0" : "#24242a" }}
          >
            <SendIcon color={draft.trim() ? "#09090B" : "#6B6B73"} />
          </button>
        </div>
        <div className="hint ellipsis" style={{ color: error ? "#f2948a" : undefined }}>
          {hint}
        </div>
      </div>
    </>
  );
}

type TheirsProps = {
  message: Envelope;
  agents: AgentStatus[];
  messages: Envelope[];
  onReply: (body: string, extra: Partial<SendInput>) => Promise<void>;
};

function Theirs({ message, agents, messages, onReply }: TheirsProps) {
  const style = INTENT_STYLE[message.intent] ?? INTENT_STYLE.report;
  const sender = agents.find((a) => a.name === message.from);
  const decision = message.intent === "needs_decision" && message.to === YOU;
  const open = decision && !isAnswered(messages, message);
  const reply = (body: string) => onReply(body, { to: message.from, thread: message.thread, intent: "report" });
  return (
    <div className="theirs">
      <Robot seed={message.from} size={32} status={robotStatus(sender)} motion={false} />
      <div className="theirs-body">
        <div className="meta-line">
          <span style={{ fontWeight: 600 }}>{message.from}</span>
          {message.to !== YOU && <span className="mono-dim">→ {message.to === EVERYONE ? "everyone" : message.to}</span>}
          <span className="pill" style={{ background: style.bg, color: style.fg }}>{style.label}</span>
          <span className="mono-dim">{clock(message.ts)}</span>
        </div>
        <div className={open ? "bubble decision" : "bubble"}>{message.body}</div>
        {open && (
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn-light" onClick={() => void reply("Approved.")}>
              Approve
            </button>
            <button type="button" className="btn-ghost" style={{ height: 34 }} onClick={() => void reply("Denied.")}>
              Deny
            </button>
          </div>
        )}
        {decision && !open && <span className="resolved">Answered</span>}
      </div>
    </div>
  );
}

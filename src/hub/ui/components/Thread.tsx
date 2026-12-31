import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AgentStatus, SendInput } from "../../../lib/hub-client";
import type { Envelope } from "../../../lib/messages";
import { dayOf, pluralize, robotStatus, YOU, type Requests } from "../model";
import { NoMessages } from "./ConnectionStatus";
import { MessageRows, useRows } from "./Message";

type Props = {
  messages: Envelope[];
  requests: Requests;
  agents: AgentStatus[];
  // The agent it is with, or undefined for messages to everyone.
  name: string | undefined;
  today: string;
  // Changes when you send from the message box: that takes you to the newest message.
  sent: number;
  send: (input: SendInput) => Promise<Envelope>;
};

// How far from the end still counts as reading the newest message.
const NEAR = 40;

// The messages of one conversation, oldest first. It follows new ones only while you are at the end.
// Memoized, so typing doesn't draw every message again.
export const Thread = memo(function Thread({ messages, requests, agents, name, today, sent, send }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  // The newest message when you left the end, or null while you are there.
  const [left, setLeft] = useState<string | null>(null);
  const newest = messages.at(-1)?.id;
  const rows = useRows(messages, requests.listed);

  const toEnd = () => {
    atEnd.current = true;
    setLeft(null);
    box.current!.scrollTop = box.current!.scrollHeight;
  };
  const measure = () => {
    if (!box.current) return;
    const { scrollHeight, scrollTop, clientHeight } = box.current;
    const isAtEnd = scrollHeight - scrollTop - clientHeight < NEAR;
    if (isAtEnd === atEnd.current) return;
    atEnd.current = isAtEnd;
    setLeft(isAtEnd ? null : (newest ?? null));
  };
  useLayoutEffect(() => {
    if (atEnd.current) toEnd();
  }, [newest]);
  useLayoutEffect(toEnd, [sent]);

  const statuses = useMemo(() => new Map(agents.map((agent) => [agent.name, robotStatus(agent)])), [agents]);
  const robotOf = useCallback((sender: string) => statuses.get(sender) ?? "offline", [statuses]);
  const unseen = left ? messages.slice(messages.findIndex((message) => message.id === left) + 1).filter((message) => message.from !== YOU).length : 0;

  return (
    <div className="thread-area">
      {/* Opening a message moves the end without a scroll event, so clicks measure too. */}
      <div className="thread" ref={box} role="region" aria-label="Messages" tabIndex={0} onScroll={measure} onClick={() => requestAnimationFrame(measure)}>
        {messages.length === 0 && (
          <div className="empty" style={{ fontSize: 13.5 }}>
            <NoMessages>{name ? `No messages with ${name} yet.` : "Nothing sent to everyone yet."}</NoMessages>
          </div>
        )}
        <ol>
          <MessageRows rows={rows} requests={requests} today={today} here={name} robotOf={robotOf} send={send} />
        </ol>
      </div>
      {left && (
        <div className="jump">
          <button
            type="button"
            onClick={() => {
              toEnd();
              box.current!.focus({ preventScroll: true });
            }}
          >
            ↓ {unseen ? pluralize(unseen, "new message") : "Jump to newest"}
          </button>
        </div>
      )}
    </div>
  );
});

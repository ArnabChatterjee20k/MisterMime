import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Envelope } from "../../../lib/messages";
import { dayOf, pendingNeeds, pluralize } from "../model";
import { NoMessages } from "./ConnectionStatus";
import { MessageRows, useRows } from "./Message";

const PAGE = 20;

// What an epic's agents said to each other and to you, newest first. Read-only: answers go in an
// agent's own conversation, one click away on its name.
export function EpicMessages({ messages, now }: { messages: Envelope[]; now: number }) {
  const [pages, setPages] = useState(1);
  const list = useRef<HTMLOListElement>(null);
  const newest = messages.at(-1)?.id;
  // The newest message in the list. New ones go on top, which would push down what you read further on,
  // so then they wait behind a button.
  const [top, setTop] = useState(newest);
  useLayoutEffect(() => {
    if (list.current!.getBoundingClientRect().top >= 0) setTop(newest);
  }, [newest]);
  const end = messages.findIndex((message) => message.id === top) + 1 || messages.length;
  const held = messages.length - end;

  const waiting = useMemo(() => new Set(pendingNeeds(messages).map((need) => need.message.id)), [messages]);
  const rows = useRows(messages.slice(0, end), waiting);
  const shown = pages * PAGE;
  return (
    <section className="epic-messages" aria-labelledby="epic-messages-title">
      <h2 id="epic-messages-title" tabIndex={-1}>
        Messages
      </h2>
      {messages.length === 0 && (
        <p className="quiet">
          <NoMessages>No messages in this epic yet.</NoMessages>
        </p>
      )}
      {held > 0 && (
        <div className="jump jump-up">
          <button
            type="button"
            onClick={() => {
              setTop(newest);
              const title = document.getElementById("epic-messages-title");
              title?.scrollIntoView();
              title?.focus({ preventScroll: true });
            }}
          >
            ↑ {pluralize(held, "new message")}
          </button>
        </div>
      )}
      <ol ref={list} className="message-list">
        <MessageRows rows={rows.slice(-shown)} waiting={waiting} today={dayOf(now)} newestFirst />
      </ol>
      {rows.length > shown && (
        <button type="button" className="btn-ghost" onClick={() => setPages(pages + 1)}>
          Show older messages
        </button>
      )}
    </section>
  );
}

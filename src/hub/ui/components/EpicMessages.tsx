import { useLayoutEffect, useRef, useState } from "react";
import type { Envelope } from "../../../core/envelope";
import { dayOf, pluralize, type Requests } from "../model";
import { NoMessages } from "./ConnectionStatus";
import { MessageRows, useRows } from "./Message";

const PAGE = 20;

// What an epic's agents said to each other and to you, newest first. Read-only: "Needs you", above it on the
// page, has the answers.
export function EpicMessages({ messages, requests, now }: { messages: Envelope[]; requests: Requests; now: number }) {
  const [pages, setPages] = useState(1);
  const list = useRef<HTMLOListElement>(null);
  const newest = messages.at(-1)?.id;
  // The newest message in the list. New ones go on top, which would push down what you read further on,
  // so then they wait behind a button.
  const [top, setTop] = useState(newest);
  useLayoutEffect(() => {
    if (list.current!.getBoundingClientRect().top >= 0) setTop(newest);
  }, [newest]);
  // The button goes away with the last page. Then the first message it brought takes the focus.
  useLayoutEffect(() => {
    if (pages === 1 || document.activeElement !== document.body) return;
    list.current!.children[(pages - 1) * PAGE]?.querySelector<HTMLElement>("article, button")?.focus({ preventScroll: true });
  }, [pages]);
  const end = messages.findIndex((message) => message.id === top) + 1 || messages.length;
  const held = messages.length - end;

  const rows = useRows(messages.slice(0, end), requests.listed);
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
        <MessageRows rows={rows.slice(-shown)} requests={requests} today={dayOf(now)} newestFirst />
      </ol>
      {rows.length > shown && (
        <button type="button" className="btn-ghost" onClick={() => setPages(pages + 1)}>
          Show older messages
        </button>
      )}
    </section>
  );
}

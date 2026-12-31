import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Envelope } from "../../../lib/envelope";
import type { SendInput } from "../../../lib/hub-client";
import { EVERYONE, INTENT_STYLE, pluralize, when, YOU, type Need, type Requests } from "../model";
import { agentHref } from "../route";
import { rowKey, rowsOf, shortened, type Row } from "../rows";
import { AnswerControls } from "./AnswerControls";
import { Markdown } from "./Markdown";
import { Robot, type RobotStatus } from "./Robot";

// How messages look, in a conversation and in an epic.

type Shared = {
  // The day it is, so messages from other days show their date.
  today: string;
  // The agent whose page this is: its name isn't a link there.
  here?: string;
  // Draws the sender's robot, where there is room for it.
  robotOf?: (name: string) => RobotStatus;
  // Leave out where requests are answered elsewhere on the page.
  send?: (input: SendInput) => Promise<Envelope>;
};

type RowsProps = Shared & { rows: Row[]; requests: Requests; newestFirst?: boolean };

export function MessageRows({ rows, requests, newestFirst = false, ...shared }: RowsProps) {
  const answered = ({ id, to, intent }: Envelope) =>
    to === YOU && ASKS.has(intent) && !requests.unanswered.some(({ message }) => message.id === id);
  const ordered = newestFirst ? rows.toReversed() : rows;
  return ordered.map((row) => (
    <li key={rowKey(row)} data-mine={(row.kind === "message" && row.message.from === YOU) || undefined}>
      {row.kind === "message" ? (
        <Message
          message={row.message}
          open={requests.listed.has(row.message.id) ? requests.unanswered : undefined}
          answered={answered(row.message)}
          {...shared}
        />
      ) : (
        <Updates messages={row.messages} newestFirst={newestFirst} {...shared} />
      )}
    </li>
  ));
}

const ASKS = new Set(["ask", "needs_decision", "blocked"]);

type MessageProps = Shared & {
  message: Envelope;
  // Every request without an answer, when this is one that waits for you. Only then, or each new message
  // would draw all of them again.
  open?: Need[];
  answered?: boolean;
};

const Message = memo(function Message({ message, open, answered = false, today, here, robotOf, send }: MessageProps) {
  const { label, bg, fg } = INTENT_STYLE[message.intent] ?? INTENT_STYLE.report;
  const mine = message.from === YOU;
  const waiting = open !== undefined;
  const article = useRef<HTMLElement>(null);
  const focused = useRef(false);
  // The controls go away with the answer. If they had the focus, it stays on the message.
  useLayoutEffect(() => {
    if (!waiting && focused.current && document.activeElement === document.body) article.current?.focus({ preventScroll: true });
    focused.current = false;
  }, [waiting]);
  return (
    <article ref={article} tabIndex={-1} className="message" data-kind={mine ? "mine" : message.intent} data-waiting={waiting || undefined} style={{ "--kind": fg, "--kind-bg": bg } as CSSProperties}>
      {robotOf && !mine && <Robot seed={message.from} size={32} status={robotOf(message.from)} motion={false} />}
      <div className="message-main">
        <p className="message-meta">
          {mine && robotOf ? (
            // Your side of a conversation: only when, and to whom.
            <span>
              {when(message.ts, today)} · to {message.to === EVERYONE ? "everyone" : message.to}
            </span>
          ) : (
            <>
              <Name name={message.from} here={here} />
              {!(robotOf && message.to === YOU) && (
                <span className="message-to">
                  to <Name name={message.to} here={here} />
                </span>
              )}
              <span className="kind">{label}</span>
              <time dateTime={message.ts}>{when(message.ts, today)}</time>
            </>
          )}
        </p>
        <Body text={message.body} whole={waiting} />
        {open && send && (
          <div className="message-answer" onFocus={() => void (focused.current = true)} onBlur={(event) => void (focused.current = event.relatedTarget === null)}>
            <AnswerControls message={message} needs={open} send={send} />
          </div>
        )}
        {answered && <span className="resolved">Answered</span>}
      </div>
    </article>
  );
});

function Name({ name, here }: { name: string; here: string | undefined }) {
  if (name === YOU || name === EVERYONE) return <span>{name === YOU ? "you" : "everyone"}</span>;
  return name === here ? <b>{name}</b> : <a href={agentHref(name)}>{name}</a>;
}

// A long message starts shortened, unless it waits for you: then you see all of it before you answer.
function Body({ text, whole }: { text: string; whole: boolean }) {
  const start = shortened(text);
  const [open, setOpen] = useState(whole);
  const box = useRef<HTMLDivElement>(null);
  const closed = useRef(false);
  // Closing a long message from its end would leave you far below it.
  useEffect(() => {
    if (closed.current) box.current?.scrollIntoView({ block: "nearest" });
    closed.current = false;
  }, [open]);
  return (
    <div className="message-body" ref={box}>
      <Markdown text={open || start === null ? text : start} />
      {start !== null && (
        <button
          type="button"
          className="text-button"
          aria-expanded={open}
          onClick={() => {
            closed.current = open;
            setOpen(!open);
          }}
        >
          {open ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}

// A run of progress reports: one line, which opens.
function Updates({ messages, newestFirst, ...shared }: Shared & { messages: Envelope[]; newestFirst: boolean }) {
  const [open, setOpen] = useState(false);
  const senders = [...new Set(messages.map((message) => message.from))];
  const names = senders.length > 2 ? `${senders[0]} and ${senders.length - 1} others` : senders.join(" and ");
  return (
    <div className="updates">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="chevron" aria-hidden="true" />
        <span>
          {pluralize(messages.length, "update")} from {names}
        </span>
        <time dateTime={messages.at(-1)!.ts}>{when(messages.at(-1)!.ts, shared.today)}</time>
      </button>
      {open && (
        <ol>
          {(newestFirst ? messages.toReversed() : messages).map((message) => (
            <li key={message.id}>
              <Message message={message} {...shared} />
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// The rows of a list of messages. What arrives while it is open stays unfolded, so nothing folds away
// under the reader; it folds the next time the list, or the browser tab, is opened.
export function useRows(messages: Envelope[], waiting: ReadonlySet<string>): Row[] {
  const newest = messages.at(-1)?.id;
  const [opened, setOpened] = useState(newest);
  if (opened === undefined && newest !== undefined) setOpened(newest);
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && setOpened(newest);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [newest]);
  const settled = messages.findIndex((message) => message.id === opened) + 1;
  return rowsOf(messages, waiting, settled);
}

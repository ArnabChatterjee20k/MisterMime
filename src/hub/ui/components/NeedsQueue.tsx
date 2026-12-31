import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Envelope } from "../../../lib/envelope";
import type { AgentStatus, SendInput } from "../../../lib/hub-client";
import { answerFor, useAnswer } from "../answers";
import { ago } from "../epics";
import { isOld, pluralize, robotStatus, type Need, type SortedNeeds } from "../model";
import { agentHref, epicHref } from "../route";
import { AnswerControls } from "./AnswerControls";
import { NoMessages } from "./ConnectionStatus";
import { CheckIcon } from "./Icons";
import { Robot } from "./Robot";

type Shared = {
  // Everything without an answer, listed here or not, so an answer can say which request it is for.
  waiting: Need[];
  agents: AgentStatus[];
  epicOf: (agent: string) => string | undefined;
  now: number;
  motion: boolean;
  send: (input: SendInput) => Promise<Envelope>;
  onDismiss: (needs: Need[]) => void;
  onUndo: (needs: Need[]) => void;
  // The time to undo has passed.
  onUndoOver: () => void;
};

type Props = Shared & {
  // Newest first.
  needs: SortedNeeds;
  // The epic these are from, when they aren't from everywhere.
  epic?: string;
};

const UNDO_TIME = 10_000;
// The "Dismiss all" line's place among the items.
const ALL = "all";

const kindOf = ({ message, kind }: Need) => (message.intent === "blocked" ? "Blocked" : kind === "decision" ? "Decision" : "Question");
const newestFirst = (needs: Need[]) => [...needs].sort((a, b) => Date.parse(b.message.ts) - Date.parse(a.message.ts));

// Everything that waits for the human, answered in place on the thread it was asked on.
export function NeedsQueue({ needs, epic, ...shared }: Props) {
  const { current, older, undoable } = needs;
  const { now, onDismiss, onUndo, onUndoOver } = shared;
  const section = useRef<HTMLElement>(null);
  const items = useRef(new Map<string, HTMLElement>());
  // The item that had the focus last, and its place in the list.
  const last = useRef<{ id: string; index: number } | null>(null);
  const [olderOpen, setOlderOpen] = useState(false);

  // What was just dismissed keeps its place until the time to undo has passed. "Dismiss all" gets one line.
  const undoableOld = undoable.filter((need) => isOld(need, now));
  const allDismissed = undoableOld.length > 1;
  const currentRows = newestFirst([...current, ...undoable.filter((need) => !isOld(need, now))]);
  const olderRows = allDismissed ? older : newestFirst([...older, ...undoableOld]);
  const rows = olderOpen ? [...currentRows, ...olderRows] : currentRows;

  // To the next request that isn't answered yet, else the one before it, else the heading. The item gets the
  // focus and not its Approve button, so pressing Enter twice can't approve the next one too.
  const focusFrom = (index: number, options?: FocusOptions) => {
    const next = [...rows.slice(index), ...rows.slice(0, index).reverse()].find(
      (need) => !undoable.includes(need) && answerFor(need.message.id).state !== "sent",
    );
    const target = next ? items.current.get(next.message.id) : section.current?.querySelector("h2");
    target?.focus(options);
  };

  // An item can leave while it has the focus: its answer came back first, or was given elsewhere, or the time
  // to undo passed. You may be reading further down by then, so the page doesn't scroll.
  useLayoutEffect(() => {
    if (!last.current || items.current.has(last.current.id)) return;
    const { index } = last.current;
    last.current = null;
    if (document.activeElement === document.body) focusFrom(index, { preventScroll: true });
  }, [needs]);

  // An epic's page drops the whole queue after its last answer. The page's title is what is left.
  useLayoutEffect(() => {
    const element = section.current;
    return () => {
      if (!element?.contains(document.activeElement)) return;
      queueMicrotask(() => {
        const title = document.querySelector<HTMLElement>("main h1");
        if (!title || document.activeElement !== document.body) return;
        title.tabIndex = -1;
        title.focus({ preventScroll: true });
      });
    };
  }, []);

  const place = (id: string, index: number) => ({
    tabIndex: -1,
    ref: (element: HTMLElement | null) => {
      if (element) items.current.set(id, element);
      return () => void items.current.delete(id);
    },
    onFocus: () => void (last.current = { id, index }),
  });
  // The place stays while its content changes, so it can hold the focus when the button in it goes away.
  const change = (id: string, act: () => void) => {
    items.current.get(id)?.focus();
    act();
  };

  const list = (part: Need[], from: number) => (
    <ul>
      {part.map((need, position) => {
        const { id, body, from: agent } = need.message;
        const index = from + position;
        return (
          <li key={id} className="need" {...place(id, index)}>
            {undoable.includes(need) ? (
              <Undo onUndo={() => change(id, () => onUndo([need]))} onOver={onUndoOver}>
                Dismissed “{body}” from {agent}
              </Undo>
            ) : (
              <Item need={need} {...shared} onDismiss={() => change(id, () => onDismiss([need]))} onSent={() => focusFrom(index + 1)} />
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <section ref={section} className={current.length ? "needs has-needs" : "needs"} aria-labelledby="needs-title">
      <h2 id="needs-title" tabIndex={-1}>
        Needs you {current.length > 0 && <span className="badge badge-need">{current.length}</span>}
      </h2>
      {current.length === 0 && (
        <p className="needs-clear">
          {older.length > 0 ? (
            `Nothing new is waiting on you${epic ? ` in ${epic}` : ""}, only ${pluralize(older.length, "request")} older than a day.`
          ) : (
            <NoMessages>
              <CheckIcon />
              All clear. Nothing {epic && `in ${epic} `}is waiting on you.
            </NoMessages>
          )}
        </p>
      )}
      {currentRows.length > 0 && list(currentRows, 0)}
      {older.length + undoableOld.length > 0 && (
        <details className="fold needs-older" open={olderOpen} onToggle={(event) => setOlderOpen(event.currentTarget.open)}>
          <summary>Older{older.length > 0 && ` · ${older.length}`}</summary>
          {olderOpen && (
            <>
              {(allDismissed || older.length > 1) && (
                <div className="needs-all" {...place(ALL, currentRows.length)}>
                  {allDismissed ? (
                    <Undo onUndo={() => change(ALL, () => onUndo(undoableOld))} onOver={onUndoOver}>
                      Dismissed {undoableOld.length} older requests
                    </Undo>
                  ) : (
                    <>
                      <p>You may have answered these in the agent's own terminal.</p>
                      <button type="button" className="btn-ghost" onClick={() => change(ALL, () => onDismiss(older))}>
                        Dismiss all
                      </button>
                    </>
                  )}
                </div>
              )}
              {olderRows.length > 0 && list(olderRows, currentRows.length)}
            </>
          )}
        </details>
      )}
    </section>
  );
}

type ItemProps = Omit<Shared, "onDismiss" | "onUndo" | "onUndoOver"> & { need: Need; onDismiss: () => void; onSent: () => void };

function Item({ need, waiting, agents, epicOf, now, motion, send, onDismiss, onSent }: ItemProps) {
  const { id, from, body, ts, thread } = need.message;
  const epic = epicOf(from);
  // Dismissed while sending, a failure would go unseen.
  const { state } = useAnswer(id);
  const sending = state === "sending";
  return (
    <>
      <Robot seed={from} size={36} status={robotStatus(agents.find((agent) => agent.name === from))} motion={motion} />
      <div className="need-text">
        <p className="need-meta">
          <span className={`need-kind kind-${kindOf(need).toLowerCase()}`}>{kindOf(need)}</span>
          <a className="need-from" href={agentHref(from)}>
            {from}
          </a>
          {epic && (
            <span>
              in <a href={epicHref(epic)}>{epic}</a>
            </span>
          )}
          {thread !== "direct" && <span className="need-thread">on {thread}</span>}
          <time dateTime={ts}>{ago(ts, now)}</time>
        </p>
        <Body text={body} from={from} />
        <AnswerControls message={need.message} needs={waiting} send={send} onSent={onSent} />
      </div>
      {/* The second click of a double click would land on what took this button's place. */}
      {state !== "sent" && (
        <button
          type="button"
          className="need-dismiss"
          aria-disabled={sending}
          title="Clear it from this browser without answering"
          onClick={(event) => !sending && event.detail < 2 && onDismiss()}
        >
          Dismiss
        </button>
      )}
    </>
  );
}

// Waits longer while the pointer is on it or the focus is on its button.
function Undo({ children, onUndo, onOver }: { children: ReactNode; onUndo: () => void; onOver: () => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const over = useRef(onOver);
  over.current = onOver;
  const held = hovered || focused;

  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => over.current(), UNDO_TIME);
    return () => clearTimeout(timer);
  }, [held]);

  return (
    <div className="need-undo" onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}>
      <p className="ellipsis">{children}</p>
      <button
        type="button"
        className="need-dismiss"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onClick={(event) => event.detail < 2 && onUndo()}
      >
        Undo
      </button>
    </div>
  );
}

// A long text starts with its first lines. Open, it scrolls in its own box, so the next item stays close.
function Body({ text, from }: { text: string; from: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);

  useEffect(() => {
    const element = box.current;
    if (!element || open) return;
    const observer = new ResizeObserver(() => setLong(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);

  return (
    <>
      <div
        ref={box}
        className={open ? "need-body is-open" : "need-body"}
        {...(open && { tabIndex: 0, role: "group", "aria-label": `Full text from ${from}` })}
      >
        {text}
      </div>
      {(long || open) && (
        <button type="button" className="need-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show full text"}
        </button>
      )}
    </>
  );
}

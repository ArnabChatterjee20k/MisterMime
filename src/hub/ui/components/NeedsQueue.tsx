import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Envelope } from "../../../lib/envelope";
import type { AgentStatus, SendInput } from "../../../lib/hub-client";
import { answerFor } from "../answers";
import { ago } from "../epics";
import { robotStatus, type Need } from "../model";
import { agentHref, epicHref } from "../route";
import { AnswerControls } from "./AnswerControls";
import { NoMessages } from "./ConnectionStatus";
import { CheckIcon } from "./Icons";
import { Robot } from "./Robot";

type Props = {
  // Newest first.
  needs: Need[];
  agents: AgentStatus[];
  epicOf: (agent: string) => string | undefined;
  now: number;
  motion: boolean;
  send: (input: SendInput) => Promise<Envelope>;
};

const kindOf = ({ message, kind }: Need) => (message.intent === "blocked" ? "Blocked" : kind === "decision" ? "Decision" : "Question");

// Everything that waits for the human, answered in place on the thread it was asked on.
export function NeedsQueue({ needs, agents, epicOf, now, motion, send }: Props) {
  const section = useRef<HTMLElement>(null);
  const items = useRef(new Map<string, HTMLLIElement>());
  // The item that had the focus last, and its place in the list.
  const last = useRef<{ id: string; index: number } | null>(null);

  // To the next request that isn't answered yet, else the one before it, else the heading. The item gets the
  // focus and not its Approve button, so pressing Enter twice can't approve the next one too.
  const focusFrom = (index: number) => {
    const next = [...needs.slice(index), ...needs.slice(0, index).reverse()].find(({ message }) => answerFor(message.id).state !== "sent");
    const target = next ? items.current.get(next.message.id) : section.current?.querySelector("h2");
    target?.focus();
  };

  // An item can leave while it has the focus: its answer came back first, or was given elsewhere.
  useLayoutEffect(() => {
    if (!last.current || needs.some(({ message }) => message.id === last.current?.id)) return;
    const { index } = last.current;
    last.current = null;
    if (document.activeElement === document.body) focusFrom(index);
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
        title.focus();
      });
    };
  }, []);

  return (
    <section ref={section} className={needs.length ? "needs has-needs" : "needs"} aria-labelledby="needs-title">
      <h2 id="needs-title" tabIndex={-1}>
        Needs you {needs.length > 0 && <span className="badge badge-need">{needs.length}</span>}
      </h2>
      {needs.length === 0 && (
        <p className="needs-clear">
          <NoMessages>
            <CheckIcon />
            All clear. Nothing is waiting on you.
          </NoMessages>
        </p>
      )}
      {needs.length > 0 && (
        <ul>
          {needs.map((need, index) => {
            const { id, from, body, ts, thread } = need.message;
            const epic = epicOf(from);
            return (
              <li
                key={id}
                className="need"
                tabIndex={-1}
                ref={(element) => {
                  if (element) items.current.set(id, element);
                  return () => void items.current.delete(id);
                }}
                onFocus={() => (last.current = { id, index })}
              >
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
                  <AnswerControls message={need.message} needs={needs} send={send} onSent={() => focusFrom(index + 1)} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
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

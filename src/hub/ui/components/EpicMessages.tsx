import { useState } from "react";
import type { Envelope } from "../../../lib/messages";
import { ago } from "../epics";
import { EVERYONE, INTENT_STYLE, YOU } from "../model";
import { agentHref } from "../route";
import { NoMessages } from "./ConnectionStatus";

const PAGE = 20;

const Name = ({ name }: { name: string }) =>
  name === YOU ? <>you</> : name === EVERYONE ? <>everyone</> : <a href={agentHref(name)}>{name}</a>;

// What an epic's agents said to each other and to you, newest first. Read-only: answers go in an
// agent's own conversation, one click away on its name.
export function EpicMessages({ messages, now }: { messages: Envelope[]; now: number }) {
  const [shown, setShown] = useState(PAGE);
  const newest = messages.slice(-shown).reverse();
  return (
    <section className="epic-messages" aria-labelledby="epic-messages-title">
      <h2 id="epic-messages-title">Messages</h2>
      {messages.length === 0 && (
        <p className="quiet">
          <NoMessages>No messages in this epic yet.</NoMessages>
        </p>
      )}
      <ol>
        {newest.map((message) => {
          const style = INTENT_STYLE[message.intent] ?? INTENT_STYLE.report;
          return (
            <li key={message.id}>
              <p className="epic-message-meta">
                <Name name={message.from} />
                <span>to</span>
                <Name name={message.to} />
                <span className="pill" style={{ background: style.bg, color: style.fg }}>{style.label}</span>
                <time dateTime={message.ts}>{ago(message.ts, now)}</time>
              </p>
              <p className="epic-message-body">{message.body}</p>
            </li>
          );
        })}
      </ol>
      {messages.length > shown && (
        <button type="button" className="btn-ghost" onClick={() => setShown(shown + PAGE)}>
          Show older messages
        </button>
      )}
    </section>
  );
}

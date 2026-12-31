import { useRef } from "react";
import type { Envelope } from "../../../lib/envelope";
import type { SendInput } from "../../../lib/hub-client";
import { answerTo } from "../../../lib/needs";
import { answerFor, updateAnswer, useAnswer } from "../answers";
import type { Need } from "../model";
import { CheckIcon } from "./Icons";

type Props = {
  // The request to answer.
  message: Envelope;
  // Everything that waits for you, to tell this request from others on its thread.
  needs: Need[];
  send: (input: SendInput) => Promise<Envelope>;
  // The answer was sent while the focus was in here, so it needs a new place.
  onSent?: () => void;
};

// Answers one request where it is shown: Approve or Deny for a decision, a written reply for every kind.
export function AnswerControls({ message, needs, send, onSent }: Props) {
  const { id, from, thread, intent } = message;
  const { draft, state, text, error } = useAnswer(id);
  const root = useRef<HTMLDivElement>(null);
  const decision = intent === "needs_decision";
  const sending = state === "sending";
  const note = draft.trim();

  async function answer(words: string) {
    // Read from the store, not from this render: a second click can come before the next one.
    if (!words || answerFor(id).state !== "open") return;
    updateAnswer(id, { state: "sending", text: words, error: null });
    try {
      const body = answerTo(message, words, needs.map((need) => need.message));
      await send({ to: from, thread, intent: "report", body });
    } catch (cause) {
      updateAnswer(id, { state: "open", error: cause instanceof Error ? cause.message : String(cause) });
      return;
    }
    const focused = document.activeElement;
    const inHere = root.current !== null && (root.current.contains(focused) || focused === document.body);
    updateAnswer(id, { state: "sent", draft: "" });
    if (inHere) onSent?.();
  }

  // A note written before pressing Approve or Deny goes along.
  const decide = (word: string) => void answer(note ? `${word} ${note}` : word);

  return (
    <div className="answer" ref={root}>
      {state === "sent" ? (
        <p className="answer-sent" role="status">
          <CheckIcon />
          <span>
            Sent: “{text}” <span className="answer-wait">Waiting for the hub to confirm.</span>
          </span>
        </p>
      ) : (
        <form
          className="answer-form"
          aria-busy={sending}
          onSubmit={(event) => {
            event.preventDefault();
            void answer(note);
          }}
        >
          <textarea
            rows={1}
            value={draft}
            readOnly={sending}
            aria-label={`Reply to ${from}`}
            placeholder={decision ? "Reply, or add a note…" : "Reply…"}
            onChange={(event) => updateAnswer(id, { draft: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void answer(note);
            }}
          />
          {/* aria-disabled, not disabled: a disabled button would drop the focus. */}
          <div className="answer-buttons">
            <button type="submit" className={decision ? "btn-ghost" : "btn-light"} aria-disabled={sending || !note}>
              Send reply
            </button>
            {decision && (
              <>
                <button type="button" className="btn-ghost" aria-disabled={sending} onClick={() => decide("Denied.")}>
                  Deny
                </button>
                <button type="button" className="btn-light" aria-disabled={sending} onClick={() => decide("Approved.")}>
                  Approve
                </button>
              </>
            )}
          </div>
        </form>
      )}
      {sending && (
        <p className="answer-wait" role="status">
          Sending…
        </p>
      )}
      {error && (
        <p className="answer-error" role="alert">
          Not sent: {error}
        </p>
      )}
    </div>
  );
}

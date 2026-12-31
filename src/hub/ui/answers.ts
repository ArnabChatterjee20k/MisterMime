import { useSyncExternalStore } from "react";

export type Answer = {
  draft: string;
  // "sent" lasts until the message comes back on the live connection and answers the request.
  state: "open" | "sending" | "sent";
  // What was sent last, without the quote.
  text: string;
  error: string | null;
};

const EMPTY: Answer = { draft: "", state: "open", text: "", error: null };

// Answers being written or sent, by the id of the message they answer. They live outside the components,
// so a draft survives changing the view, and an answer sent in one place can't be sent again in another.
const answers = new Map<string, Answer>();
const listeners = new Set<() => void>();

const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => void listeners.delete(changed);
};

export const answerFor = (id: string) => answers.get(id) ?? EMPTY;

export function updateAnswer(id: string, change: Partial<Answer>) {
  answers.set(id, { ...answerFor(id), ...change });
  for (const changed of listeners) changed();
}

export const useAnswer = (id: string) => useSyncExternalStore(subscribe, () => answerFor(id));

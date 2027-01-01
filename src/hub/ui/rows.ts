import type { Envelope } from "../../core/envelope";
import { YOU } from "./model";

// One entry of a conversation: a message, or a run of progress reports shown as one line.
export type Row = { kind: "message"; message: Envelope } | { kind: "updates"; messages: Envelope[] };

// Oldest first. Only the first `settled` messages can fold, and the newest of those stays open.
// Nothing in `waiting` ever folds, nor does an agent's first report after you wrote to it: that is its answer.
export function rowsOf(messages: Envelope[], waiting: ReadonlySet<string>, settled = messages.length): Row[] {
  const rows: Row[] = [];
  let run: Envelope[] = [];
  // The agents and threads you wrote to that haven't answered yet.
  const unanswered = new Set<string>();
  const endRun = () => {
    if (run.length > 1) rows.push({ kind: "updates", messages: run });
    else run.forEach((message) => rows.push({ kind: "message", message }));
    run = [];
  };
  messages.forEach((message, index) => {
    if (message.from === YOU) unanswered.add(`${message.to} ${message.thread}`);
    const answers = message.to === YOU && unanswered.delete(`${message.from} ${message.thread}`);
    const folds = message.intent === "report" && message.from !== YOU && !answers && !waiting.has(message.id) && index < settled - 1;
    if (folds) return void run.push(message);
    endRun();
    rows.push({ kind: "message", message });
  });
  endRun();
  return rows;
}

export const rowKey = (row: Row) => (row.kind === "message" ? row.message.id : `updates-${row.messages[0]!.id}`);

const LONG = { characters: 900, lines: 18 };
const SHORT = { characters: 600, lines: 12 };

// The start of a long message, cut between words, or null when it is short enough to show whole.
export function shortened(body: string): string | null {
  const lines = body.split("\n");
  if (body.length <= LONG.characters && lines.length <= LONG.lines) return null;
  const start = lines.slice(0, SHORT.lines).join("\n");
  if (start.length <= SHORT.characters) return `${start.trimEnd()}\n…`;
  const cut = start.slice(0, SHORT.characters);
  const space = cut.search(/\s\S*$/);
  return space > 0 ? `${cut.slice(0, space).trimEnd()} …` : `${cut}…`;
}

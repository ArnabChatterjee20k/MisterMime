import { expect, test } from "bun:test";
import type { Envelope } from "./envelope";
import { answerTo, isAnswered, waiting } from "./needs";

let count = 0;
const asked = (body: string, more: Partial<Envelope> = {}): Envelope => ({
  id: `m-${++count}`,
  from: "atlas-tiles",
  to: "you",
  thread: "colors",
  intent: "needs_decision",
  body,
  ts: "2030-01-15T12:00:00.000Z",
  ...more,
});
const reply = (body: string, more: Partial<Envelope> = {}) => asked(body, { from: "you", to: "atlas-tiles", intent: "report", ...more });

test("questions, decisions and blockers wait for the human, nothing else does", () => {
  const messages = [
    asked("a", { intent: "ask" }),
    asked("b"),
    asked("c", { intent: "blocked" }),
    asked("d", { intent: "report" }),
    asked("e", { intent: "done" }),
    asked("f", { to: "*" }),
    asked("g", { to: "atlas-search" }),
  ];
  expect(waiting(messages).map((message) => message.body)).toEqual(["a", "b", "c"]);
});

test("a plain reply answers what that agent asked before on that thread", () => {
  const [first, second, later] = [asked("May I use blue?"), asked("May I use red?"), asked("And green?")];
  expect(waiting([first, second, reply("Both are fine."), later])).toEqual([later]);
  expect(waiting([first, reply("Yes", { thread: "direct" }), reply("Yes", { to: "atlas-search" })])).toEqual([first]);
});

test("with several requests on a thread, an answer quotes its own and leaves the others", () => {
  const [first, second] = [asked("May I use blue?\n\nIt fits the sea."), asked("May I use red?")];
  const body = answerTo(first, "Approved.", [second, first]);
  expect(body).toBe("> May I use blue? It fits the sea.\n\nApproved.");
  expect(waiting([first, second, reply(body)])).toEqual([second]);
});

test("a single request on its thread is answered without a quote", () => {
  const first = asked("May I use blue?");
  const elsewhere = [asked("x", { thread: "direct" }), asked("y", { from: "atlas-search" })];
  expect(answerTo(first, "Approved.", [first, ...elsewhere])).toBe("Approved.");
});

test("a quote is short, but long enough to tell similar requests apart", () => {
  const start = "The map needs a decision. ".repeat(10);
  const [first, second, third] = [asked(`${start}May I use blue?`), asked(`${start}May I use red?`), asked("Something else")];
  const answer = answerTo(second, "Denied.", [first, second, third]);
  expect(waiting([first, second, third, reply(answer)])).toEqual([first, third]);

  const long = asked("word ".repeat(400));
  const short = answerTo(long, "Approved.", [long, third]);
  expect(short.length).toBeLessThan(140);
  expect(isAnswered([long, reply(short)], long)).toBe(true);
});

test("a quote never ends in half an emoji", () => {
  const first = asked("a" + "🗺️".repeat(100));
  expect(answerTo(first, "Yes", [first, asked("b")]).isWellFormed()).toBe(true);
});

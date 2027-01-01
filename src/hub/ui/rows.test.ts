import { expect, test } from "bun:test";
import type { Envelope } from "../../core/envelope";
import { rowsOf, shortened } from "./rows";

const message = (id: string, extra: Partial<Envelope> = {}): Envelope => ({
  id, from: "atlas-tiles", to: "atlas-coordinator", thread: "direct", intent: "report", body: id, ts: "2030-01-15T12:00:00Z", ...extra,
});
// A message as its id, a run as the ids in brackets.
const shape = (messages: Envelope[], waiting: string[] = [], settled?: number) =>
  rowsOf(messages, new Set(waiting), settled).map((row) => (row.kind === "message" ? row.message.id : `[${row.messages.map((m) => m.id).join(" ")}]`));

test("folds reports in a row, but not a single one, nor the newest message", () => {
  expect(shape([message("a"), message("b"), message("c", { intent: "done" }), message("d"), message("e", { intent: "blocked" }), message("f"), message("g"), message("h")]))
    .toEqual(["[a b]", "c", "d", "e", "[f g]", "h"]);
});

test("never folds what waits for you, or what you wrote", () => {
  expect(shape([message("a"), message("b"), message("c", { to: "you" }), message("d"), message("e"), message("f", { from: "you" }), message("g", { from: "you" }), message("h")], ["c"]))
    .toEqual(["[a b]", "c", "[d e]", "f", "g", "h"]);
});

test("keeps an agent's answer to you open, on the thread you asked on", () => {
  const asked = message("ask", { from: "you", to: "atlas-tiles", intent: "ask", thread: "cache" });
  const answer = message("answer", { to: "you", thread: "cache" });
  expect(shape([asked, message("a", { to: "you" }), message("b"), answer, message("c"), message("d"), message("e")]))
    .toEqual(["ask", "[a b]", "answer", "[c d]", "e"]);
});

test("leaves messages that arrived since the list was opened unfolded", () => {
  expect(shape([message("a"), message("b"), message("c"), message("d"), message("e")], [], 3)).toEqual(["[a b]", "c", "d", "e"]);
});

test("shortens only long messages, between words", () => {
  expect(shortened("word ".repeat(180).trim())).toBeNull();
  const short = shortened("word ".repeat(300))!;
  expect(short).toEndWith("word …");
  expect(short.length).toBeLessThanOrEqual(602);
  expect(shortened(Array(30).fill("line").join("\n"))!.split("\n")).toHaveLength(13);
});

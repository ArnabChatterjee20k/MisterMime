import { expect, test } from "bun:test";
import type { Envelope } from "../../core/envelope";
import { mergeMessages } from "./hub";
import { retryDelay } from "./live";

test("waits longer after each failure, up to a minute, and never less than half of that", () => {
  expect([0, 1, 2, 5, 6, 50].map((failures) => retryDelay(failures, 1))).toEqual([1000, 2000, 4000, 32_000, 60_000, 60_000]);
  expect(retryDelay(50, 0)).toBe(30_000);
});

test("adds what was read to what arrived meanwhile, once and in order", () => {
  const at = (id: string, minute: number): Envelope => ({
    id,
    from: "atlas-tiles",
    to: "you",
    thread: "direct",
    intent: "report",
    body: id,
    ts: new Date(minute * 60_000).toISOString(),
  });
  const known = [at("old", 1), at("both", 3), at("live", 5)];
  const read = [at("missed", 2), at("both", 3), at("also-missed", 4)];
  expect(mergeMessages(known, read).map((message) => message.id)).toEqual(["old", "missed", "both", "also-missed", "live"]);
});

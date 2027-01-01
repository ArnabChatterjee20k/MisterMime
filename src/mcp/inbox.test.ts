import { expect, test } from "bun:test";
import type { Envelope } from "../core/envelope";
import { createInbox, type InboxOptions } from "./inbox";

// A harness and a terminal that exist only here: the inbox works with any.
const message = (id: string): Envelope => ({ id, from: "peer", to: "me", thread: "direct", intent: "ask", body: `body of ${id}`, ts: "" });

function setup(options: Partial<InboxOptions> = {}) {
  const screen = { text: "" };
  const typed: string[] = [];
  const sent: unknown[] = [];
  const logs: string[] = [];
  const inbox = createInbox({
    harness: {
      channel: { capabilities: {}, arrival: "", notification: ({ id }) => ({ method: "message", params: { id } }) },
      isAsking: (text) => text === "question",
    },
    terminal: { readPane: () => screen.text, typeInto: (_pane, text) => void typed.push(text) },
    typed: ({ id }) => id,
    notify: async (notification) => void sent.push(notification.params.id),
    log: (...args) => void logs.push(args.join(" ")),
    recheckMs: 1,
    ...options,
  });
  return { inbox, screen, typed, sent, logs };
}

test("messages before the handshake wait for it, in order", async () => {
  const { inbox, sent } = setup();
  await inbox.deliver(message("a"));
  await inbox.deliver(message("b"));
  expect(sent).toEqual([]);
  inbox.open();
  await inbox.deliver(message("c"));
  expect(sent).toEqual(["a", "b", "c"]);
});

test("nothing is typed while the pane asks something, then everything is, in order", async () => {
  const { inbox, screen, typed, sent } = setup({ pane: "%1" });
  inbox.open();
  screen.text = "question";
  const first = inbox.deliver(message("a"));
  await inbox.deliver(message("b"));
  await Bun.sleep(10);
  expect(typed).toEqual([]);
  screen.text = "";
  await first;
  expect(typed).toEqual(["a", "b"]);
  expect(sent).toEqual([]);
});

test("a message that can't be delivered is logged with its id, and the next one still arrives", async () => {
  const typed: string[] = [];
  const typeInto = (_pane: string, text: string) => {
    if (text === "bad") throw new Error("pane is gone");
    typed.push(text);
  };
  const pane = setup({ pane: "%1", terminal: { readPane: () => "", typeInto } });
  pane.inbox.open();
  await pane.inbox.deliver(message("bad"));
  await pane.inbox.deliver(message("good"));
  expect(typed).toEqual(["good"]);
  expect(pane.logs).toContain("could not type bad into %1: pane is gone");

  const mcp = setup({ notify: () => Promise.reject(new Error("closed")) });
  mcp.inbox.open();
  await mcp.inbox.deliver(message("lost"));
  expect(mcp.logs).toContain("could not deliver lost to the session: closed");
});

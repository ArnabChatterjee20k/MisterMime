import { expect, test } from "bun:test";
import { START_COMMAND } from "./about";
import { claudeCode, sessionFromArgs } from "./harness";

test("a session listens only when it was started with the channel", () => {
  expect(sessionFromArgs(START_COMMAND)).toEqual({ oneShot: false, listens: true });
  expect(sessionFromArgs("claude --channels server:mister-mime")).toEqual({ oneShot: false, listens: true });
  expect(sessionFromArgs("claude --resume abc")).toEqual({ oneShot: false, listens: false });
  expect(sessionFromArgs("claude --channels server:other")).toEqual({ oneShot: false, listens: false });
  // When the parent can't be inspected, staying off the bus would be the worse mistake.
  expect(sessionFromArgs(null)).toEqual({ oneShot: false, listens: true });
});

test("a print run is one-shot, a flag that only starts with -p isn't", () => {
  expect(sessionFromArgs(`${START_COMMAND} -p hello`).oneShot).toBe(true);
  expect(sessionFromArgs("claude --print").oneShot).toBe(true);
  expect(sessionFromArgs("claude --plugin-dir /x --permission-mode plan").oneShot).toBe(false);
});

test("a message becomes a channel event with its sender, thread and id", () => {
  const message = { id: "m1", from: "peer", to: "me", thread: "direct", intent: "ask", body: "Hi", ts: "" } as const;
  expect(claudeCode.channel.notification(message)).toEqual({
    method: "notifications/claude/channel",
    params: { content: "Hi", meta: { from: "peer", to: "me", thread: "direct", intent: "ask", id: "m1" } },
  });
  expect(claudeCode.channel.notification({ ...message, epic: "waf" }).params).toMatchObject({ meta: { epic: "waf" } });
});

test("resuming continues a conversation, otherwise one starts under the given id", () => {
  const spec = { tab: "t", agent: "a", cwd: "/repo", env: {}, sessionId: "s1" };
  expect(claudeCode.launch(spec).command.join(" ")).toContain("--session-id s1");
  expect(claudeCode.launch({ ...spec, resume: true }).command.join(" ")).toContain("--resume s1");
});

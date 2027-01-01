import { expect, test } from "bun:test";
import { fakeAppwrite } from "./fake";
import { HUB_NAME } from "../../core/names";
import { envelope, HUMAN, type Intent } from "../../core/envelope";
import { RECENT, worthShowing } from "../../core/history";
import { appwriteBus } from "./bus";
import { LOOK_BACK } from "../../core/needs";

function bus() {
  const appwrite = fakeAppwrite();
  const { deliver, history } = appwriteBus({ server: appwrite.server, endpoint: "", hubEndpoint: "", projectId: "", pushProvider: "push" });
  const send = async (from: string, to: string, body: string, intent: Intent = "report") =>
    deliver(envelope({ from, to, body, intent, thread: "colors" }), { agents: [to === HUMAN ? HUB_NAME : to] });
  const chatter = async (count: number) => {
    for (let index = 0; index < count; index++) await send("atlas-search", "atlas-tiles", `chatter ${index}`);
  };
  const bodies = async () => {
    appwrite.calls.length = 0;
    return (worthShowing(await history(LOOK_BACK))).map((message) => message.body);
  };
  return { ...appwrite, send, chatter, bodies };
}

test("a quiet bus takes one request, and comes back oldest first", async () => {
  const { chatter, bodies, calls } = bus();
  await chatter(3);
  expect(await bodies()).toEqual(["chatter 0", "chatter 1", "chatter 2"]);
  expect(calls).toEqual(["messaging.listMessages"]);
});

test("a request that waits is kept behind a busy day's messages, an answered one is not", async () => {
  const { send, chatter, bodies, calls } = bus();
  await send("atlas-tiles", HUMAN, "May I use blue?", "needs_decision");
  await send(HUMAN, "atlas-tiles", "Approved.");
  await send("atlas-tiles", HUMAN, "May I use red?", "needs_decision");
  await chatter(330);

  const found = await bodies();
  expect(found).toHaveLength(RECENT + 1);
  expect(found.slice(0, 2)).toEqual(["May I use red?", "chatter 280"]);
  expect(found.at(-1)).toBe("chatter 329");
  expect(calls).toHaveLength(4);
});

test("looks back a bounded number of messages", async () => {
  const { send, chatter, bodies, calls } = bus();
  await send("atlas-tiles", HUMAN, "too old", "ask");
  await send("atlas-tiles", HUMAN, "just in reach", "ask");
  await chatter(LOOK_BACK - 1);

  expect(await bodies()).toHaveLength(RECENT + 1);
  expect((await bodies())[0]).toBe("just in reach");
  expect(calls).toHaveLength(LOOK_BACK / 100);
});

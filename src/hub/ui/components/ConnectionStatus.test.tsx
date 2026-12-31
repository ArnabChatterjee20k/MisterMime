import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { HubStatus } from "../hub";
import { HubContext, NoMessages } from "./ConnectionStatus";

const shown = (messages: HubStatus) =>
  renderToStaticMarkup(
    <HubContext value={{ status: { agents: "ready", messages }, link: { trouble: false, trying: false }, retry: () => {} }}>
      <NoMessages>No messages yet.</NoMessages>
    </HubContext>,
  );

test("only says that there are no messages once they have loaded", () => {
  expect(shown("ready")).toBe("No messages yet.");
  expect(shown("loading")).toContain("Loading messages…");
  expect(shown("failed")).toContain("The messages couldn&#x27;t be loaded.");
});

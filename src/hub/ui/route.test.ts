import { expect, test } from "bun:test";
import { hrefFor, parseHash, type View } from "./route";

test("every view survives a trip through the address", () => {
  const views: View[] = [
    { kind: "overview" },
    { kind: "everyone" },
    { kind: "epic", name: "atlas" },
    { kind: "epic", name: "a/b c#d%" },
    { kind: "agent", name: "atlas-tiles" },
  ];
  for (const view of views) expect(parseHash(hrefFor(view))).toEqual(view);
});

test("anything unknown opens the overview", () => {
  for (const hash of ["", "#", "#/", "#/nope", "#/epic", "#/epic/", "#/agent/a/b", "#/agent/%E0%A4%A"]) {
    expect(parseHash(hash)).toEqual({ kind: "overview" });
  }
});

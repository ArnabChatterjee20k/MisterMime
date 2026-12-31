import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "../../deploy";
import { FAKE_KEY } from "./fake";

// The dev mode must stay out of what `mime deploy` ships, and must not open a way around sign-in.
const FAKE = ["mimeDev", FAKE_KEY, "owner@example.com", "atlas-coordinator"];

type Answer = { body: string; status: number };
type Hub = (context: unknown) => Promise<Answer>;

let out: string;
let hub: Hub;

const read = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"))
    .join("\n");

// Calls the deployed function the way Appwrite does.
const call = (path: string, { query = "", method = "GET", headers = {} as Record<string, string> } = {}) =>
  hub({
    req: { method, path, url: `http://hub.test${path}${query}`, headers, bodyText: "{}" },
    res: { text: (body: string, status = 200): Answer => ({ body, status }) },
    error: () => {},
  });

beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), "mime-production-"));
  await build(join(out, "production"));
  // Nothing listens here, so no token can be confirmed.
  process.env.APPWRITE_FUNCTION_API_ENDPOINT = "http://127.0.0.1:1/v1";
  process.env.APPWRITE_FUNCTION_PROJECT_ID = "test";
  process.env.MIME_ENDPOINT = "http://127.0.0.1:1/v1";
  process.env.MIME_KEY = "test-key";
  process.env.MIME_PUSH_PROVIDER = "test";
  hub = (await import(join(out, "production/function/main.js"))).default;
});

afterAll(() => rmSync(out, { recursive: true, force: true }));

test("the production bundle contains nothing of the fake bus", async () => {
  const production = read(join(out, "production/function"));
  for (const text of FAKE) expect(production.includes(text)).toBe(false);
  expect(production).toContain("/api/config");

  // The same search finds all of it in the dev page, so the check above can fail.
  await Bun.build({ entrypoints: [join(import.meta.dir, "index.html")], outdir: join(out, "dev"), minify: true });
  const dev = read(join(out, "dev"));
  for (const text of FAKE) expect(dev.includes(text)).toBe(true);
});

test("a scenario in the address changes nothing on the deployed dashboard", async () => {
  const plain = await call("/");
  expect(plain.status).toBe(200);
  expect(await call("/", { query: "?scenario=epics" })).toEqual(plain);
});

test("the deployed hub still refuses anyone who isn't signed in as an owner", async () => {
  const requests: [method: string, path: string][] = [
    ["GET", "/api/agents"],
    ["GET", "/api/messages"],
    ["GET", "/api/access"],
    ["GET", "/api/setup"],
    ["POST", "/api/send"],
    ["DELETE", "/api/agents/atlas-tiles"],
  ];
  const strangers: Record<string, string>[] = [{}, { authorization: "Bearer fake" }, { "x-mime-key": FAKE_KEY }];
  for (const [method, path] of requests) {
    for (const headers of strangers) {
      const { status } = await call(path, { query: "?scenario=epics", method, headers });
      expect({ method, path, headers, status }).toEqual({ method, path, headers, status: 401 });
    }
  }
});

import { readdir, readFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hubProviders } from "../providers/active/hub";
import { createHub } from "./api";

// The hub as an Appwrite Function (Node runtime). It serves the dashboard and the API from one domain.
// Another host needs its own version of this file; createHub takes a plain Request.

type Context = {
  req: { method: string; path: string; url: string; headers: Record<string, string>; bodyText: string };
  res: { text: (body: string, status?: number, headers?: Record<string, string>) => unknown };
  error: (message: unknown) => void;
};

const UI = join(dirname(fileURLToPath(import.meta.url)), "ui");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};
const uiFiles = readdir(UI);

async function serveUi(path: string, res: Context["res"]) {
  const name = path === "/" ? "index.html" : path.slice(1);
  // Only files that are in the bundle, so a path can never reach outside it.
  if (!(await uiFiles).includes(name)) return res.text(JSON.stringify({ error: "Not found" }), 404, { "content-type": "application/json" });
  const cache = name === "index.html" ? "no-cache" : "public, max-age=31536000, immutable";
  return res.text(await readFile(join(UI, name), "utf8"), 200, {
    "content-type": TYPES[extname(name)] ?? "application/octet-stream",
    "cache-control": cache,
  });
}

export default async ({ req, res, error }: Context) => {
  if (req.method === "GET" && !req.path.startsWith("/api/")) return serveUi(req.path, res);

  const env = process.env;
  const hub = createHub({
    ...hubProviders(env, req.headers),
    key: env.MIME_KEY!,
    edge: env.MIME_EDGE ?? "<path to MisterMime>/src/mcp/edge.ts",
  });
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const response = await hub(new Request(req.url, { method: req.method, headers: req.headers, body: hasBody ? req.bodyText : undefined }));
  if (response.status >= 500) error(await response.clone().text());
  return res.text(await response.text(), response.status, { "content-type": "application/json" });
};

import { parseArgs } from "node:util";
import index from "./index.html";
import { SCENARIOS } from "./scenarios";

// The dashboard on fake data, for this machine only. It serves the page and nothing else: no hub API,
// no Appwrite, no .env.
const { values } = parseArgs({
  options: { port: { type: "string", default: "5210" }, "no-hmr": { type: "boolean", default: false } },
});

const port = Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`"${values.port}" is not a port`);
  process.exit(1);
}

try {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    development: values["no-hmr"] ? false : { hmr: true },
    routes: { "/": index },
    fetch: () => new Response("Not found", { status: 404 }),
  });
  // The browser tests read the port from this line (playwright.config.ts).
  console.log(`Dashboard with fake data: http://127.0.0.1:${server.port}\n`);
  for (const [name, { about }] of Object.entries(SCENARIOS)) {
    console.log(`  ${`http://127.0.0.1:${server.port}/?scenario=${name}`.padEnd(52)} ${about}`);
  }
  console.log("\nAdd &live=1 to have agents keep talking.");
} catch (error) {
  if ((error as { code?: string }).code !== "EADDRINUSE") throw error;
  console.error(`Port ${port} is taken. Choose another one: bun run dev --port <port>, or --port 0 for any free one.`);
  process.exit(1);
}

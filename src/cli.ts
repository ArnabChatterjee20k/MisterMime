#!/usr/bin/env bun
import { resolve } from "node:path";
import { deploy } from "./deploy";
import { addOwner, listOwners, removeOwner } from "./lib/agents";
import { serverClient } from "./lib/appwrite";
import { hubConfig, readConfig, registerMcp, runClaude, SERVER } from "./lib/config";
import { loadDeployEnv, useEnvFile } from "./lib/env";
import { HubClient } from "./lib/hub-client";
import { INTENTS, type Intent } from "./lib/messages";

const EDGE = resolve(import.meta.dir, "mcp/edge.ts");
const START_COMMAND = `claude --dangerously-load-development-channels server:${SERVER}`;

const USAGE = `mime: talk to the MisterMime hub

  mime deploy [--rotate-key]      deploy the hub as an Appwrite Function and add the MCP server to Claude Code
  --env <file>                    use another env file, e.g. .env.cloud for Appwrite Cloud
  mime owner add|remove <email>   let a person sign in to the dashboard, or stop them
  mime owner list                 who can sign in
  mime dashboard                  print the dashboard address
  mime join <hub-url> <bus-key>   put this machine on an existing bus (the dashboard's setup command)
  mime install                    register the MCP server again (after moving this repo)
  mime uninstall                  remove it from Claude Code
  mime agents                     list agents and who is online
  mime send <to> <text...>        send as you ("*" for everyone); --intent ask|delegate|report|done|needs_decision
  mime messages                   recent message history
  mime remove <name>              remove an agent (a running session can sign in again with its connect tool)

Then start any session with:  ${START_COMMAND}`;

const hub = new HubClient();

// Reads a line without echoing it, for passwords.
async function readSecret(question: string) {
  process.stdout.write(question);
  process.stdin.setRawMode?.(true);
  process.stdin.resume();
  let value = "";
  for await (const chunk of process.stdin) {
    for (const char of String(chunk)) {
      if (char === "\u0003") process.exit(130);
      if (char === "\r" || char === "\n") {
        process.stdin.setRawMode?.(false);
        process.stdin.pause();
        process.stdout.write("\n");
        return value;
      }
      value = char === "\u007f" ? value.slice(0, -1) : value + char;
    }
  }
  return value;
}

const args = process.argv.slice(2);
const command = args.shift();
const envFile = takeFlag("env");
if (envFile) useEnvFile(envFile);

function takeFlag(name: string) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const [, value] = args.splice(index, 2);
  return value;
}

// Channels need Claude Code 2.1.224 or newer.
const MIN_CLAUDE = [2, 1, 224];

function checkClaudeVersion() {
  const result = runClaude(["--version"]);
  if (result.error || result.status !== 0) throw new Error("Could not run `claude`. Install Claude Code and make sure it is on your PATH.");
  const version = (result.stdout.match(/(\d+)\.(\d+)\.(\d+)/) ?? []).slice(1).map(Number);
  if (version.length !== 3) return;
  const [major, minor, patch] = version as [number, number, number];
  const [wantMajor, wantMinor, wantPatch] = MIN_CLAUDE as [number, number, number];
  const tooOld = major !== wantMajor ? major < wantMajor : minor !== wantMinor ? minor < wantMinor : patch < wantPatch;
  if (tooOld) throw new Error(`Claude Code ${version.join(".")} is too old for MisterMime. Run \`claude update\` (needs ${MIN_CLAUDE.join(".")}+).`);
}

try {
  switch (command) {
    case "deploy": {
      const deployed = await deploy({ rotateKey: args.includes("--rotate-key") });
      const owners = await listOwners(serverClient(loadDeployEnv()));
      console.log(`\nThe hub is live at ${deployed.hub}\nAdded "${SERVER}" to Claude Code on this machine. Start a session with:\n\n  ${START_COMMAND}\n`);
      if (!owners.length) console.log("No one can sign in to the dashboard yet. Add yourself: bun run mime owner add <email>");
      console.log();
      break;
    }
    case "owner": {
      const [action, email] = args;
      const server = serverClient(loadDeployEnv());
      if (action === "list") {
        const owners = await listOwners(server);
        console.log(owners.length ? owners.join("\n") : "No owners yet. Add one: bun run mime owner add <email>");
      } else if (action === "add" && email) {
        const { created } = await addOwner(server, email, async () => {
          const password = await readSecret(`New password for ${email} (8+ characters): `);
          if (password.length < 8) throw new Error("The password needs at least 8 characters.");
          return password;
        });
        console.log(`${email} can sign in to the dashboard${created ? " with that password" : " with their existing password"}.`);
      } else if (action === "remove" && email) {
        console.log((await removeOwner(server, email)) ? `${email} can no longer sign in.` : `${email} was not an owner.`);
      } else {
        throw new Error("Usage: mime owner add|remove <email>, or mime owner list");
      }
      break;
    }
    case "dashboard": {
      console.log(hubConfig().hub);
      break;
    }
    case "join": {
      const [address, key] = args;
      if (!address || !key) throw new Error("Usage: mime join <hub-url> <bus-key>. Copy both from the dashboard's setup command.");
      checkClaudeVersion();
      const config = { hub: address.replace(/\/$/, ""), key };
      // Checks the address and the key before touching Claude Code's config.
      const agents = await new HubClient(config).agents();
      registerMcp(config, process.execPath, EDGE);
      console.log(`Joined the bus at ${config.hub} (${agents.length} agents so far).\nStart a session on the bus from any repo with:\n\n  ${START_COMMAND}\n`);
      break;
    }
    case "install": {
      const config = readConfig();
      if (!config) throw new Error("Nothing to reinstall. Run `bun run mime deploy`, or the setup command from the dashboard.");
      registerMcp(config, process.execPath, EDGE);
      console.log(`Registered "${SERVER}" for all your Claude Code sessions.\nStart a session on the bus from any repo with:\n\n  ${START_COMMAND}\n`);
      break;
    }
    case "uninstall": {
      const removed = runClaude(["mcp", "remove", "--scope", "user", SERVER]);
      console.log(removed.status === 0 ? `Removed "${SERVER}".` : `"${SERVER}" was not registered.`);
      break;
    }
    case "agents": {
      const agents = await hub.agents();
      if (!agents.length) console.log(`No agents yet. Start a session with: ${START_COMMAND}`);
      for (const agent of agents) {
        const state = agent.online ? agent.presence?.status ?? "online" : "offline";
        const where = agent.presence?.meta.cwd ? `  ${agent.presence.meta.cwd}` : "";
        console.log(`${agent.online ? "●" : "○"} ${agent.name.padEnd(32)} ${state}${where}`);
      }
      break;
    }
    case "send": {
      const intent = takeFlag("intent") as Intent | undefined;
      if (intent && !INTENTS.includes(intent)) throw new Error(`--intent must be one of ${INTENTS.join(", ")}`);
      const [to, ...words] = args;
      if (!to || !words.length) throw new Error("Usage: mime send <to> <text...>");
      const sent = await hub.send({ to, body: words.join(" "), intent });
      console.log(`sent ${sent.id} → ${sent.to}`);
      break;
    }
    case "remove": {
      const [name] = args;
      if (!name) throw new Error("Usage: mime remove <name>");
      await hub.remove(name);
      console.log(`Removed ${name}.`);
      break;
    }
    case "messages": {
      for (const m of await hub.messages()) {
        console.log(`${m.ts.slice(11, 16)}  ${m.from} → ${m.to}  [${m.intent}]  ${m.body}`);
      }
      break;
    }
    default:
      console.log(USAGE);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

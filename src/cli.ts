#!/usr/bin/env bun
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { deploy } from "./deploy";
import { existsSync } from "node:fs";
import { toAgentName } from "./core/names";
import { assertEpicName, briefFor, COORDINATOR_TAB, type Delivery, type Epic, MAIN, mainLaunch, placeholderName, readEpic, sessionLaunch, SKILL, updateEpic, writeEpic } from "./lib/epics";
import { addOwner, listOwners, removeOwner } from "./lib/agents";
import { serverClient } from "./lib/appwrite";
import { hubConfig, readConfig, registerMcp, runClaude, SERVER } from "./lib/config";
import { loadDeployEnv, useEnvFile } from "./lib/env";
import { HubClient } from "./lib/hub-client";
import { INTENTS, type Intent } from "./core/envelope";
import { attachEpic, closeEpic, epicRunning, listEpics, listTabs, openEpic, openTab, reopenTab } from "./lib/terminal";
import { hasTranscript, usageReport } from "./lib/usage";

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
  mime send <to> <text...>        send as you ("*" for everyone); --intent ask|delegate|report|done|needs_decision|blocked
  mime messages                   recent message history
  mime remove <name>              remove an agent (a running session can sign in again with its connect tool)
  mime main [--name <agent>] [--detach]
                                  open the main agent here, in its own tmux session: discuss with it, and it
                                  hands what you decide to epic coordinators
  mime epic [--name <name>] [--board <url>] [--delivery tmux|channel] [--max-workers <n>] [--fresh] [--detach]
                                  open an epic's terminal (tmux) here, with its coordinator, or go back to it.
                                  Without --name the coordinator names the epic once it knows the work.
                                  --max-workers sets how many workers may run at once (default 3).
                                  An epic opened again continues its coordinator's conversation, unless --fresh
  mime epic restart <name>        restart the coordinator in place, with its role and conversation; workers keep running
  mime epic list                  open epics
  mime epic stop <name>           close the epic's terminal and every session in it
  mime usage <epic>               what the epic's sessions on this machine used: cost, context size, reloads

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

function takeSwitch(name: string) {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return false;
  args.splice(index, 1);
  return true;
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
    case "main": {
      const agent = toAgentName(takeFlag("name") ?? MAIN);
      const detach = takeSwitch("detach");
      if (!epicRunning(MAIN)) {
        checkClaudeVersion();
        hubConfig();
        openEpic(MAIN, mainLaunch({ agent, cwd: process.cwd() }));
        console.log(`Opened the main agent "${agent}" in ${process.cwd()}.`);
      }
      if (detach) console.log(`Attach with: tmux attach -t mime-${MAIN}`);
      else attachEpic(MAIN);
      break;
    }
    case "epic": {
      const board = takeFlag("board");
      const given = takeFlag("name");
      const delivery = takeFlag("delivery");
      const maxFlag = takeFlag("max-workers");
      const maxWorkers = maxFlag === undefined ? undefined : Number(maxFlag);
      const detach = takeSwitch("detach");
      if (maxWorkers !== undefined && !(Number.isInteger(maxWorkers) && maxWorkers > 0)) throw new Error("--max-workers must be a whole number above 0");
      if (delivery && delivery !== "tmux" && delivery !== "channel") throw new Error("--delivery must be tmux or channel");
      const fresh = takeSwitch("fresh");
      const [action, target] = args;
      const restart = action === "restart";
      if (restart && !(target && readEpic(target))) throw new Error(target ? `No saved state for epic "${target}".` : "Usage: mime epic restart <name>");
      if (action === "list") {
        const open = listEpics();
        if (!open.length) console.log("No epics open. Start one with: mime epic [--name <name>]");
        for (const epic of open) {
          const board = readEpic(epic.epic)?.board;
          console.log(`${epic.attached ? "●" : "○"} ${epic.epic.padEnd(18)} ${epic.tabs} tabs${board ? `  ${board}` : ""}`);
        }
        break;
      }
      if (action === "stop") {
        if (!target) throw new Error("Usage: mime epic stop <name>");
        closeEpic(target);
        console.log(`Closed epic "${target}". Its worktrees and saved state are kept; mime epic --name ${target} starts it again.`);
        break;
      }
      if (action && !restart) throw new Error(`Unknown "mime epic ${action}". Name an epic with --name ${action}; see mime help.`);
      const name = restart ? target! : (given ?? placeholderName());
      assertEpicName(name);
      const running = epicRunning(name);
      const coordinatorTab = listTabs(name).find((tab) => tab.name === COORDINATOR_TAB);
      if (!running || restart || coordinatorTab?.dead) {
        checkClaudeVersion();
        hubConfig();
        const saved = readEpic(name);
        const last = fresh ? undefined : saved?.coordinatorSessions?.at(-1);
        const resume = last !== undefined && hasTranscript(last);
        const sessionId = resume ? last : randomUUID();
        // The epic works in the folder it is opened from; a resumed one keeps the folder it started in.
        const state: Epic = {
          ...saved,
          epic: name,
          repo: saved?.repo ?? process.cwd(),
          named: restart ? saved?.named : given !== undefined,
          board: board ?? saved?.board,
          lead: saved?.lead,
          delivery: (delivery as Delivery | undefined) ?? saved?.delivery ?? "tmux",
          createdAt: saved?.createdAt ?? new Date().toISOString(),
          workers: saved?.workers ?? {},
          coordinatorSessions: [...(saved?.coordinatorSessions ?? []), ...(resume ? [] : [sessionId])],
          maxWorkers: maxWorkers ?? saved?.maxWorkers,
        };
        writeEpic(state);
        // A resumed epic that main started gets its brief again, and still reports to main.
        const brief = existsSync(briefFor(name)) ? briefFor(name) : undefined;
        const prompt = resume
          ? `Your session was restarted as the coordinator of epic "${name}". Check workers, then go on.${board ? ` Board: ${board}` : ""}`
          : `${SKILL.coordinator} ${board ?? brief ?? state.board ?? ""}`.trim();
        const launch = sessionLaunch({ epic: name, tab: COORDINATOR_TAB, role: "coordinator", cwd: state.repo, delivery: state.delivery, prompt, lead: state.lead, sessionId, resume });
        const from = resume ? " (its conversation continues)" : saved ? " (resumed from saved state)" : "";
        if (!running) openEpic(name, launch);
        else if (coordinatorTab) reopenTab(name, launch);
        else openTab(name, launch);
        console.log(`${running ? "Restarted the coordinator of" : "Opened"} epic "${name}" in ${state.repo}${running ? "" : " with its coordinator"}${from}.`);
        const strays = running ? listTabs(name).filter((tab) => tab.name !== COORDINATOR_TAB && !state.workers[tab.name]).map((tab) => tab.name) : [];
        if (strays.length) console.log(`Tabs mime did not start: ${strays.join(", ")}. Close any that is the old coordinator.`);
      } else if (maxWorkers !== undefined) {
        updateEpic(name, (state) => {
          state.maxWorkers = maxWorkers;
        });
        console.log(`Epic "${name}" may now run ${maxWorkers} workers at once.`);
      }
      if (detach) console.log(`Attach with: tmux attach -t mime-${name}   (iTerm2 native tabs: tmux -CC attach -t mime-${name})`);
      else attachEpic(name);
      break;
    }
    case "usage": {
      const [name] = args;
      if (!name) throw new Error("Usage: mime usage <epic>");
      const state = readEpic(name);
      if (!state) throw new Error(`No saved state for epic "${name}".`);
      console.log(usageReport(state));
      break;
    }
    default:
      console.log(USAGE);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

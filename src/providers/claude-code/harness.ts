import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import type { Harness, SessionSpec } from "../../core/harness";
import type { Launch } from "../../core/terminal";
import { LABEL, SERVER, START_COMMAND } from "./about";
import { checkVersion, register, savedConfig, unregister } from "./cli";
import { hasTranscript, readUsage } from "./transcripts";

// The plugin with the epic skills and hooks, loaded into every session mime starts with --plugin-dir.
const PLUGIN_DIR = resolve(import.meta.dir, "../../../plugin");

// Claude Code's own ways to delegate. Sessions mime starts don't get them, so work only goes to workers.
const DELEGATION_TOOLS = "Agent,Task,Workflow";

// Every call re-reads the whole conversation, so these sessions compact well before the model's own limit.
const EARLY_COMPACT_WINDOW = "150000";

function launch(spec: SessionSpec): Launch {
  const command = ["claude", "--dangerously-load-development-channels", `server:${SERVER}`, "--plugin-dir", PLUGIN_DIR, "-n", spec.agent];
  // One argument: the flag takes a list, and would otherwise swallow the prompt.
  command.push(`--disallowedTools=${DELEGATION_TOOLS}`);
  if (spec.model) command.push("--model", spec.model);
  if (spec.sessionId) command.push(spec.resume ? "--resume" : "--session-id", spec.sessionId);
  if (spec.worktree) command.push("-w", spec.worktree);
  if (spec.prompt) command.push(spec.prompt);
  const env = { ...spec.env };
  if (spec.compactEarly) env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW || EARLY_COMPACT_WINDOW;
  return { name: spec.tab, cwd: spec.cwd, command, env };
}

// The parent `claude` process's arguments, or null when they can't be read.
function parentArgs() {
  try {
    return execFileSync("ps", ["-o", "args=", "-p", String(process.ppid)], { encoding: "utf8" });
  } catch {
    return null;
  }
}

// Claude Code only delivers channel events to interactive sessions started with the channel flag. A
// session without it would sign in, acknowledge messages and silently drop them, so it stays off the
// bus. If the parent process can't be inspected, assume the channel is loaded.
export function sessionFromArgs(args: string | null) {
  if (args === null) return { oneShot: false, listens: true };
  return {
    oneShot: /(^|\s)(-p|--print)(\s|$)/.test(args),
    listens: new RegExp(`--(dangerously-load-development-)?channels[\\s=][^\\n]*server:${SERVER}`).test(args),
  };
}

// Claude Code is asking something, such as a permission prompt, when the bottom of the pane shows a
// numbered choice with the cursor on it and "esc to cancel". Enter would answer it, so nothing may be
// typed until it is gone.
const CHOICE = /^\s*❯\s*\d+\.\s/m;
const CANCEL = /esc to cancel/i;

export const claudeCode: Harness = {
  label: LABEL,
  startCommand: START_COMMAND,
  check: checkVersion,
  register,
  unregister,
  savedConfig,
  launch,
  // Skills from --plugin-dir are named <plugin>:<skill>.
  skillPrompt: (skill) => `/mime:${skill}`,
  canResume: hasTranscript,
  usage: readUsage,
  parentSession: () => sessionFromArgs(parentArgs()),
  channel: {
    capabilities: { "claude/channel": {} },
    arrival: `as <channel source="${SERVER}"> events`,
    notification: (message) => ({
      method: "notifications/claude/channel",
      params: {
        content: message.body,
        meta: {
          from: message.from,
          to: message.to,
          thread: message.thread,
          intent: message.intent,
          id: message.id,
          ...(message.epic ? { epic: message.epic } : {}),
        },
      },
    }),
  },
  isAsking: (screen) => CHOICE.test(screen) && CANCEL.test(screen),
};

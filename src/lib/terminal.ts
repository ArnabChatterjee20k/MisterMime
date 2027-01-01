import { spawnSync } from "node:child_process";

// Tabs for an epic, on tmux: one tmux session per epic (`mime-<epic>`), one window (tab) per agent.
// tmux runs on macOS, Linux and WSL, and any terminal can show it; iTerm2 can show it as native tabs
// with `tmux -CC attach`.

export type Tab = { name: string; pane: string; pid: number; dead: boolean; active: boolean };

export type Launch = { name: string; cwd: string; command: string[]; env: Record<string, string> };

export const sessionFor = (epic: string) => `mime-${epic}`;

// "=" makes tmux match the name exactly instead of by prefix.
const sessionTarget = (epic: string) => `=${sessionFor(epic)}`;
const tabTarget = (epic: string, name: string) => `${sessionTarget(epic)}:=${name}`;

// The environment is passed on purpose: Bun hands a child the environment the process started with,
// not later changes to process.env, and TMUX_TMPDIR there decides which tmux server is used.
//
// -u: outside a UTF-8 locale tmux prints tabs and any non-ASCII character as "_". That would break the
// tab-separated lists below, and hide the "❯" that paneIsAsking looks for.
function tmux(args: string[]) {
  const result = spawnSync("tmux", ["-u", ...args], { encoding: "utf8", env: process.env });
  if (result.error) throw new Error("tmux is not installed. Install it with `brew install tmux` (macOS) or your package manager.");
  return result;
}

function must(args: string[]) {
  const result = tmux(args);
  if (result.status !== 0) throw new Error(`tmux ${args[0]} failed: ${result.stderr.trim() || result.stdout.trim()}`);
  return result.stdout;
}

// Quotes one argument for the shell tmux runs the command in.
export const shellQuote = (arg: string) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`);

const envArgs = (env: Record<string, string>) => Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]);

export function epicRunning(epic: string) {
  return tmux(["has-session", "-t", sessionTarget(epic)]).status === 0;
}

// Keeps a tab open after its program exits, so a session that fails at startup leaves its error on screen.
function keepOnExit(target: string) {
  tmux(["set-option", "-w", "-t", target, "remain-on-exit", "on"]);
}

export function openEpic(epic: string, first: Launch) {
  if (epicRunning(epic)) throw new Error(`Epic "${epic}" is already open. Attach with: mime epic ${epic}`);
  must(["new-session", "-d", "-s", sessionFor(epic), "-n", first.name, "-c", first.cwd, ...envArgs(first.env), first.command.map(shellQuote).join(" ")]);
  keepOnExit(tabTarget(epic, first.name));
}

export function openTab(epic: string, tab: Launch) {
  if (!epicRunning(epic)) throw new Error(`Epic "${epic}" is not open. Start it with: mime epic ${epic}`);
  if (listTabs(epic).some((existing) => existing.name === tab.name)) throw new Error(`A tab named "${tab.name}" is already open in ${epic}.`);
  must(["new-window", "-d", "-t", `${sessionTarget(epic)}:`, "-n", tab.name, "-c", tab.cwd, ...envArgs(tab.env), tab.command.map(shellQuote).join(" ")]);
  keepOnExit(tabTarget(epic, tab.name));
}

// Runs a tab's program again in place, ending what runs there now.
export function reopenTab(epic: string, tab: Launch) {
  must(["respawn-window", "-k", "-t", tabTarget(epic, tab.name), "-c", tab.cwd, ...envArgs(tab.env), tab.command.map(shellQuote).join(" ")]);
}

// The epic whose terminal a pane is in, however the program in it was started.
export function epicOfPane(pane: string | undefined) {
  if (!pane) return undefined;
  try {
    const session = must(["display-message", "-p", "-t", pane, "#{session_name}"]).trim();
    return session.startsWith("mime-") && session !== "mime-main" ? session.slice("mime-".length) : undefined;
  } catch {
    return undefined;
  }
}

export function listTabs(epic: string): Tab[] {
  if (!epicRunning(epic)) return [];
  const out = must(["list-windows", "-t", sessionTarget(epic), "-F", "#{window_name}\t#{pane_id}\t#{pane_pid}\t#{pane_dead}\t#{window_active}"]);
  return out
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name = "", pane = "", pid = "0", dead = "0", active = "0"] = line.split("\t");
      return { name, pane, pid: Number(pid), dead: dead === "1", active: active === "1" };
    });
}

export function focusTab(epic: string, name: string) {
  must(["select-window", "-t", tabTarget(epic, name)]);
}

export function closeTab(epic: string, name: string) {
  must(["kill-window", "-t", tabTarget(epic, name)]);
}

export function renameEpicSession(from: string, to: string) {
  if (epicRunning(to)) throw new Error(`An epic named "${to}" is already open.`);
  must(["rename-session", "-t", sessionTarget(from), sessionFor(to)]);
}

export function closeEpic(epic: string) {
  must(["kill-session", "-t", sessionTarget(epic)]);
}

export function listEpics() {
  const result = tmux(["list-sessions", "-F", "#{session_name}\t#{session_windows}\t#{session_attached}"]);
  if (result.status !== 0) return [];
  return result.stdout
    .trim()
    .split("\n")
    // mime-main is the main agent's session, not an epic.
    .filter((line) => line.startsWith("mime-") && !line.startsWith("mime-main\t"))
    .map((line) => {
      const [session = "", tabs = "0", attached = "0"] = line.split("\t");
      return { epic: session.slice("mime-".length), tabs: Number(tabs), attached: attached !== "0" };
    });
}

// Puts the terminal on the epic: switches the tmux client when already inside tmux, attaches otherwise.
export function attachEpic(epic: string) {
  const args = process.env.TMUX ? ["switch-client", "-t", sessionTarget(epic)] : ["attach-session", "-t", sessionTarget(epic)];
  const result = spawnSync("tmux", args, { stdio: "inherit", env: process.env });
  if (result.status !== 0) throw new Error(`Could not attach to epic "${epic}".`);
}

// Claude Code is asking something, such as a permission prompt, when the bottom of the pane shows a
// numbered choice with the cursor on it and "esc to cancel". Enter would answer it, so nothing may be
// typed until it is gone. Only the bottom is read: a past prompt like "1. fix it" stays in the history.
const CHOICE = /^\s*❯\s*\d+\.\s/m;
const CANCEL = /esc to cancel/i;

export function paneIsAsking(pane: string) {
  const bottom = must(["capture-pane", "-p", "-t", pane]).trimEnd().split("\n").slice(-20).join("\n");
  return CHOICE.test(bottom) && CANCEL.test(bottom);
}

// Control characters other than newline and tab could end the paste early and reach the session as key
// presses (an escape sequence can switch Claude Code's permission mode), so they are dropped.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

// Types a message into a pane as if someone had pasted it and pressed Enter. Bracketed paste keeps
// newlines from submitting early. Claude Code queues a message typed while it is busy. Callers check
// paneIsAsking first.
export function typeInto(pane: string, text: string) {
  const buffer = `mime-${process.pid}-${Date.now()}`;
  // From stdin: tmux refuses a command line over about 16 KB, and a worker's brief can be longer.
  const loaded = spawnSync("tmux", ["load-buffer", "-b", buffer, "-"], { input: text.replace(CONTROL, ""), encoding: "utf8", env: process.env });
  if (loaded.error || loaded.status !== 0) throw new Error(`tmux load-buffer failed: ${loaded.stderr?.trim() || loaded.error?.message}`);
  must(["paste-buffer", "-p", "-d", "-b", buffer, "-t", pane]);
  must(["send-keys", "-t", pane, "Enter"]);
}

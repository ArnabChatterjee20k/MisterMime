// A PreToolUse hook for the sessions mime starts (plugin/hooks/hooks.json). A fixed sleep waits too long
// when the thing is ready early and wakes for nothing when it is late, and each wake re-reads the whole
// conversation. So a wait has to end on its condition, and run in the background.

// Pauses up to this long are fine: a server starting, a retry.
const SHORT_SECONDS = 5;
const UNITS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };

const NOTIFIED = "You are woken when a background command ends, so end your turn instead of checking on it.";
const CONDITION = "`until <it is ready or has failed>; do sleep 10; done`";

// Text that is only mentioned, not run: heredoc bodies and quoted strings.
const unquoted = (command: string) =>
  command
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\n|$)/g, "$3")
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""');

// The longest sleep that holds the command up; `sleep 60 &` doesn't.
function longestSleep(code: string) {
  const sleeps = code.matchAll(/(?:^|[\s;&|({])sleep\s+(\d+(?:\.\d+)?)([smhd]?)(?![\w.])(?!\s*&(?!&))/g);
  return Math.max(0, ...[...sleeps].map(([, amount, unit]) => Number(amount) * UNITS[unit || "s"]!));
}

// Why a command may not run as it is, or undefined when it may.
export function refuseWait(command: string, background: boolean): string | undefined {
  const code = unquoted(command);
  // From the first loop to the end of the last: a sleep in there is the pause between two checks.
  const outsideLoops = code.replace(/\bdo\b[\s\S]*\bdone\b/, "");

  if (longestSleep(outsideLoops) > SHORT_SECONDS) {
    return `Don't wait a fixed time. For your own background command, just end your turn. For anything else, run ${CONDITION} with run_in_background. ${NOTIFIED}`;
  }
  if (!background && longestSleep(code) > SHORT_SECONDS) return `Run this wait with run_in_background. ${NOTIFIED}`;
  if (!background && /\bgh\b[^|;&\n]*(\s--watch\b|\brun\s+watch\b)/.test(code)) return `Run this watch with run_in_background. ${NOTIFIED}`;
  return undefined;
}

if (import.meta.main) {
  const { tool_input: input } = await Bun.stdin.json();
  const reason = refuseWait(String(input?.command ?? ""), input?.run_in_background === true);
  if (reason) {
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
  }
}

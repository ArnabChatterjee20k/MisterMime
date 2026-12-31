import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { refuseWait } from "./wait-guard";

test("a fixed sleep is refused, in the foreground or the background", () => {
  for (const command of ["sleep 60", "sleep 45; gh pr checks 12", "sleep 2m && tail /tmp/out", "cd x && sleep 30\ncat y", "sleep 290; for p in 1 2; do gh pr checks $p; done"]) {
    expect(refuseWait(command, false)).toContain("Don't wait a fixed time");
    expect(refuseWait(command, true)).toContain("Don't wait a fixed time");
  }
});

test("a wait that ends on its condition runs in the background only", () => {
  for (const command of ["until gh pr view 12 --json state | grep -q MERGED; do sleep 10; done", "gh pr checks 12 --watch", "gh run watch 99"]) {
    expect(refuseWait(command, false)).toContain("run_in_background");
    expect(refuseWait(command, true)).toBeUndefined();
  }
});

test("short pauses, detached sleeps and text that only mentions a sleep are left alone", () => {
  for (const command of [
    "bun dev & sleep 2; curl localhost:3000",
    "until curl -s localhost:3000; do sleep 1; done",
    "sleep 300 &",
    'git commit -m "Remove sleep 60 from gh pr checks --watch"',
    "cat > notes.md <<'EOF'\nsleep 60\nEOF",
    "grep -rn sleep src",
    "bun test --watch-only-name",
  ]) {
    expect(refuseWait(command, false)).toBeUndefined();
  }
});

test("the hook answers in the form Claude Code reads, and says nothing when the command may run", async () => {
  const hook = async (command: string) => {
    const child = Bun.spawn([process.execPath, resolve(import.meta.dir, "wait-guard.ts")], {
      stdin: new Blob([JSON.stringify({ tool_name: "Bash", tool_input: { command } })]),
      stdout: "pipe",
    });
    const out = await new Response(child.stdout).text();
    expect(await child.exited).toBe(0);
    return out;
  };
  expect(JSON.parse(await hook("sleep 60")).hookSpecificOutput).toMatchObject({ hookEventName: "PreToolUse", permissionDecision: "deny" });
  expect(await hook("ls")).toBe("");
});

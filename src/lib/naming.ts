import { execFileSync } from "node:child_process";
import { basename } from "node:path";
import { toAgentName } from "../core/names";

function gitBranch(cwd: string) {
  try {
    const branch = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return branch && branch !== "HEAD" ? branch : null;
  } catch {
    return null;
  }
}

// The session's folder, plus its git branch when it is in a repo: `mistermime-appwrite-messaging`.
// Stable across restarts, so messages queued while a session was closed reach it when it reopens.
export function defaultAgentName(cwd = process.cwd()) {
  const folder = basename(cwd);
  const branch = gitBranch(cwd);
  return toAgentName(branch ? `${folder}-${branch}` : folder);
}

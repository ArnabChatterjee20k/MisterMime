import { useState } from "react";
import { LABEL, START_COMMAND } from "../../../providers/claude-code/about";

export type SetupCommand = (os: "unix" | "windows") => Promise<string>;

const SYSTEMS = [
  { os: "unix", label: "Mac / Linux" },
  { os: "windows", label: "Windows" },
] as const;

// How to connect an agent on this machine, and how to set up another one.
export function ConnectCard({ setupCommand }: { setupCommand: SetupCommand }) {
  const [copied, setCopied] = useState<{ os: "unix" | "windows"; ok: boolean } | null>(null);

  async function copy(os: "unix" | "windows") {
    try {
      await navigator.clipboard.writeText(await setupCommand(os));
      setCopied({ os, ok: true });
    } catch {
      setCopied({ os, ok: false });
    }
    setTimeout(() => setCopied(null), 2500);
  }

  return (
    <div className="connect">
      <p>Start a session in any repo:</p>
      <code className="cmd">{START_COMMAND}</code>
      <p>New machine? Clone the repo there, then run the setup command from its folder. It installs Bun and {LABEL} if needed.</p>
      {SYSTEMS.map(({ os, label }) => (
        <button key={os} type="button" className="btn-ghost" onClick={() => void copy(os)}>
          {copied?.os === os ? (copied.ok ? "Copied setup command" : "Couldn't copy") : `Copy setup command for ${label}`}
        </button>
      ))}
      <span className="sr-only" aria-live="polite">
        {copied && (copied.ok ? "Copied" : "Couldn't copy")}
      </span>
    </div>
  );
}

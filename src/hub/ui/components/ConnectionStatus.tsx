import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTitleAfter } from "../focus";
import type { HubStatus } from "../hub";
import type { Link } from "../live";

type Hub = { status: { agents: HubStatus; messages: HubStatus }; link: Link; retry: () => void };

// Lets any view say whether its data is there, without passing it down.
export const HubContext = createContext<Hub>({
  status: { agents: "loading", messages: "loading" },
  link: { trouble: false, trying: false },
  retry: () => {},
});

function useOffline() {
  const [offline, setOffline] = useState(() => !navigator.onLine);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return offline;
}

// A line under the top bar while the page may be out of date. The text's element is always there, so
// screen readers announce a change.
export function ConnectionStatus() {
  const { status, link, retry } = useContext(HubContext);
  const offline = useOffline();
  const failed = status.agents === "failed" || status.messages === "failed";
  const shown = failed || link.trouble;
  let text = "";
  if (shown && offline) text = "You're offline. This page catches up when you're back.";
  else if (failed) text = "The hub didn't answer. Trying again by itself.";
  else if (shown) text = "Connection lost, so this page may be out of date. Reconnecting by itself.";
  return (
    <div className={shown ? "connection is-shown" : "connection"}>
      <span role="status">{text}</span>
      {shown && <Retry trying={link.trying} onRetry={retry} />}
    </div>
  );
}

// Stays focusable while it tries, so the keyboard doesn't lose its place.
function Retry({ trying, onRetry }: { trying: boolean; onRetry: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useTitleAfter(button);
  return (
    <button ref={button} type="button" className="retry" aria-disabled={trying} onClick={() => !trying && onRetry()}>
      {trying ? "Trying…" : "Try again"}
    </button>
  );
}

function Missing({ what, status }: { what: string; status: HubStatus }) {
  // The line under the top bar offers the retry.
  if (status === "failed") return <span className="waiting is-failed">The {what} couldn't be loaded.</span>;
  return <span className="waiting">Loading {what}…</span>;
}

// Stands in for a view's content until the agent list is there.
export function Waiting() {
  return <Missing what="agents" status={useContext(HubContext).status.agents} />;
}

// Around the text for "there are no messages", which is only true once they have loaded.
export function NoMessages({ children }: { children: ReactNode }) {
  const { messages } = useContext(HubContext).status;
  return messages === "ready" ? <>{children}</> : <Missing what="messages" status={messages} />;
}

import { createContext, useContext, type ReactNode } from "react";
import type { HubStatus } from "../hub";

// A line under the top bar about the connection to the hub. Empty while all is well; it stays in the
// page so screen readers announce a change.
export function ConnectionStatus({ status }: { status: HubStatus }) {
  return (
    <div className="connection" role="status">
      {status === "failed" && "The hub didn't answer, so this page may be out of date. Reload to try again."}
    </div>
  );
}

// Stands in for a view's content until the agent list is there.
export function Waiting({ status }: { status: HubStatus }) {
  return <p className="waiting">{status === "failed" ? "The agents couldn't be loaded." : "Loading agents…"}</p>;
}

export const MessagesStatus = createContext<HubStatus>("loading");

// Around the text for "there are no messages", which is only true once they have loaded.
export function NoMessages({ children }: { children: ReactNode }) {
  const status = useContext(MessagesStatus);
  if (status === "ready") return <>{children}</>;
  return <span className="waiting">{status === "failed" ? "The messages couldn't be loaded." : "Loading messages…"}</span>;
}

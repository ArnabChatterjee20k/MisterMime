import { useEffect, useMemo, useState } from "react";
import { Chat } from "./components/Chat";
import { Overview } from "./components/Overview";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { SignIn } from "./components/SignIn";
import { useOwner } from "./auth";
import type { Backend, Hub } from "./backend";
import { useHub, useStored } from "./hub";
import { pendingNeeds, unreadFrom, type View } from "./model";

const prefersStill = () => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

export function App({ backend }: { backend: Backend }) {
  const { owner, signIn, signOut } = useOwner(backend.auth);
  const [motion, setMotion] = useStored("mime.motion", !prefersStill());
  if (owner.state !== "signed-in") return <SignIn owner={owner} motion={motion} onSignIn={signIn} onSignOut={signOut} />;
  return <Dashboard email={owner.email} hub={backend.hub} onSignOut={signOut} motion={motion} onMotion={() => setMotion((on) => !on)} />;
}

type DashboardProps = { email: string; hub: Hub; onSignOut: () => void; motion: boolean; onMotion: () => void };

function Dashboard({ email, hub, onSignOut, motion, onMotion }: DashboardProps) {
  const { agents, messages, presence, send, remove, setupCommand } = useHub(hub, onSignOut);
  const [view, setView] = useState<View>({ kind: "overview" });
  const [query, setQuery] = useState("");
  const [readAt, setReadAt] = useStored<Record<string, number>>("mime.readAt", {});
  const [now, setNow] = useState(() => Date.now());

  // Time-based numbers (last hour, talking now) drift, so refresh them every 30 seconds.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Whatever conversation is open counts as read, including messages that arrive while it is open.
  const openAgent = view.kind === "agent" ? view.name : null;
  useEffect(() => {
    if (openAgent) setReadAt((previous) => ({ ...previous, [openAgent]: Date.now() }));
  }, [openAgent, messages.length, setReadAt]);

  const needs = useMemo(() => pendingNeeds(messages), [messages]);
  const unread = (name: string) => (openAgent === name ? 0 : unreadFrom(messages, name, readAt[name] ?? 0));

  return (
    <div className="shell">
      <Sidebar agents={agents} view={view} onView={setView} needs={needs} unread={unread} motion={motion} query={query} setupCommand={setupCommand} />
      <main className="main">
        <TopBar
          query={query}
          onQuery={setQuery}
          motion={motion}
          onMotion={onMotion}
          email={email}
          onSignOut={onSignOut}
          needs={needs.length}
          onNeeds={() => setView(needs[0] ? { kind: "agent", name: needs[0].message.from } : { kind: "overview" })}
        />
        {view.kind === "overview" ? (
          <Overview
            agents={agents}
            messages={messages}
            presence={presence}
            needs={needs}
            motion={motion}
            now={now}
            onAgent={(name) => setView({ kind: "agent", name })}
            onEveryone={() => setView({ kind: "everyone" })}
          />
        ) : (
          <Chat
            view={view}
            agents={agents}
            messages={messages}
            motion={motion}
            send={send}
            onRemove={async (name) => {
              await remove(name);
              setView({ kind: "overview" });
            }}
          />
        )}
      </main>
    </div>
  );
}

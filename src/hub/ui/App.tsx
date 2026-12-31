import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOwner } from "./auth";
import type { Backend, Hub } from "./backend";
import { Chat } from "./components/Chat";
import { Announcer } from "./components/Announcer";
import { ConnectionStatus, HubContext } from "./components/ConnectionStatus";
import { EpicView } from "./components/EpicView";
import { NeedsQueue } from "./components/NeedsQueue";
import { Overview } from "./components/Overview";
import { Sidebar } from "./components/Sidebar";
import { SignIn } from "./components/SignIn";
import { TopBar } from "./components/TopBar";
import { teamOf } from "./epics";
import { focusTitle } from "./focus";
import { useHub, useStored } from "./hub";
import { addDismissed, pendingNeeds, removeDismissed, sortNeeds, unreadFrom, type Dismissed, type Need, type Requests, type SortedNeeds } from "./model";
import { openView, useView } from "./route";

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

function focusNeeds() {
  const title = document.getElementById("needs-title");
  title?.scrollIntoView({ block: "center" });
  title?.focus({ preventScroll: true });
  return title !== null;
}

type DashboardProps = { email: string; hub: Hub; onSignOut: () => void; motion: boolean; onMotion: () => void };

function Dashboard({ email, hub, onSignOut, motion, onMotion }: DashboardProps) {
  const { status, link, retry, agents, messages, presence, send, remove, setupCommand } = useHub(hub, onSignOut);
  const context = useMemo(() => ({ status, link, retry }), [status, link, retry]);
  const view = useView();
  const [menuOpen, setMenuOpen] = useState(false);
  const [readAt, setReadAt] = useStored<Record<string, number>>("mime.readAt", {});
  const [now, setNow] = useState(() => Date.now());

  // Ages ("5 min ago") drift, so refresh them every 30 seconds.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useEffect(closeMenu, [view, closeMenu]);

  // A new view takes the focus on its title, or on "Needs you" when that is what was asked for. Not the view the
  // page starts with, and not while the menu is still over it.
  const shown = useRef(view);
  const toNeeds = useRef(false);
  useEffect(() => {
    if (shown.current === view || menuOpen) return;
    shown.current = view;
    if (!toNeeds.current || !focusNeeds()) focusTitle();
    toNeeds.current = false;
  }, [view, menuOpen]);
  const onNeeds = () => {
    if (view.kind === "overview") focusNeeds();
    else toNeeds.current = true;
  };

  // Whatever conversation is open counts as read, including messages that arrive while it is open.
  const openAgent = view.kind === "agent" ? view.name : null;
  useEffect(() => {
    if (openAgent) setReadAt((previous) => ({ ...previous, [openAgent]: Date.now() }));
  }, [openAgent, messages.length, setReadAt]);

  const [dismissed, setDismissed] = useStored<Dismissed>("mime.dismissed", {});
  const [undoable, setUndoable] = useState<string[]>([]);
  const waiting = useMemo(() => pendingNeeds(messages), [messages]);
  const known = status.agents === "ready" ? agents : undefined;
  const needs = useMemo(() => sortNeeds(waiting, { agents: known, dismissed, undoable, now }), [waiting, known, dismissed, undoable, now]);
  const requests = useMemo<Requests>(
    () => ({ unanswered: waiting, listed: new Set([...needs.current, ...needs.older].map(({ message }) => message.id)) }),
    [waiting, needs],
  );
  const team = useMemo(() => teamOf(agents, messages, needs), [agents, messages, needs]);
  const unread = (name: string) => (openAgent === name ? 0 : unreadFrom(messages, name, readAt[name] ?? 0));

  const dismiss = (items: Need[]) => {
    setDismissed((previous) => addDismissed(previous, items));
    setUndoable(items.map(({ message }) => message.id));
  };
  const queue = (items: SortedNeeds, epic?: string) => (
    <NeedsQueue
      needs={items}
      waiting={waiting}
      epic={epic}
      agents={agents}
      epicOf={team.epicOf}
      now={now}
      motion={motion}
      send={send}
      onDismiss={dismiss}
      onUndo={(undone) => setDismissed((previous) => removeDismissed(previous, undone))}
      onUndoOver={() => setUndoable([])}
    />
  );

  return (
    <HubContext value={context}>
      <div className="shell" data-still={!motion || undefined}>
        <button type="button" className="skip" onClick={focusTitle} inert={menuOpen}>
          Skip to content
        </button>
        <Announcer ready={status.messages === "ready"} needs={needs.current} />
        <Sidebar
          status={status.agents}
          team={team}
          view={view}
          unread={unread}
          motion={motion}
          onMotion={onMotion}
          email={email}
          onSignOut={onSignOut}
          setupCommand={setupCommand}
          open={menuOpen}
          onClose={closeMenu}
        />
        <div className="page" inert={menuOpen}>
          <TopBar allClear={status.messages === "ready" && !link.trouble} team={team} agents={agents} needs={needs} motion={motion} menuOpen={menuOpen} onMenu={() => setMenuOpen(true)} onNeeds={onNeeds} />
          <main className="main">
            <ConnectionStatus />
            {view.kind === "overview" && (
              <Overview
                status={status.agents}
                team={team}
                agents={agents}
                messages={messages}
                presence={presence}
                queue={queue(needs)}
                unread={unread}
                motion={motion}
                now={now}
                setupCommand={setupCommand}
              />
            )}
            {view.kind === "epic" && (
              <EpicView
                key={view.name}
                name={view.name}
                status={status.agents}
                epic={team.epics.find((epic) => epic.name === view.name)}
                queue={queue}
                requests={requests}
                unread={unread}
                motion={motion}
                now={now}
              />
            )}
            {(view.kind === "agent" || view.kind === "everyone") && (
              <Chat
                view={view}
                agents={agents}
                epic={view.kind === "agent" ? team.epicOf(view.name) : undefined}
                messages={messages}
                requests={requests}
                motion={motion}
                send={send}
                onRemove={async (name) => {
                  await remove(name);
                  openView({ kind: "overview" });
                }}
              />
            )}
          </main>
        </div>
      </div>
    </HubContext>
  );
}

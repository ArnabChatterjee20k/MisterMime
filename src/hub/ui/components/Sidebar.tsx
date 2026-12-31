import { useEffect, useRef } from "react";
import type { AgentStatus } from "../../../lib/hub-client";
import { waitingText, type Epic, type Team } from "../epics";
import type { HubStatus } from "../hub";
import { pluralize, robotStatus } from "../model";
import { epicHref, type View } from "../route";
import { AgentLink } from "./AgentLink";
import { ConnectCard, type SetupCommand } from "./ConnectCard";
import { HubMark } from "./HubMark";
import { BroadcastIcon, CloseIcon, GridIcon } from "./Icons";
import { Robot } from "./Robot";

type Props = {
  status: HubStatus;
  team: Team;
  view: View;
  unread: (name: string) => number;
  motion: boolean;
  onMotion: () => void;
  email: string;
  onSignOut: () => void;
  setupCommand: SetupCommand;
  // On a phone the sidebar is a menu over the page; on a wide screen it is always there.
  open: boolean;
  onClose: () => void;
};

export function Sidebar({ status, team, view, unread, motion, onMotion, email, onSignOut, setupCommand, open, onClose }: Props) {
  const menu = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);

  // The open menu takes the focus, closes on Escape, and gives the focus back. App makes the page behind it
  // inert. Tab goes around inside, as the browser's own controls would be next.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") return onClose();
      if (event.key !== "Tab") return;
      const stops = [...menu.current!.querySelectorAll<HTMLElement>("a, button, summary")].filter((element) => element.checkVisibility());
      const [from, to] = event.shiftKey ? [stops[0], stops.at(-1)] : [stops.at(-1), stops[0]];
      if (document.activeElement !== from && menu.current!.contains(document.activeElement)) return;
      event.preventDefault();
      to?.focus();
    };
    // On a wide screen there is no menu to close, and the page must not stay inert.
    const wide = window.matchMedia("(min-width: 761px)");
    window.addEventListener("keydown", onKey);
    wide.addEventListener("change", onClose);
    return () => {
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onClose);
      if (before instanceof HTMLElement) before.focus();
    };
  }, [open, onClose]);

  const openAgent = view.kind === "agent" ? view.name : undefined;
  const openEpic = view.kind === "epic" ? view.name : openAgent && team.epicOf(openAgent);
  const running = team.epics.filter((epic) => epic.running);
  const offlineEpics = team.epics.filter((epic) => !epic.running);
  const online = team.others.filter((agent) => agent.online);
  const offline = team.others.filter((agent) => !agent.online);

  const epicLink = (epic: Epic) => {
    const members = [...(epic.coordinator ? [epic.coordinator] : []), ...epic.workers.map((member) => member.agent)];
    const news = members.reduce((sum, agent) => sum + unread(agent.name), 0);
    const size = epic.workers.length ? pluralize(epic.workers.length, "worker") : "no workers";
    const needs = epic.needs.current.length;
    const label = [epic.name, size, needs ? waitingText(needs) : news > 0 && pluralize(news, "new message")].filter(Boolean).join(", ");
    const face = epic.coordinator ?? members[0];
    return (
      <li key={epic.name}>
        <a
          className="epic-link"
          href={epicHref(epic.name)}
          aria-label={label}
          aria-current={view.kind === "epic" && openEpic === epic.name ? "page" : openEpic === epic.name ? "true" : undefined}
        >
          {face && <Robot seed={face.name} size={34} status={robotStatus(face)} motion={motion} />}
          <span className="agent-text">
            <span className={epic.running ? "agent-name" : "agent-name is-off"}>{epic.name}</span>{" "}
            <span className="agent-sub">{size}</span>
          </span>{" "}
          {needs > 0 ? <span className="badge badge-need">{needs}</span> : news > 0 && <span className="badge badge-unread">{news} new</span>}
        </a>
      </li>
    );
  };
  const agentLinks = (list: AgentStatus[]) => (
    <ul className="plain-list">
      {list.map((agent) => (
        <li key={agent.name}>
          <AgentLink agent={agent} unread={unread(agent.name)} current={openAgent === agent.name} motion={motion} />
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {open && <div className="backdrop" onClick={onClose} />}
      <aside ref={menu} id="menu" className={open ? "side is-open" : "side"} aria-label="Menu">
        <div className="brand">
          <HubMark size={34} motion={motion} />
          <span className="brand-name">MisterMime</span>
          <button ref={close} type="button" className="icon-button side-close" aria-label="Close menu" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>

        {/* Also for a link to the view you are in, which changes nothing else. */}
        <nav className="side-scroll" aria-label="Main" onClick={(event) => event.target instanceof Element && event.target.closest("a") && onClose()}>
          <a className="nav" href="#/" aria-current={view.kind === "overview" ? "page" : undefined}>
            <GridIcon />
            Overview
          </a>
          <a className="nav" href="#/everyone" aria-current={view.kind === "everyone" ? "page" : undefined}>
            <BroadcastIcon />
            Everyone
          </a>

          <h2 className="group-title">Epics</h2>
          {status === "ready" && team.epics.length === 0 && <p className="quiet group-empty">None yet</p>}
          <ul className="plain-list">{running.map(epicLink)}</ul>
          {/* Folds open by themselves around the view you are in. */}
          {offlineEpics.length > 0 && (
            <details className="fold" open={offlineEpics.some((epic) => epic.name === openEpic)}>
              <summary>Offline epics · {offlineEpics.length}</summary>
              <ul className="plain-list">{offlineEpics.map(epicLink)}</ul>
            </details>
          )}

          {team.others.length > 0 && (
            <>
              <h2 className="group-title">Agents outside epics</h2>
              {agentLinks(online)}
              {offline.length > 0 && (
                <details className="fold" open={offline.some((agent) => agent.name === openAgent)}>
                  <summary>Offline · {offline.length}</summary>
                  {agentLinks(offline)}
                </details>
              )}
            </>
          )}
        </nav>

        <div className="side-foot">
          <details className="fold">
            <summary>Connect an agent</summary>
            <ConnectCard setupCommand={setupCommand} />
          </details>
          <button type="button" className="switch" role="switch" aria-checked={motion} onClick={onMotion}>
            Motion
            <span className="track">
              <span className="knob" />
            </span>
          </button>
          <button type="button" className="me" onClick={onSignOut} title={`Signed in as ${email}`}>
            <span className="me-initial" aria-hidden="true">{email.slice(0, 1).toUpperCase()}</span>
            <span>
              Sign out<span className="sr-only"> {email}</span>
            </span>
          </button>
        </div>
      </aside>
    </>
  );
}

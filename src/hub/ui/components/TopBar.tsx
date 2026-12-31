import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { AgentStatus } from "../../../lib/hub-client";
import { waitingText, type Team } from "../epics";
import { pluralize, type SortedNeeds } from "../model";
import { openView, epicHref } from "../route";
import { AgentLink } from "./AgentLink";
import { MenuIcon, SearchIcon } from "./Icons";

type Props = {
  // Whether "nothing waits on you" can be trusted: the messages are here and up to date.
  allClear: boolean;
  team: Team;
  agents: AgentStatus[];
  needs: SortedNeeds;
  motion: boolean;
  menuOpen: boolean;
  onMenu: () => void;
  // Goes to "Needs you" on the overview.
  onNeeds: () => void;
};

const MOST = 12;
const MAC = /mac|iphone|ipad/i.test(navigator.platform);

export function TopBar({ allClear, team, agents, needs, motion, menuOpen, onMenu, onNeeds }: Props) {
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  // ⌘K / Ctrl+K jumps to the search box.
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);

  // Results go away once one is opened, or on a click elsewhere.
  useEffect(() => {
    const clear = () => setQuery("");
    const outside = (event: PointerEvent) => event.target instanceof Node && !box.current?.contains(event.target) && clear();
    window.addEventListener("hashchange", clear);
    window.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("hashchange", clear);
      window.removeEventListener("pointerdown", outside);
    };
  }, []);

  const count = needs.current.length;
  const old = needs.older.length;

  const q = query.trim().toLowerCase();
  const epics = q ? team.epics.filter((epic) => epic.name.toLowerCase().includes(q)) : [];
  const found = q ? agents.filter((agent) => agent.name.toLowerCase().includes(q)) : [];

  function openFirst() {
    if (epics[0]) openView({ kind: "epic", name: epics[0].name });
    else if (found[0]) openView({ kind: "agent", name: found[0].name });
    else return;
    setQuery("");
  }

  // The result goes away with its list, so the box takes the focus until the view opens.
  const onResult = (event: MouseEvent) => {
    if (!(event.target instanceof Element && event.target.closest("a"))) return;
    search.current?.focus();
    setQuery("");
  };

  return (
    <header className="topbar">
      <button type="button" className="icon-button menu-button" aria-label="Open menu" aria-expanded={menuOpen} aria-controls="menu" onClick={onMenu}>
        <MenuIcon />
      </button>
      {/* Tab goes through the results, and leaving them closes them. Escape goes back to the box. */}
      <div
        className="search"
        ref={box}
        role="search"
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          setQuery("");
          search.current?.focus();
        }}
        onBlur={(event) => event.relatedTarget instanceof Node && !box.current?.contains(event.relatedTarget) && setQuery("")}
      >
        <SearchIcon />
        <input
          ref={search}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && openFirst()}
          placeholder="Find an epic or agent"
          aria-label="Find an epic or agent"
          aria-keyshortcuts="Meta+K Control+K"
        />
        <kbd aria-hidden="true">{MAC ? "⌘K" : "Ctrl K"}</kbd>
        <span className="sr-only" aria-live="polite">
          {q && pluralize(epics.length + found.length, "result")}
        </span>
        {q && (
          <div className="results" role="region" aria-label="Search results" onClick={onResult}>
            {epics.length + found.length === 0 && <p className="quiet">No epic or agent has “{query.trim()}” in its name.</p>}
            <ul className="plain-list">
              {epics.map((epic) => (
                <li key={`epic:${epic.name}`}>
                  <a className="result-epic" href={epicHref(epic.name)}>
                    {epic.name} <span>epic</span>
                  </a>
                </li>
              ))}
              {found.slice(0, MOST).map((agent) => (
                <li key={agent.name}>
                  <AgentLink agent={agent} motion={motion} />
                </li>
              ))}
            </ul>
            {found.length > MOST && <p className="quiet">{found.length - MOST} more. Type more of the name.</p>}
          </div>
        )}
      </div>
      {/* "All clear" is only true once everything has loaded. */}
      {(count > 0 || old > 0 || allClear) && (
        <a
          className={count ? "need-pill has-needs" : "need-pill"}
          href="#/"
          aria-label={count ? waitingText(count) : old ? pluralize(old, "older request") : "All clear"}
          onClick={(event) => !(event.metaKey || event.ctrlKey || event.shiftKey) && onNeeds()}
        >
          {count ? (
            <>
              {count} <span className="pill-more">{waitingText(count).replace(/^\d+ /, "")}</span>
            </>
          ) : old ? (
            <>
              {old} older <span className="pill-more">{old === 1 ? "request" : "requests"}</span>
            </>
          ) : (
            "All clear"
          )}
        </a>
      )}
    </header>
  );
}

import { useEffect, useRef } from "react";
import { SearchIcon } from "./Icons";

type Props = {
  query: string;
  onQuery: (query: string) => void;
  motion: boolean;
  onMotion: () => void;
  email: string;
  onSignOut: () => void;
  needs: number;
  onNeeds: () => void;
};

export function TopBar({ query, onQuery, motion, onMotion, email, onSignOut, needs, onNeeds }: Props) {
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

  return (
    <div className="topbar">
      <div className="search">
        <SearchIcon />
        <input
          ref={search}
          type="search"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Jump to an agent"
          aria-label="Jump to an agent"
        />
        <kbd>⌘K</kbd>
      </div>
      <div className="top-right">
        <button type="button" className="switch" role="switch" aria-checked={motion} onClick={onMotion}>
          Motion
          <span className="track">
            <span className="knob" />
          </span>
        </button>
        <button
          type="button"
          className="need-pill"
          onClick={onNeeds}
          style={{ background: needs ? "#c8483f" : "#16161a", color: needs ? "#fff" : "#a1a1aa" }}
        >
          {needs ? `${needs} ${needs === 1 ? "thing needs" : "things need"} you` : "All clear"}
        </button>
        <button type="button" className="me" onClick={onSignOut} title={`Signed in as ${email}`} aria-label={`Sign out ${email}`}>
          <span className="me-initial" aria-hidden="true">{email.slice(0, 1).toUpperCase()}</span>
          Sign out
        </button>
      </div>
    </div>
  );
}

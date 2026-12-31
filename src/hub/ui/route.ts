import { useEffect, useMemo, useSyncExternalStore } from "react";

export type View = { kind: "overview" } | { kind: "everyone" } | { kind: "epic"; name: string } | { kind: "agent"; name: string };

// The open view lives in the address after "#", so back, reload and shared links keep it, and the query
// (the dev mode's ?scenario=) stays free.
export function hrefFor(view: View) {
  if (view.kind === "overview") return "#/";
  if (view.kind === "everyone") return "#/everyone";
  return `#/${view.kind}/${encodeURIComponent(view.name)}`;
}

export const agentHref = (name: string) => hrefFor({ kind: "agent", name });
export const epicHref = (name: string) => hrefFor({ kind: "epic", name });

// Anything unknown opens the overview.
export function parseHash(hash: string): View {
  const [kind, name, ...more] = hash.replace(/^#\/?/, "").split("/");
  if (kind === "everyone" && name === undefined) return { kind };
  if ((kind === "epic" || kind === "agent") && name && more.length === 0) {
    try {
      return { kind, name: decodeURIComponent(name) };
    } catch {
      return { kind: "overview" };
    }
  }
  return { kind: "overview" };
}

export function openView(view: View) {
  location.hash = hrefFor(view);
}

const subscribe = (changed: () => void) => {
  window.addEventListener("hashchange", changed);
  return () => window.removeEventListener("hashchange", changed);
};

export function useView() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const view = useMemo(() => parseHash(hash), [hash]);

  useEffect(() => {
    window.scrollTo(0, 0);
    const title = view.kind === "epic" || view.kind === "agent" ? view.name : view.kind === "everyone" ? "Everyone" : "";
    document.title = title ? `${title} · MisterMime` : "MisterMime";
  }, [view]);

  return view;
}

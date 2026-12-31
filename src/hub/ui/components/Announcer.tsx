import { useEffect, useRef, useState } from "react";
import { pluralize, type Need } from "../model";

// Tells a screen reader about a new request, once and when it is quiet. What was already there when the page
// opened, and everything else that agents write, stays silent.
export function Announcer({ ready, needs }: { ready: boolean; needs: Need[] }) {
  const known = useRef<Set<string> | null>(null);
  const [news, setNews] = useState({ key: "", text: "" });

  useEffect(() => {
    if (!ready) return;
    const fresh = known.current ? needs.filter(({ message }) => !known.current!.has(message.id)) : [];
    known.current = new Set([...(known.current ?? []), ...needs.map(({ message }) => message.id)]);
    if (fresh.length === 0) return;
    const from = [...new Set(fresh.map(({ message }) => message.from))];
    const what = fresh.length === 1 ? "New request" : pluralize(fresh.length, "new request");
    setNews({ key: fresh[0]!.message.id, text: `${what} from ${from.join(" and ")}` });
  }, [ready, needs]);

  return (
    <div className="sr-only" aria-live="polite">
      {/* Its own element for each one, so the same words are said again for the next request. */}
      <span key={news.key}>{news.text}</span>
    </div>
  );
}

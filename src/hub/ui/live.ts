import { Unauthorized } from "../../core/owners";
import type { Hub, LiveHandlers } from "./backend";

// Keeps the page up to date: one live connection and, whenever it had to be opened again, everything
// read again, because nothing sent in between is replayed. One loop does all the retrying.

// An attempt that got no answer by then has failed. Some SDK calls never settle when the network drops.
export const ANSWER_MS = 20_000;
// Trouble shorter than this isn't shown.
export const GRACE_MS = 5_000;
// The access from the hub lasts an hour. A new connection is the only way to give Push a new one.
export const RENEW_MS = 45 * 60_000;
// A connection that breaks sooner than this doesn't count as recovered, so the delays keep growing.
export const STEADY_MS = 30_000;
const LONGEST_DELAY_MS = 60_000;
// The page looks at the clock this often. A much larger gap means that the computer slept or the tab was
// frozen. Background tabs run timers once a minute, which must not count.
const TICK_MS = 30_000;
export const SLEPT_MS = 150_000;

// 1, 2, 4… up to 60 seconds, and a random part of the second half, so many pages don't return together.
export function retryDelay(failures: number, random = Math.random()) {
  const longest = Math.min(LONGEST_DELAY_MS, 1000 * 2 ** failures);
  return longest / 2 + (longest / 2) * random;
}

export type Link = {
  // The page may be out of date, and has been for longer than a blip.
  trouble: boolean;
  // An attempt is under way.
  trying: boolean;
};

type Options = {
  live: Hub["live"];
  on: Pick<LiveHandlers, "presence" | "message">;
  // Reads everything from the hub again. Rejects if any of it failed.
  load: () => Promise<unknown>;
  report: (link: Link) => void;
  onUnauthorized: () => void;
};

export function keepLive({ live, on, load, report, onUnauthorized }: Options) {
  let stopped = false;
  let running = false;
  let again = false;
  let warned = false;
  let failures = 0;
  // Ends the current connection, whether it is open or still opening.
  let hangUp: (() => void) | null = null;
  let retryTimer: Timer;
  let warnTimer: Timer;
  let steadyTimer: Timer;
  let renewTimer: Timer;
  let lastTick = Date.now();

  const publish = () => {
    if (!stopped) report({ trouble: warned, trying: running });
  };

  const trouble = () => {
    clearTimeout(steadyTimer);
    steadyTimer = undefined;
    warnTimer ??= setTimeout(() => {
      warned = true;
      publish();
    }, GRACE_MS);
  };

  const healthy = () => {
    clearTimeout(warnTimer);
    warnTimer = undefined;
    warned = false;
    steadyTimer ??= setTimeout(() => {
      failures = 0;
    }, STEADY_MS);
  };

  const open = () =>
    new Promise<void>((resolve, reject) => {
      let isOpen = false;
      let ended = false;
      const end = (error: unknown) => {
        if (ended) return;
        ended = true;
        clearTimeout(limit);
        clearTimeout(renewTimer);
        hangUp = null;
        close();
        // While an attempt runs, its end decides what happens next.
        if (isOpen && !running && !stopped) {
          trouble();
          retryLater();
        }
        reject(error);
      };
      const limit = setTimeout(() => end(new Error("No answer")), ANSWER_MS);
      // `live` answers later, never during this call.
      hangUp = () => end(new Error("Stopped"));
      const close = live({
        presence: (entry, online) => !ended && on.presence(entry, online),
        message: (message) => !ended && on.message(message),
        open: () => {
          if (ended || isOpen) return;
          isOpen = true;
          clearTimeout(limit);
          renewTimer = setTimeout(reconnect, RENEW_MS);
          resolve();
        },
        lost: end,
      });
    });

  // Opens the connection if there is none, then reads everything. If the connection can't open the page
  // still reads, so it isn't stuck on old data where only WebSockets are blocked. The first time it also
  // reads at once, so the page doesn't wait. That read misses what happens until the connection opens.
  const attempt = async (first = false) => {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    again = false;
    clearTimeout(retryTimer);
    publish();
    const opening = hangUp ? Promise.resolve() : open();
    const read = () => (stopped ? undefined : answered(load()));
    const early = first ? read() : undefined;
    const reading = Promise.allSettled([opening, early]).then(([opened]) => (first && opened.status === "rejected" ? early : read()));
    const results = await Promise.allSettled([opening, reading]);
    running = false;
    if (stopped) return;
    if (results.some((result) => result.status === "rejected" && result.reason instanceof Unauthorized)) {
      stop();
      return onUnauthorized();
    }
    const fine = hangUp !== null && results.every((result) => result.status === "fulfilled");
    if (fine) healthy();
    else trouble();
    publish();
    if (again) void attempt();
    else if (!fine) retryLater();
  };

  const retryLater = () => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => void attempt(), retryDelay(failures++));
  };

  const reconnect = () => {
    hangUp?.();
    clearTimeout(retryTimer);
    void attempt();
  };

  // The browser says that the network is gone. Sockets can take minutes to notice.
  const onOffline = () => {
    if (!hangUp) return;
    hangUp();
    trouble();
  };
  const onOnline = () => {
    failures = 0;
    trouble();
    reconnect();
  };
  const onTick = () => {
    const slept = Date.now() - lastTick > SLEPT_MS;
    lastTick = Date.now();
    if (slept) onOnline();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") onTick();
  };
  const ticking = setInterval(onTick, TICK_MS);
  window.addEventListener("offline", onOffline);
  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onVisible);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    for (const timer of [retryTimer, warnTimer, steadyTimer, renewTimer]) clearTimeout(timer);
    clearInterval(ticking);
    window.removeEventListener("offline", onOffline);
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisible);
    hangUp?.();
  };

  void attempt(true);
  // `refresh` reads everything again, and reconnects if needed.
  return { stop, refresh: () => void attempt() };
}

type Timer = ReturnType<typeof setTimeout> | undefined;

function answered<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const limit = setTimeout(() => reject(new Error("No answer")), ANSWER_MS);
    work.then(resolve, reject).finally(() => clearTimeout(limit));
  });
}

import type { BusWatcher } from "../../core/bus";
import type { Grant } from "../../core/grant";
import type { Access, SignInConfig } from "../../core/hub";
import { Unauthorized, type OwnerSignIn } from "../../core/owners";
import type { PresenceWatcher } from "../../core/presence";
import type { Backend, Hub, LiveHandlers } from "./backend";

export type Watchers = { busWatcher: BusWatcher; presenceWatcher: PresenceWatcher };

export type BrowserProviders = Watchers & { ownerSignIn: (where: () => Promise<Grant>) => OwnerSignIn };

type Token = OwnerSignIn["token"];

// The real backend: requests go to the hub that served this page, and everything live comes straight from
// the bus and presence.
export function deployedBackend({ ownerSignIn, ...watchers }: BrowserProviders): Backend {
  const { auth, token } = ownerSignIn(async () => {
    const response = await fetch("/api/config");
    if (!response.ok) throw new Error(`The hub answered ${response.status}`);
    return ((await response.json()) as SignInConfig).signIn;
  });
  return { auth, hub: deployedHub(token, watchers) };
}

async function api<T>(token: Token, path: string, init: RequestInit = {}): Promise<T> {
  const headers = { "content-type": "application/json", authorization: `Bearer ${await token()}` };
  const response = await fetch(path, { ...init, headers });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) throw new Unauthorized((payload as { error?: string }).error);
  if (!response.ok) throw new Error((payload as { error?: string }).error ?? response.statusText);
  return payload as T;
}

function deployedHub(token: Token, watchers: Watchers): Hub {
  return {
    agents: () => api(token, "/api/agents"),
    messages: () => api(token, "/api/messages"),
    send: (input) => api(token, "/api/send", { method: "POST", body: JSON.stringify(input) }),
    remove: async (name) => {
      await api(token, `/api/agents/${encodeURIComponent(name)}`, { method: "DELETE" });
    },
    key: async () => (await api<{ key: string }>(token, "/api/setup")).key,
    live: (on) => watchLive(() => api<Access>(token, "/api/access"), watchers, on),
  };
}

// Presence and messages count as one connection: when either breaks, both close.
export function watchLive(access: () => Promise<Access>, { busWatcher, presenceWatcher }: Watchers, on: LiveHandlers) {
  let closed = false;
  const closers: (() => void)[] = [];

  const close = () => {
    closed = true;
    for (const closer of closers.splice(0)) closer();
  };
  const lost = (error: unknown) => {
    if (closed) return;
    close();
    on.lost(error);
  };

  (async () => {
    const grants = await access();
    if (closed) return;
    const presence = presenceWatcher.watch(grants.presence, { presence: on.presence, lost });
    closers.push(presence.close);
    await presence.ready;
    if (closed) return;
    const bus = busWatcher.watch(grants.bus, { message: on.message, lost });
    closers.push(bus.close);
    await bus.ready;
    if (!closed) on.open();
  })().catch(lost);

  return close;
}

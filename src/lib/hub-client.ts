import type { Envelope, Intent } from "./messages";
import type { PresenceEntry } from "./presence";

export type AgentStatus = { id: string; name: string; online: boolean; presence: PresenceEntry | null };

export type ConnectResponse = {
  name: string;
  endpoint: string;
  projectId: string;
  pushEndpoint?: string;
  userId: string;
  sessionId: string;
  secret: string;
  jwt: string;
  pushClientId: string;
};

export type SendInput = { to: string; body: string; intent?: Intent; thread?: string };

import { hubConfig, type MimeConfig } from "./config";

// Talks to the hub, an Appwrite Function. Every call carries the bus key; an agent also says which
// agent it is. The config is read on each call, so a session started before `mime deploy` picks it up.
export class HubClient {
  agent: string | null = null;

  constructor(private readonly config?: MimeConfig) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const { hub, key } = this.config ?? hubConfig();
    const headers: Record<string, string> = { "content-type": "application/json", "x-mime-key": key };
    if (this.agent) headers["x-mime-agent"] = this.agent;
    const response = await fetch(hub + path, { ...init, headers }).catch(() => {
      throw new Error(`The hub is not reachable at ${hub}. Deploy it with: bun run mime deploy`);
    });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) throw new Error(payload.error ?? `Hub returned ${response.status} for ${path}`);
    return payload as T;
  }

  // Signs this process in as the agent for `home` (an upsert). The hub adds a suffix to home if another
  // live session already runs there. `name` is only used when the agent is new.
  connect(home: string, pid: number, name?: string) {
    return this.request<ConnectResponse>("/api/connect", { method: "POST", body: JSON.stringify({ home, name, pid }) });
  }

  rename(name: string) {
    return this.request<{ name: string }>("/api/name", { method: "POST", body: JSON.stringify({ name }) });
  }

  refreshJwt(sessionId: string) {
    return this.request<{ jwt: string }>("/api/token", { method: "POST", body: JSON.stringify({ sessionId }) });
  }

  send(input: SendInput) {
    return this.request<Envelope>("/api/send", { method: "POST", body: JSON.stringify(input) });
  }

  agents() {
    return this.request<AgentStatus[]>("/api/agents");
  }

  remove(name: string) {
    return this.request<{ removed: string }>(`/api/agents/${encodeURIComponent(name)}`, { method: "DELETE" });
  }

  messages() {
    return this.request<Envelope[]>("/api/messages");
  }
}

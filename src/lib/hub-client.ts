import type { Envelope, Intent } from "./messages";
import type { Membership } from "./membership";
import type { PresenceEntry } from "./presence";

// The epic and role are known for offline agents too; presence is not.
export type AgentStatus = { name: string; online: boolean; presence: PresenceEntry | null } & Membership;

// Without the epic and role (an older MCP process), what the hub stored stays as it is.
export type ConnectInput = { name: string; pid: number } & Partial<Membership>;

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

export type SendInput = { to: string; body: string; intent?: Intent; thread?: string; epic?: string };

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

  // Signs this process in as an agent. The hub may add a suffix if another live session has the name.
  connect(input: ConnectInput) {
    return this.request<ConnectResponse>("/api/connect", { method: "POST", body: JSON.stringify(input) });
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

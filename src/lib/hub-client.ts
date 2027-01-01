import type { Envelope } from "../core/envelope";
import type { BusConfig } from "../core/harness";
import type { Grant } from "../core/grant";
import type { AgentStatus, ConnectInput, ConnectResponse, Renewal, SendInput } from "../core/hub";
import { oldHub } from "../providers/active/machine";
import { hubConfig } from "./config";

// Talks to the hub. Every call carries the bus key; an agent also says which
// agent it is. The config is read on each call, so a session started before `mime deploy` picks it up.
export class HubClient {
  agent: string | null = null;

  constructor(private readonly config?: BusConfig) {}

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
  async connect(input: ConnectInput): Promise<ConnectResponse> {
    const answer = await this.request<ConnectResponse>("/api/connect", { method: "POST", body: JSON.stringify(input) });
    return !answer.bus && oldHub ? oldHub.connected(answer) : answer;
  }

  // A fresh grant for one that is about to expire.
  async renewPresence(grant: Grant): Promise<Grant> {
    const renewal: Renewal = { presence: grant };
    const body = JSON.stringify({ ...oldHub?.renewal(grant), ...renewal });
    const answer = await this.request<Renewal>("/api/token", { method: "POST", body });
    return !answer.presence && oldHub ? oldHub.renewed(answer, grant) : answer.presence;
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

// What an agent may be called. The name is how people and agents address it on the bus.
const NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;

// The hub's own name on the bus, so no agent can take it.
export const HUB_NAME = "hub";

export const isAgentName = (name: string) => NAME.test(name) && name !== HUB_NAME;

// Turns any string into a valid agent name: lowercase, invalid characters become "-", max 32.
export function toAgentName(raw: string) {
  const name = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 32)
    .replace(/[-_]+$/, "");
  return isAgentName(name) ? name : "agent";
}

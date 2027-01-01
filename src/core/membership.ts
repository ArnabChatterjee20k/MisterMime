import type { EpicRole } from "./presence";

// Which epic an agent works in, and as what. No Node or server dependencies, so the hub page can use it too.
export type Membership = { epic: string | null; role: EpicRole | null };

// Reads a membership from data that may be missing or malformed. A role means nothing without an epic.
export function toMembership({ epic, role }: { epic?: unknown; role?: unknown }): Membership {
  if (typeof epic !== "string" || !epic) return { epic: null, role: null };
  return { epic, role: role === "coordinator" || role === "worker" ? role : null };
}

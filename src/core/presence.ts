// Who is on the bus right now, and what each one says about itself.
export type PresenceStatus = "online" | "idle" | "working";

export type EpicRole = "coordinator" | "worker";

export type PresenceMeta = { harness: string; cwd: string; pid: number; epic?: string; role?: EpicRole };

export type PresenceEntry = { name: string; status: string; meta: Partial<PresenceMeta>; updatedAt: string };

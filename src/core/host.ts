import type { Log } from "./bus";

// What `mime deploy` needs, on the machine that deploys.

// Where the hub runs.
export interface Host {
  // What the log says it deploys to.
  label: string;
  // Puts the built hub online with these settings in its environment, and answers its address.
  publish(archive: string, settings: Record<string, string>, log: Log): Promise<string>;
}

// Gets a provider ready before the hub goes online, and answers the settings its hub side needs.
export interface Setup {
  prepare(log: Log): Promise<Record<string, string>>;
}

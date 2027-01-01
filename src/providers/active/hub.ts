import type { HubProviders } from "../../core/hub";
import { appwriteAgents } from "../appwrite/agents";
import { appwriteBus } from "../appwrite/bus";
import { appwriteOldMachines } from "../appwrite/legacy";
import { appwriteOwnerCheck } from "../appwrite/owners";
import { appwritePresence } from "../appwrite/presence";
import { projectOfExecution } from "../appwrite/server";

// The providers the hub uses (see machine.ts), made for each request from its environment and headers.
export function hubProviders(env: Record<string, string | undefined>, headers: Record<string, string>): HubProviders {
  const appwrite = projectOfExecution(env, headers);
  return {
    agents: appwriteAgents(appwrite),
    bus: appwriteBus(appwrite),
    presence: appwritePresence(appwrite),
    owners: appwriteOwnerCheck(appwrite),
    oldMachines: appwriteOldMachines,
  };
}

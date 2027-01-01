import type { BusWatcher } from "../../core/bus";
import type { Grant } from "../../core/grant";
import type { OwnerSignIn } from "../../core/owners";
import type { PresenceWatcher } from "../../core/presence";
import { appwriteBusWatcher, appwritePresenceWatcher, appwriteSignIn } from "../appwrite/browser";

// The providers the dashboard uses (see machine.ts).
export const busWatcher: BusWatcher = appwriteBusWatcher;
export const presenceWatcher: PresenceWatcher = appwritePresenceWatcher;
// `where` asks the hub for its OwnerCheck.signInGrant().
export const ownerSignIn: (where: () => Promise<Grant>) => OwnerSignIn = appwriteSignIn;

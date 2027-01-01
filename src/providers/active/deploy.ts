import type { Host, Setup } from "../../core/host";
import type { OwnerAdmin } from "../../core/owners";
import { loadAppwriteEnv } from "../appwrite/env";
import { appwriteHost } from "../appwrite/host";
import { appwriteOwnerAdmin } from "../appwrite/owners";
import { serverClient } from "../appwrite/server";
import { appwriteSetup } from "../appwrite/setup";

// What `mime deploy` and `mime owner` use (see machine.ts). Reads .env, so it throws when something is
// missing there.
export function deployTarget(): { host: Host; setups: Setup[]; owners: OwnerAdmin } {
  const env = loadAppwriteEnv();
  const server = serverClient(env);
  return { host: appwriteHost(server, env), setups: [appwriteSetup(server, env)], owners: appwriteOwnerAdmin(server) };
}

// For `--env <file>`.
export { useEnvFile } from "../appwrite/env";

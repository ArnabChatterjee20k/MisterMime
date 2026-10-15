import { Account, Client, type Models } from "appwrite";
import { useCallback, useEffect, useRef, useState } from "react";

// Must match OWNER_LABEL in lib/agents.ts (that module is server-only).
const OWNER_LABEL = "mimeowner";
// Appwrite JWTs last 15 minutes; make a new one well before that.
const JWT_REUSE_MS = 10 * 60 * 1000;

export type Owner =
  | { state: "loading" }
  | { state: "signed-out"; error?: string }
  | { state: "not-owner"; email: string }
  | { state: "signed-in"; email: string };

// You sign in to the dashboard as a user of your own Appwrite project. The hub lets in users with the
// owner label, which `mime owner add <email>` gives.
export function useOwner() {
  const [owner, setOwner] = useState<Owner>({ state: "loading" });
  const pending = useRef<Promise<Account> | null>(null);
  const cached = useRef<{ jwt: string; at: number } | null>(null);

  // Where to sign in comes from the hub. Every action waits for it, and a failed fetch (say, the
  // function starting cold) is tried again by the next action instead of leaving the page stuck.
  const account = useCallback(() => {
    pending.current ??= fetch("/api/config")
      .then((response) => {
        if (!response.ok) throw new Error(`The hub answered ${response.status}`);
        return response.json() as Promise<{ endpoint: string; projectId: string }>;
      })
      .then(({ endpoint, projectId }) => new Account(new Client().setEndpoint(endpoint).setProject(projectId)))
      .catch((error) => {
        pending.current = null;
        throw error;
      });
    return pending.current;
  }, []);

  const check = useCallback(async (error?: string) => {
    const user: Models.User | null = await (await account()).get().catch(() => null);
    cached.current = null;
    if (!user) setOwner({ state: "signed-out", error });
    else setOwner(user.labels.includes(OWNER_LABEL) ? { state: "signed-in", email: user.email } : { state: "not-owner", email: user.email });
  }, [account]);

  useEffect(() => {
    check().catch(() => setOwner({ state: "signed-out", error: "The hub didn't answer. Signing in will try again." }));
  }, [check]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      try {
        await (await account()).createEmailPasswordSession({ email, password });
        await check();
      } catch (error) {
        setOwner({ state: "signed-out", error: error instanceof Error ? error.message : "Sign-in failed" });
      }
    },
    [account, check],
  );

  const signOut = useCallback(async () => {
    await (await account()).deleteSession({ sessionId: "current" }).catch(() => {});
    await check();
  }, [account, check]);

  // What the page sends the hub to prove who it is.
  const token = useCallback(async () => {
    if (cached.current && Date.now() - cached.current.at < JWT_REUSE_MS) return cached.current.jwt;
    const { jwt } = await (await account()).createJWT();
    cached.current = { jwt, at: Date.now() };
    return jwt;
  }, [account]);

  return { owner, signIn, signOut, token };
}

import { useCallback, useEffect, useState } from "react";
import type { Auth } from "../../core/owners";

export type Owner =
  | { state: "loading" }
  | { state: "signed-out"; error?: string }
  | { state: "not-owner"; email: string }
  | { state: "signed-in"; email: string };

// Whether the person here may open the dashboard.
export function useOwner(auth: Auth) {
  const [owner, setOwner] = useState<Owner>({ state: "loading" });

  const check = useCallback(async () => {
    const account = await auth.current();
    if (!account) setOwner({ state: "signed-out" });
    else setOwner({ state: account.owner ? "signed-in" : "not-owner", email: account.email });
  }, [auth]);

  useEffect(() => {
    check().catch(() => setOwner({ state: "signed-out", error: "The hub didn't answer. Signing in will try again." }));
  }, [check]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      try {
        await auth.signIn(email, password);
        await check();
      } catch (error) {
        setOwner({ state: "signed-out", error: error instanceof Error ? error.message : "Sign-in failed" });
      }
    },
    [auth, check],
  );

  const signOut = useCallback(async () => {
    await auth.signOut();
    await check();
  }, [auth, check]);

  return { owner, signIn, signOut };
}

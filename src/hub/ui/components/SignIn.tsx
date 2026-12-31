import { useState } from "react";
import type { Owner } from "../auth";
import { HubMark } from "./HubMark";

type Props = {
  owner: Exclude<Owner, { state: "signed-in" }>;
  motion: boolean;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignOut: () => void;
};

// Sign in with your account in your own Appwrite project.
export function SignIn({ owner, motion, onSignIn, onSignOut }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  if (owner.state === "not-owner") {
    return (
      <main className="gate">
        <div className="gate-card">
          <HubMark size={72} motion={motion} />
          <h1 className="gate-title">Not an owner yet</h1>
          <p className="gate-text">
            {owner.email} can't open this dashboard. Let it in from the machine that deployed MisterMime:
          </p>
          <code className="cmd">bun run mime owner add {owner.email}</code>
          <button className="gate-button gate-secondary" type="button" onClick={onSignOut}>
            Use another account
          </button>
        </div>
      </main>
    );
  }

  const error = owner.state === "signed-out" ? owner.error : undefined;
  return (
    <main className="gate">
      <form
        className="gate-card"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          await onSignIn(email.trim(), password);
          setBusy(false);
        }}
      >
        <HubMark size={72} motion={motion} />
        <h1 className="gate-title">MisterMime</h1>
        <p className="gate-text">Sign in with your account in this Appwrite project.</p>
        <input
          className="gate-input"
          type="email"
          autoComplete="username"
          placeholder="Email"
          aria-label="Email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          disabled={owner.state === "loading"}
          autoFocus
        />
        <input
          className="gate-input gate-tight"
          type="password"
          autoComplete="current-password"
          placeholder="Password"
          aria-label="Password"
          aria-invalid={error ? true : undefined}
          aria-describedby="gate-error"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={owner.state === "loading"}
        />
        <p className="gate-error" role="alert" id="gate-error">
          {error}
        </p>
        <button className="gate-button" type="submit" aria-disabled={busy} disabled={owner.state === "loading" || !email.trim() || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}

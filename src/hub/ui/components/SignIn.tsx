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
      <div className="gate">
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
      </div>
    );
  }

  const error = owner.state === "signed-out" ? owner.error : undefined;
  return (
    <div className="gate">
      <form
        className="gate-card"
        onSubmit={async (event) => {
          event.preventDefault();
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
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={owner.state === "loading"}
        />
        <p className="gate-error" role="alert" style={{ visibility: error ? "visible" : "hidden" }}>
          {error ?? "No error"}
        </p>
        <button className="gate-button" type="submit" disabled={busy || owner.state === "loading" || !email.trim() || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}

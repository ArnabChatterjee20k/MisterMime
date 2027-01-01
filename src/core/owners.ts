import type { Grant } from "./grant";

// The people who may open the dashboard, and how they sign in. Three sides, as for the bus.

// In the hub.
export interface OwnerCheck {
  // Where to sign in. Public, so it holds no secret.
  signInGrant(): Grant;
  // Whether this token, from OwnerSignIn, belongs to an owner.
  isOwner(token: string): Promise<boolean>;
}

export type Account = { email: string; owner: boolean };

export type Auth = {
  // Who is signed in, or null. Rejects when the hub can't be reached.
  current: () => Promise<Account | null>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

// Requests reject with this when the hub no longer accepts this user.
export class Unauthorized extends Error {}

// In the dashboard. `token` is what proves to the hub who is asking; it rejects with Unauthorized when the
// person is no longer signed in.
export type OwnerSignIn = { auth: Auth; token: () => Promise<string> };

// Where `mime owner` runs.
export interface OwnerAdmin {
  // Asks for a password only when this creates the account.
  add(email: string, password: () => Promise<string>): Promise<{ created: boolean }>;
  // False when they weren't an owner.
  remove(email: string): Promise<boolean>;
  list(): Promise<string[]>;
}

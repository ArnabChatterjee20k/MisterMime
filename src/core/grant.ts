// What lets a client use a provider: an address, a token, whatever that provider needs. The hub hands it
// out and passes it along as it is; only the same provider's client reads `data`. It travels as JSON.
export type Grant = { provider: string; data: unknown };

// Reads a grant as `provider`, or says what is wrong instead of failing later on a missing field.
export function dataOf<T>(grant: Grant, provider: string): T {
  if (grant.provider === provider) return grant.data as T;
  throw new Error(`The hub uses "${grant.provider}", but this copy of MisterMime is set up for "${provider}". Update it, or deploy again.`);
}

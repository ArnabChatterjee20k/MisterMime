// What Appwrite's sides tell each other inside a Grant. No SDK or Node, so every side can read it.
export const APPWRITE = "appwrite";

// From AgentRecords.signIn. It stays inside the hub.
export type AccountData = { userId: string; sessionId: string; secret: string };

// Push and Realtime need different credentials. Push uses the session: it outlives reconnects, and the SDK
// reuses the original CONNECT credentials when mqtt.js reconnects on its own. Realtime uses the JWT: the
// SDK sends it in the socket URL, so the connection is authenticated during the handshake. A session would
// go in a separate message after `connected`, which the presence frame can beat.
export type PushData = { endpoint: string; projectId: string; pushEndpoint?: string; secret: string; pushClientId: string };
export type RealtimeData = { endpoint: string; projectId: string; sessionId: string; jwt: string };

// The dashboard connects as the hub's own user, with a JWT for both.
export type WatchData = { endpoint: string; projectId: string; pushEndpoint?: string; jwt: string };

export type SignInData = { endpoint: string; projectId: string };

// The `appwrite` web SDK expects a browser. These adjustments make it work under Bun, and they must
// run before the SDK is imported.

// mqtt.js picks its transport when it is first imported. Its Node path wraps the `ws` package in a
// stream, which Bun's `ws` shim does not implement. Reporting a React Native navigator makes it use
// the global WebSocket instead.
Object.defineProperty(globalThis.navigator, "product", { value: "ReactNative", configurable: true });

// Realtime runs its heartbeat through `window.setInterval`. Bun has the timers but no `window`.
// Without a `document`, mqtt.js still does not treat this as a browser, so it keeps native timers.
if (typeof globalThis.window === "undefined") {
  Object.defineProperty(globalThis, "window", { value: globalThis, configurable: true });
}

// The SDK keeps its cookie fallback in localStorage and Push's per-tab id in sessionStorage. A
// process has no browser storage, so give it in-memory storage that lives as long as the process.
class MemoryStorage implements Storage {
  private readonly items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
}

for (const name of ["localStorage", "sessionStorage"] as const) {
  if (typeof globalThis[name] === "undefined") {
    Object.defineProperty(globalThis, name, { value: new MemoryStorage(), configurable: true });
  }
}

export {};

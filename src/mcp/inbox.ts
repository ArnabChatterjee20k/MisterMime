import type { Envelope } from "../core/envelope";
import type { Harness, Notification } from "../core/harness";
import type { Terminal } from "../core/terminal";

// Hands bus messages to the session this process serves: over its MCP connection, or typed into its
// terminal pane where the harness can't show them.

export type InboxOptions = {
  harness: Pick<Harness, "channel" | "isAsking">;
  terminal: Pick<Terminal, "readPane" | "typeInto">;
  // The pane to type into. Without one, messages go over MCP.
  pane?: string;
  // What a message looks like when it is typed.
  typed: (message: Envelope) => string;
  notify: (notification: Notification) => Promise<void>;
  log: (...args: unknown[]) => void;
  // How long to wait before looking again whether the pane still asks something.
  recheckMs?: number;
};

const reason = (error: unknown) => (error instanceof Error ? error.message : error);

export function createInbox({ harness, terminal, pane, typed, notify, log, recheckMs = 2000 }: InboxOptions) {
  // Messages sent before the MCP handshake finishes would be dropped, so they wait for it.
  let ready = false;
  const held: Envelope[] = [];

  // Messages wait, in order, while the pane shows a choice: the Enter that submits a message would
  // otherwise answer it.
  const toType: Envelope[] = [];
  let typing = false;

  async function typeWhenFree(into: string, message: Envelope) {
    toType.push(message);
    if (typing) return;
    typing = true;
    try {
      while (toType.length) {
        const next = toType[0]!;
        try {
          if (harness.isAsking(terminal.readPane(into))) {
            await new Promise((resolve) => setTimeout(resolve, recheckMs));
            continue;
          }
          terminal.typeInto(into, typed(next));
        } catch (error) {
          log(`could not type ${next.id} into ${into}:`, reason(error));
        }
        // Typed or failed, it leaves the queue, so one bad message never holds up the rest.
        toType.shift();
      }
    } finally {
      typing = false;
    }
  }

  async function deliver(message: Envelope) {
    if (!ready) {
      held.push(message);
      return;
    }
    log(`delivering ${message.id} from ${message.from} to the session${pane ? ` by typing into ${pane}` : ""}`);
    try {
      if (pane) await typeWhenFree(pane, message);
      else await notify(harness.channel.notification(message));
    } catch (error) {
      log(`could not deliver ${message.id} to the session:`, reason(error));
    }
  }

  return {
    deliver,
    // The handshake is done: deliver what waited, and everything after it at once.
    open() {
      ready = true;
      for (const message of held.splice(0)) void deliver(message);
    },
  };
}

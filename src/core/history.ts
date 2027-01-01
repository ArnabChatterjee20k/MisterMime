import type { Envelope } from "./envelope";
import { waiting } from "./needs";

// How many of the newest messages the hub returns, whether or not they wait for the human.
export const RECENT = 50;

// The newest messages, and older ones that still wait for the human.
export function worthShowing(messages: Envelope[]) {
  const open = new Set(waiting(messages));
  return messages.filter((message, index) => index >= messages.length - RECENT || open.has(message));
}

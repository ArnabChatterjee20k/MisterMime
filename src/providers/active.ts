import type { Harness } from "../core/harness";
import type { Terminal } from "../core/terminal";
import { claudeCode } from "./claude-code/harness";
import { tmux } from "./tmux/terminal";

// The providers in use. To swap one, write another that implements its interface in src/core, and name it
// here. Nothing outside src/providers knows which one it has.
export const harness: Harness = claudeCode;
export const terminal: Terminal = tmux;

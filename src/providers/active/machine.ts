import type { BusClient } from "../../core/bus";
import type { Harness } from "../../core/harness";
import type { OldHub } from "../../core/hub";
import type { PresenceClient } from "../../core/presence";
import type { Terminal } from "../../core/terminal";
import { appwriteBusClient, appwritePresenceClient } from "../appwrite/client";
import { appwriteOldHub } from "../appwrite/legacy";
import { claudeCode } from "../claude-code/harness";
import { tmux } from "../tmux/terminal";

// The providers in use. This folder is the only place that names them, in one file for each place the code
// runs, so none loads what only another needs. To swap one, write another that implements its interfaces in
// src/core, and name it in every file here that names the old one.

// Here: the CLI and each agent's MCP process.
export const harness: Harness = claudeCode;
export const terminal: Terminal = tmux;
export const busClient: BusClient = appwriteBusClient;
export const presenceClient: PresenceClient = appwritePresenceClient;
export const oldHub: OldHub | undefined = appwriteOldHub;

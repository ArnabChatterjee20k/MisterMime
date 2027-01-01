// Where agents' sessions run and can be watched. An epic is one group of tabs, with a tab per agent.
// tmux is the provider today; another one has to offer all of this.

export type Tab = { name: string; pane: string; pid: number; dead: boolean; active: boolean };

// What to run in a tab. A harness makes these (see harness.ts).
export type Launch = { name: string; cwd: string; command: string[]; env: Record<string, string> };

export type OpenEpic = { epic: string; tabs: number; attached: boolean };

export interface Terminal {
  // An epic's tabs.
  epicRunning(epic: string): boolean;
  listEpics(): OpenEpic[];
  openEpic(epic: string, first: Launch): void;
  renameEpic(from: string, to: string): void;
  closeEpic(epic: string): void;
  listTabs(epic: string): Tab[];
  openTab(epic: string, tab: Launch): void;
  // Runs a tab's program again in place, ending what runs there now.
  reopenTab(epic: string, tab: Launch): void;
  focusTab(epic: string, name: string): void;
  closeTab(epic: string, name: string): void;

  // The person's view of an epic.
  attachEpic(epic: string): void;
  // The command a person runs to see the epic, and another way to do it if there is one.
  attachCommand(epic: string): string;
  attachTip?(epic: string): string;

  // The pane this process runs in, if it is in one.
  ownPane(): string | undefined;
  // The epic whose terminal a pane is in, however the program in it was started.
  epicOfPane(pane: string | undefined): string | undefined;
  // What the bottom of the pane shows now.
  readPane(pane: string): string;
  // Types text and submits it. Callers first check that the harness isn't asking something there.
  typeInto(pane: string, text: string): void;
}

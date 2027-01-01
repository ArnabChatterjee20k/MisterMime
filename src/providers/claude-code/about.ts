// What MisterMime is called inside Claude Code, and how to start a session on the bus. No Node
// dependencies: the dashboard shows these too.
export const LABEL = "Claude Code";
export const SERVER = "mister-mime";
export const START_COMMAND = `claude --dangerously-load-development-channels server:${SERVER}`;

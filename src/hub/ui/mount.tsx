import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./styles.css";
import "./needs.css";
import "./answer.css";
import "./chat.css";
import "./states.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import type { Backend } from "./backend";

export function mount(backend: Backend) {
  createRoot(document.getElementById("root")!).render(<App backend={backend} />);
}

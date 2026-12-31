import { mount } from "../ui/mount";
import { fakeBus, simulate, type FakeControls } from "./fake";
import { SCENARIOS } from "./scenarios";

// The dashboard on a fake bus: /?scenario=<name>, and &live=1 to have agents keep talking.
// The bus lives in this page, so reloading resets it and two tabs never affect each other.
declare global {
  interface Window {
    mimeDev: FakeControls;
  }
}

const params = new URLSearchParams(location.search);
const name = params.get("scenario") ?? "epics";
const scenario = Object.hasOwn(SCENARIOS, name) ? SCENARIOS[name] : undefined;

if (scenario) {
  const { backend, controls } = fakeBus(scenario, Date.now());
  window.mimeDev = controls;
  if (params.get("live") === "1") simulate(controls);
  mount(backend);
} else {
  const list = document.createElement("ul");
  for (const [key, { about }] of Object.entries(SCENARIOS)) {
    const link = Object.assign(document.createElement("a"), { href: `/?scenario=${key}`, textContent: key });
    const item = document.createElement("li");
    item.append(link, `: ${about}`);
    list.append(item);
  }
  const heading = Object.assign(document.createElement("h1"), { textContent: `No scenario named "${name}"` });
  document.getElementById("root")!.append(heading, list);
}

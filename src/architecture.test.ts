import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

// Which part of MisterMime may import which. Type imports count too: a type from a vendor's SDK ties the
// code to that vendor as much as a call does.
const SRC = import.meta.dir;
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)["']([^"']+)["']/gm;

const isTest = (file: string) => /\.test\.tsx?$/.test(file);
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => /\.tsx?$/.test(file) && !isTest(file));

// What a file imports: packages by name, and files of ours as paths from src/.
function importsOf(file: string, source = readFileSync(join(SRC, file), "utf8")) {
  return [...source.matchAll(IMPORT)].map(([, name]) =>
    name!.startsWith(".") ? relative(SRC, resolve(SRC, dirname(file), name!)).replaceAll("\\", "/") : name!,
  );
}

// Every import in `folder` that `allowed` refuses, as "file -> import".
const refused = (folder: string, allowed: (name: string) => boolean) =>
  files
    .filter((file) => file.startsWith(folder))
    .flatMap((file) => importsOf(file).filter((name) => !allowed(name)).map((name) => `${file} -> ${name}`));

test("imports are found in every form", () => {
  const source = `import a from "one";\nimport type { B } from "./two";\nimport "three.css";\nexport { c } from "../core/four";\nawait import("five");\nimport {\n  d,\n} from "six";`;
  expect(importsOf("lib/x.ts", source)).toEqual(["one", "lib/two", "three.css", "core/four", "five", "six"]);
});

test("core imports only core: no vendor, no Node, nothing else of ours", () => {
  expect(files.filter((file) => file.startsWith("core/")).length).toBeGreaterThan(0);
  expect(refused("core/", (name) => name.startsWith("core/"))).toEqual([]);
});

test("the dashboard shares only core and the Appwrite record formats with the rest", () => {
  const ours = (name: string) => /^(core|lib|hub|mcp|providers|cli|deploy|wait-guard)\b/.test(name);
  const shared = ["providers/appwrite/payload", "providers/appwrite/records"];
  const allowed = (name: string) => !ours(name) || name.startsWith("core/") || name.startsWith("hub/ui/") || shared.includes(name);
  expect(refused("hub/ui/", allowed)).toEqual([]);
});

// Files outside providers/ that still use an Appwrite SDK. Take a file off this list when it moves behind
// a provider; never add one.
const APPWRITE_USERS = [
  "deploy.ts",
  "hub/fake-appwrite.ts",
  "hub/function.ts",
  "hub/ui/appwrite.ts",
  "lib/agents.ts",
  "lib/appwrite.ts",
  "lib/messages.ts",
  "lib/pages.ts",
  "lib/provision.ts",
];

test("no new file uses an Appwrite SDK outside providers/", () => {
  const sdk = (name: string) => /^(node-)?appwrite(\/|$)/.test(name);
  const users = files.filter((file) => !file.startsWith("providers/") && importsOf(file).some(sdk));
  expect(users.sort()).toEqual(APPWRITE_USERS);
});

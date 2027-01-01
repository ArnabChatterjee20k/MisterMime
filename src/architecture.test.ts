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

// Everything of ours.
const ours = (name: string) => /^(core|lib|hub|mcp|providers|cli|deploy)\b/.test(name);
const sdk = (name: string) => /^(node-)?appwrite(\/|$)/.test(name);

test("the dashboard shares only core and its providers with the rest", () => {
  const shared = ["providers/active/browser", "providers/claude-code/about"];
  const allowed = (name: string) => !ours(name) || name.startsWith("core/") || name.startsWith("hub/ui/") || shared.includes(name);
  expect(refused("hub/ui/", allowed)).toEqual([]);
});

test("a provider knows core and itself, never another provider or the apps", () => {
  const providers = new Set(files.filter((file) => /^providers\/.+\//.test(file)).map((file) => file.split("/")[1]!));
  providers.delete("active");
  expect([...providers].sort()).toEqual(["appwrite", "claude-code", "memory", "tmux"]);
  for (const provider of providers) {
    const own = `providers/${provider}/`;
    expect(refused(own, (name) => !ours(name) || name.startsWith("core/") || name.startsWith(own))).toEqual([]);
  }
});

test("only providers/active names a provider", () => {
  const named = (name: string) => name.startsWith("providers/") && !name.startsWith("providers/active/") && name !== "providers/claude-code/about";
  expect(files.filter((file) => !file.startsWith("providers/") && importsOf(file).some(named))).toEqual([]);
  // The in-memory one is for tests.
  expect(files.filter((file) => !file.startsWith("providers/memory/") && importsOf(file).some((name) => name.startsWith("providers/memory/")))).toEqual([]);
});

test("only providers/appwrite uses an Appwrite SDK", () => {
  const users = files.filter((file) => importsOf(file).some(sdk));
  expect(users.length).toBeGreaterThan(0);
  expect(users.filter((file) => !file.startsWith("providers/appwrite/"))).toEqual([]);
});

// Every file and package that loading `file` loads. Type imports are left out: they are gone at run time.
function loads(file: string, found = new Set<string>()) {
  const source = readFileSync(join(SRC, file), "utf8").replace(/^import type [^;]+;$/gm, "");
  for (const name of importsOf(file, source)) {
    if (found.has(name)) continue;
    found.add(name);
    const next = files.find((other) => other.replace(/\.tsx?$/, "") === name);
    if (next) loads(next, found);
  }
  return [...found];
}

test("each place loads only its own side of the providers", () => {
  const hub = loads("hub/function.ts");
  expect(hub).toContain("node-appwrite");
  expect(hub.filter((name) => name === "appwrite" || /^providers\/(claude-code|tmux)\//.test(name))).toEqual([]);

  const page = loads("hub/ui/main.tsx");
  expect(page).toContain("appwrite");
  expect(page.filter((name) => name.startsWith("node"))).toEqual([]);

  const edge = loads("mcp/edge.ts");
  expect(edge).toContain("providers/appwrite/client");
  expect(edge.filter((name) => name.startsWith("node-appwrite"))).toEqual([]);
});

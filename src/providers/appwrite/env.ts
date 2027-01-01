import { readFileSync } from "node:fs";

const REQUIRED = ["APPWRITE_ENDPOINT", "APPWRITE_PROJECT_ID", "APPWRITE_API_KEY"] as const;

// What `mime deploy` needs from .env. The deployed hub gets its own key from Appwrite.
export type AppwriteEnv = {
  endpoint: string;
  projectId: string;
  apiKey: string;
  pushEndpoint?: string;
  functionsDomain?: string;
};

export function loadAppwriteEnv(): AppwriteEnv {
  const missing = REQUIRED.filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing ${missing.join(", ")}. Copy .env.example to .env and fill it in.`);
  }
  return {
    endpoint: process.env.APPWRITE_ENDPOINT!,
    projectId: process.env.APPWRITE_PROJECT_ID!,
    apiKey: process.env.APPWRITE_API_KEY!,
    pushEndpoint: process.env.APPWRITE_PUSH_ENDPOINT || undefined,
    // A local stack serves functions under functions.localhost unless configured otherwise.
    functionsDomain:
      process.env.APPWRITE_FUNCTIONS_DOMAIN ||
      (["localhost", "127.0.0.1"].includes(new URL(process.env.APPWRITE_ENDPOINT!).hostname) ? "functions.localhost" : undefined),
  };
}

// `--env <file>` deploys to another project, for example `.env.cloud` for Appwrite Cloud. Its values
// replace the ones Bun loaded from `.env`, and Appwrite settings it leaves out are cleared rather than
// borrowed from `.env`.
export function useEnvFile(path: string) {
  for (const key of Object.keys(process.env)) if (key.startsWith("APPWRITE_")) delete process.env[key];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match) process.env[match[1]!] = match[2]!.replace(/^(["'])(.*)\1$/, "$2");
  }
}

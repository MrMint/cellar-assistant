/**
 * Stage `demo` (boards-cast plan, MC-stage and L5): spawns `../../demo-seed.ts` unchanged, with
 * this process's environment and arguments, and exits with its code. `demo-seed.ts` dates from the
 * wall clock (L21), so `CELLAR_FIXTURE_TODAY` does not reach it.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "demo",
  line: "the demo dataset: four accounts, cellars, ratings, a year of logs, tier lists, recipes",
  users: [
    { key: "me", email: "test@test.com" },
    { key: "test2", email: "test2@test.com" },
    { key: "maya", email: "maya.chen@demo.test" },
    { key: "omar", email: "omar.haddad@demo.test" },
  ],
} as const satisfies StageInfo;

const SEED = fileURLToPath(new URL("../../demo-seed.ts", import.meta.url));

async function main(): Promise<void> {
  const code = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, [SEED, ...process.argv.slice(2)], {
      stdio: "inherit",
      env: process.env,
    });
    child.on("error", reject);
    child.on("exit", (c) => resolve(c ?? 1));
  });
  process.exitCode = code;
}

if (import.meta.main) await main();

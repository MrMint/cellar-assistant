/**
 * Every fixture applies twice to the same cast (boards-cast plan, S3 and L22).
 *
 * Runs only under CELLAR_FIXTURE_LIVE_TEST=1: it RESETS THIS WORKTREE'S DATABASE (twice per
 * fixture, with --rebuild so no snapshot stands in for a real apply). Needs this worktree's stack
 * up (`bun run dev:bootstrap`). CELLAR_FIXTURE_LIVE_ONLY=a,b narrows it to some fixtures.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { type Cast, castByName } from "./export-cast.ts";
import { FIXTURES } from "./registry.ts";

const LIVE = process.env.CELLAR_FIXTURE_LIVE_TEST === "1";
const ONLY = (process.env.CELLAR_FIXTURE_LIVE_ONLY ?? "")
  .split(",")
  .filter((s) => s !== "");
const STACK_SH = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../scripts/stack/stack.sh",
);

const out = LIVE ? mkdtempSync(join(tmpdir(), "s3-fixture-cast-")) : "";
afterAll(() => {
  if (out !== "") rmSync(out, { recursive: true, force: true });
});

function apply(name: string, castPath: string): Cast {
  const res = spawnSync(
    STACK_SH,
    ["fixture", name, "--rebuild", "--export-cast", castPath],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  expect(res.status, `dev:fixture ${name} exited ${res.status}`).toBe(0);
  return JSON.parse(readFileSync(castPath, "utf8")) as Cast;
}

describe.skipIf(!LIVE)(
  "dev:fixture applies each fixture to the same cast",
  () => {
    for (const f of FIXTURES) {
      if (ONLY.length > 0 && !ONLY.includes(f.name)) continue;
      it(
        f.name,
        () => {
          const a = apply(f.name, join(out, `${f.name}-1.json`));
          const b = apply(f.name, join(out, `${f.name}-2.json`));
          expect(a.fixture).toBe(f.name);
          expect(castByName(b)).toEqual(castByName(a));
        },
        60 * 60_000,
      );
    }
  },
);

/**
 * The named fixtures `bun run dev:fixture <name>` applies (boards-cast plan, S3 and L16).
 *
 * A fixture is `dev:seed` (always, run by `stack.sh fixture` itself), then its base fixture's runs,
 * then its own. Each run is a stage, `stages/<stage>.ts`, spawned as a child process. Stages are
 * named here as strings and their `StageInfo` is read by importing the stage module on demand, so
 * this file loads without any stage present.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type Fixture,
  type FixtureUser,
  type Run,
  SEED_USERS,
  type StageInfo,
} from "./types.ts";

export const FIXTURES: readonly Fixture[] = [
  {
    name: "first-run",
    line: "dev:seed alone: test and test2, each with a starter cellar and nothing else",
    runs: [],
  },
  {
    name: "demo",
    line: "exactly what dev:seed:demo makes today",
    base: "first-run",
    runs: [{ stage: "demo" }],
  },
  {
    name: "full",
    line: "demo plus scale: a year of collecting on the main account, friends' activity",
    base: "demo",
    runs: [{ stage: "scale" }],
  },
  {
    name: "empty-cellar",
    line: "full plus one named empty cellar",
    base: "full",
    runs: [{ stage: "empty-cellar" }],
  },
  {
    name: "drafts-waiting",
    line: "first-run plus saved drafts and one item that needs details",
    base: "first-run",
    runs: [{ stage: "drafts" }],
  },
];

export const STAGES_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  "stages",
);

export function findFixture(
  name: string,
  fixtures: readonly Fixture[] = FIXTURES,
): Fixture {
  const f = fixtures.find((x) => x.name === name);
  if (f === undefined) {
    throw new Error(
      `no fixture named "${name}". Known: ${fixtures.map((x) => x.name).join(", ")}`,
    );
  }
  return f;
}

/** Every run of `name`, its bases' first, in order. Refuses a cycle. */
export function resolveRuns(
  name: string,
  fixtures: readonly Fixture[] = FIXTURES,
): readonly Run[] {
  const chain: Fixture[] = [];
  const seen: string[] = [];
  let at: string | undefined = name;
  while (at !== undefined) {
    if (seen.includes(at)) {
      throw new Error(`fixture base cycle: ${[...seen, at].join(" -> ")}`);
    }
    seen.push(at);
    const f = findFixture(at, fixtures);
    chain.unshift(f);
    at = f.base;
  }
  return chain.flatMap((f) => f.runs);
}

export function stagePath(
  stage: string,
  stagesDir: string = STAGES_DIR,
): string {
  return join(stagesDir, `${stage}.ts`);
}

/** Problems with the registry: duplicate names, unknown bases, cycles, stages with no file. */
export function validate(
  fixtures: readonly Fixture[] = FIXTURES,
  stagesDir: string = STAGES_DIR,
): string[] {
  const problems: string[] = [];
  const names = new Set<string>();
  for (const f of fixtures) {
    if (names.has(f.name)) problems.push(`duplicate fixture name "${f.name}"`);
    names.add(f.name);
  }
  for (const f of fixtures) {
    try {
      for (const r of resolveRuns(f.name, fixtures)) {
        const path = stagePath(r.stage, stagesDir);
        if (!existsSync(path)) {
          problems.push(`${f.name}: stage "${r.stage}" has no file ${path}`);
        }
      }
    } catch (e) {
      problems.push(`${f.name}: ${(e as Error).message}`);
    }
  }
  return problems;
}

/** Import a stage's `stage` export. Its main guard keeps the import from running it. */
export async function loadStageInfo(
  stage: string,
  stagesDir: string = STAGES_DIR,
): Promise<StageInfo> {
  const mod = (await import(stagePath(stage, stagesDir))) as {
    stage?: StageInfo;
  };
  if (mod.stage === undefined) {
    throw new Error(`stages/${stage}.ts exports no \`stage\``);
  }
  return mod.stage;
}

/** The users a fixture has: dev:seed's two, then each stage's; the first of a key wins. */
export async function fixtureUsers(
  name: string,
  fixtures: readonly Fixture[] = FIXTURES,
  stagesDir: string = STAGES_DIR,
): Promise<FixtureUser[]> {
  const byKey = new Map<string, FixtureUser>();
  for (const u of SEED_USERS) byKey.set(u.key, u);
  for (const r of resolveRuns(name, fixtures)) {
    for (const u of (await loadStageInfo(r.stage, stagesDir)).users) {
      if (!byKey.has(u.key)) byKey.set(u.key, u);
    }
  }
  return [...byKey.values()];
}

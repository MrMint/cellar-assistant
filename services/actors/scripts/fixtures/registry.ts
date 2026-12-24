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
    line: "dev:seed alone: the test and test2 accounts, each with its starter cellar",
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
    line: "demo plus scale, recast and flavour: a year of collecting on the main account, friends' activity, the recast boards' edge states, the boards' photos, descriptions and To finish rows, and flavour profiles",
    base: "demo",
    runs: [{ stage: "scale" }, { stage: "recast" }, { stage: "flavour" }],
  },
  {
    name: "empty-cellar",
    line: "full plus one named empty cellar",
    base: "full",
    runs: [{ stage: "empty-cellar" }],
  },
  {
    name: "home-no-friends",
    line: "full with no friends and no friend request: Home's “No friends” state (A37)",
    base: "full",
    runs: [{ stage: "recast", args: ["--only", "unfriend"] }],
  },
  {
    name: "ridge-open",
    line: "full with one Ridge bottle opened on the fixture day, 100% left: the pour steps",
    base: "full",
    runs: [{ stage: "recast", args: ["--only", "ridge-open"] }],
  },
  {
    name: "ridge-guess",
    line: "full with the label read's unconfirmed guess on Ridge's variety: the check card",
    base: "full",
    runs: [{ stage: "recast", args: ["--only", "ridge-guess"] }],
  },
  {
    name: "ridge-sealed",
    line: "full with no Ridge bottle open (as full leaves it), so Ridge offers Open one",
    base: "full",
    runs: [{ stage: "recast", args: ["--only", "ridge-sealed"] }],
  },
  {
    name: "ridge-empty",
    line: "full with one Ridge bottle open at 0%: the bottle block asks Finished it?",
    base: "full",
    runs: [{ stage: "recast", args: ["--only", "ridge-empty"] }],
  },
  {
    name: "recipe-draft",
    line: "full with the Espresso Martini an unreviewed AI draft: its page's draft state",
    base: "full",
    runs: [{ stage: "recast", args: ["--only", "recipe-draft"] }],
  },
  {
    name: "recipe-private",
    line: "full with the Espresso Martini private: its Share sheet's private state",
    base: "full",
    runs: [{ stage: "recast", args: ["--only", "recipe-private"] }],
  },
  {
    name: "friends-quiet",
    line: "first-run with test and test2 friends and nothing logged: an empty friends feed (A39)",
    base: "first-run",
    runs: [{ stage: "recast", args: ["--only", "befriend"] }],
  },
  {
    name: "drafts-waiting",
    line: "first-run plus saved drafts and one item that needs details",
    base: "first-run",
    runs: [{ stage: "drafts" }],
  },
  {
    name: "two-cellars-empty",
    line: "first-run with two cellars and no bottle in either: All bottles' empty state",
    base: "first-run",
    runs: [
      { stage: "empty-cellar", args: ["--name", "Home Cellar"] },
      { stage: "empty-cellar", args: ["--name", "Lake House Fridge"] },
    ],
  },
  {
    name: "to-finish-many",
    line: "first-run with 240 drafts in To finish, 171 of them ready (402 bottles)",
    base: "first-run",
    runs: [{ stage: "many-drafts" }],
  },
  {
    name: "to-finish-none-ready",
    line: "to-finish-many without its 171 ready drafts: To finish with nothing to add at once",
    base: "first-run",
    runs: [{ stage: "many-drafts", args: ["--unready-only"] }],
  },
  {
    name: "import-many",
    line: "first-run with the catalog, bottles and drafts the 200-row import file meets",
    base: "first-run",
    runs: [{ stage: "many-import" }],
  },
  {
    name: "batch-running",
    line: "to-finish-many with Add all part way: 311 of 402 bottles in, and it stays there",
    base: "to-finish-many",
    runs: [{ stage: "batch", args: ["--running"] }],
  },
  {
    name: "batch-stopped",
    line: "to-finish-many with Add all stopped at 248 of 402 bottles",
    base: "to-finish-many",
    runs: [{ stage: "batch", args: ["--stopped"] }],
  },
  {
    name: "batch-part-failed",
    line: "to-finish-many with Add all over, 55 of its 402 bottles not in",
    base: "to-finish-many",
    runs: [{ stage: "batch", args: ["--part-failed"] }],
  },
  {
    name: "batch-done",
    line: "to-finish-many with all 402 bottles added, four of them poured since",
    base: "to-finish-many",
    runs: [{ stage: "batch", args: ["--poured"] }],
  },
  {
    name: "batch-import-part",
    line: "import-many with the file's import over, 107 of its 321 bottles not in",
    base: "import-many",
    runs: [{ stage: "batch", args: ["--import", "--part-failed"] }],
  },
  {
    name: "cellars-at-places",
    line: "full with Lake House Fridge at a place of its own and Home Cellar beside a bar of test's",
    base: "full",
    runs: [{ stage: "where" }],
  },
  {
    name: "tonight-skips",
    line: "cellars-at-places with all but two drinks at Lake House Fridge put away for the night",
    base: "cellars-at-places",
    runs: [{ stage: "tonight", args: ["--left", "2"] }],
  },
  {
    name: "tonight-one",
    line: "cellars-at-places with one drink left for tonight at Lake House Fridge",
    base: "cellars-at-places",
    runs: [{ stage: "tonight", args: ["--left", "1"] }],
  },
  {
    name: "tonight-all-skipped",
    line: "cellars-at-places with every drink in every cellar put away for the night",
    base: "cellars-at-places",
    runs: [{ stage: "tonight", args: ["--left", "0"] }],
  },
  {
    name: "tonight-nothing",
    line: "first-run with four sealed, unrated spirits: Drink tonight has no reason to open one",
    base: "first-run",
    runs: [{ stage: "tonight", args: ["--nothing"] }],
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

/**
 * The users a fixture has, one per email: dev:seed's two, then each stage's. A stage that names
 * a seed account under another key (demo's `me` is `test@test.com`) renames it, keeping its place,
 * because the stage's key is the one its boards use. Otherwise the first of a key wins.
 */
export async function fixtureUsers(
  name: string,
  fixtures: readonly Fixture[] = FIXTURES,
  stagesDir: string = STAGES_DIR,
): Promise<FixtureUser[]> {
  const users: FixtureUser[] = [...SEED_USERS];
  for (const r of resolveRuns(name, fixtures)) {
    const info = await loadStageInfo(r.stage, stagesDir);
    for (const u of info.usersFor?.(r.args ?? []) ?? info.users) {
      const sameEmail = users.findIndex((x) => x.email === u.email);
      if (sameEmail >= 0) {
        const taken = users.some((x, i) => i !== sameEmail && x.key === u.key);
        if (!taken) users[sameEmail] = { key: u.key, email: u.email };
      } else if (!users.some((x) => x.key === u.key)) {
        users.push({ key: u.key, email: u.email });
      }
    }
  }
  return users;
}

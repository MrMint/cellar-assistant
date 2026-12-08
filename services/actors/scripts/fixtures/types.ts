/**
 * Named fixture states: the contract between the fixture runner (S3: registry, `dev:fixture`,
 * snapshots, `--export-cast`) and the stages (S4: `stages/*.ts`). Owned by the build lead
 * (boards-cast plan, MC-fixture and MC-stage); a change is a ruling.
 *
 * A fixture resets this worktree's database, runs `dev:seed`, then its base fixture's runs, then
 * its own runs, each stage as a child process (`node stages/<stage>.ts [args]`).
 *
 * A STAGE is `stages/<name>.ts`. It
 *   - exports `stage` (a `StageInfo`), and nothing it exports does I/O when imported;
 *   - does its work only when run as a script, under a main guard:
 *       if (import.meta.main) await main();
 *     so the registry can import its `stage` without seeding anything (importing a script that
 *     ends in a bare `await main()` would write to whatever database the environment names);
 *   - reads its targets from `lib/api.ts`'s `env()`: the same variables `dev:seed:demo` gets
 *     (DATABASE_URL, BETTER_AUTH_URL, GRAPHQL_API_URL, AUTH_TRUSTED_ORIGIN) plus
 *     CELLAR_FIXTURE_TODAY;
 *   - writes through the GraphQL API as the owning user, with direct SQL only where the API has no
 *     write (each listed, with why, in the stage's header);
 *   - exits non-zero on any failed write.
 *
 * `stages/demo.ts` is the wrapper that spawns `../demo-seed.ts` unchanged (that file is
 * nobody's to edit in this build).
 */

/** A person a stage creates or relies on. Password is demo-seed-data's `PASSWORD`. */
export interface FixtureUser {
  /** Stable key: `me`, `test`, `test2`, or a demo/scale key. */
  readonly key: string;
  readonly email: string;
}

/** What a stage says about itself, importable without running it. */
export interface StageInfo {
  readonly name: string;
  /** One line for `dev:fixture --list`. */
  readonly line: string;
  /** The users this stage creates or signs in as. */
  readonly users: readonly FixtureUser[];
  /**
   * The users one run with these flags creates or signs in as, when that is fewer than `users`
   * (an `--only` mode that makes no one). Absent: `users`.
   */
  readonly usersFor?: (args: readonly string[]) => readonly FixtureUser[];
}

/** One stage run, with its flags. */
export interface Run {
  /** A file stem under `stages/`. */
  readonly stage: string;
  readonly args?: readonly string[];
}

export interface Fixture {
  readonly name: string;
  /** One line for `dev:fixture --list`. */
  readonly line: string;
  /** Another fixture whose runs go first. */
  readonly base?: string;
  readonly runs: readonly Run[];
}

/** The two accounts `dev:seed` makes; every fixture has them. */
export const SEED_USERS: readonly FixtureUser[] = [
  { key: "test", email: "test@test.com" },
  { key: "test2", email: "test2@test.com" },
];

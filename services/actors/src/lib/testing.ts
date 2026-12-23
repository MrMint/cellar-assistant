/**
 * The in-memory actor harness (A4).
 *
 * Actors are plain classes. Everything Dapr adds — placement, activation,
 * turn-based concurrency, the HTTP dispatch — is *hosting*, not behaviour, so
 * domain logic can be driven by constructing the class and calling the method.
 * No sidecar, no `docker compose up dapr`, no HTTP.
 *
 * What is **not** faked is Postgres. §1.3 makes the database the only truth, so
 * a test against a stub database tests nothing. Every test here runs against
 * the real schema, inside a transaction that is always rolled back.
 *
 * ## Getting the database
 *
 * The suite owns its database. `vitest.config.ts` runs
 * `packages/db/baseline/test-db.sh` before any test file loads; that builds
 * `cellar_test_template` the way a development database is built (the
 * checked-in baseline, every migration, then the ten reference tables from `scripts/reference-data.json`) and recreates
 * `cellar_test` from it as a template clone. `ACTORS_TEST_DATABASE_URL` defaults
 * to that database.
 *
 * It used to default to `cellar`, the development database, and that was the
 * bug: rolling every test back isolates the tests from *each other*, but a row
 * another process **commits** is visible inside a test's transaction. Three
 * separate rounds of false failures came from it, and the assertions that broke
 * are the ones that cannot be scoped — `ReferenceDataActor`'s ordering test
 * deletes the whole `wine_style` table to prove Postgres does the ordering, and
 * `RankingsActor` asserts exact aggregate counts. A red suite everyone assumes
 * is contamination is how a real regression ships unnoticed.
 *
 * `drizzle-kit migrate` **cannot** replay the introspected baseline — its SQL
 * sits inside a `/* … *\/` block and the runner splits on the statement
 * breakpoint before stripping comments, handing Postgres an unterminated
 * comment (see `packages/db/README.md`). The transform is the only build.
 *
 * ```bash
 * bun run stack:up                         # postgres on 5433
 * packages/db/baseline/test-db.sh         # what vitest runs for you
 * packages/db/baseline/test-db.sh --rebuild   # after a schema change
 * ```
 *
 * ## A test file with a database of its own
 *
 * Test files run in parallel, and a rolled-back transaction still holds its
 * locks until it ends. In one database, files waited on each other:
 * `updated-at-triggers.test.ts` locks 32 tables ACCESS EXCLUSIVE in turn, and a
 * map-index test rebuilds, swaps and stamps `map_index_state` inside one
 * transaction, so its row lock and its advisory lock outlive the short
 * transactions production takes them in. The waits passed the 5 s test
 * timeout, and two such files could deadlock.
 *
 * Your file needs its own database when a test in it locks or alters a whole
 * table, builds the map index or writes `map_index_state`, or asserts on rows
 * it did not seed itself. Then add a tag to {@link OWN_DATABASES} and ask for
 * it: `resolveTestDatabase({ own: "<tag>" })`. Every other file shares the
 * run's.
 *
 * Do not ask for one otherwise. A clone is some 850 files that Postgres must
 * fsync at its next checkpoint, and every DROP DATABASE on the server waits
 * for that. A clone per worker tripled the files synced per run, in an hour
 * whose slowest checkpoint took 40 s.
 *
 * The clones are made before any test starts, from the run's own database.
 * Copying the shared template later in the run took whatever schema another
 * worktree had rebuilt it with by then.
 *
 * They go with the run's database when it ends. A killed run leaves them,
 * and `test-db.sh` clears them on a later build, once they are two hours old.
 *
 * ## Writing an actor test
 *
 * ```ts
 * const { skip } = await resolveTestDatabase();
 *
 * describe.skipIf(skip)("CellarActor", () => {
 *   afterAll(closeTestDb);
 *
 *   it("hides a PRIVATE cellar from a stranger", async () => {
 *     await withTestDb(async (db) => {
 *       const owner = await seedUser(db);
 *       const id = await seedCellar(db, { createdById: owner, privacy: "PRIVATE" });
 *       const actor = await activate(createActor(CellarActor, id, db));
 *       await expect(actor.get(userCtx(stranger, "r"))).rejects.toThrow(NotFoundError);
 *     });
 *   });
 * });
 * ```
 */
import { randomBytes } from "node:crypto";
import type { Ctx } from "@cellar-assistant/contracts";
import { ActorError } from "@cellar-assistant/contracts";
import type { Db } from "@cellar-assistant/db";
import { createDb, outbox } from "@cellar-assistant/db";
import { sql } from "@cellar-assistant/db/orm";
import { ActorId, DaprClient } from "@dapr/dapr";
import { Client } from "pg";
import { deliveryArgs } from "../actors/outbox-actor.ts";
import type { ActorBase } from "./actor-base.ts";
import type { DbOrTx } from "./db.ts";
import { isCanonicalUuid } from "./delivery.ts";
import { derivedUuid } from "./derived-uuid.ts";

/**
 * The stack's Postgres (`infra/docker-compose.yml`), holding the baseline.
 *
 * The database name is deliberately **not** `cellar`: see the header. A URL
 * whose database name starts with `cellar_test` is one the test run owns and
 * `test-db.sh` will drop and recreate; any other name is assumed to be built and
 * managed by whoever set the variable, and is left alone.
 */
export const testDatabaseUrl = (): string =>
  process.env.ACTORS_TEST_DATABASE_URL ??
  "postgres://cellar:cellar@localhost:5433/cellar_test";

/** The database name in `url`, or `undefined` if it names none. */
export const testDatabaseName = (
  url = testDatabaseUrl(),
): string | undefined => {
  const name = new URL(url).pathname.replace(/^\//, "");
  return name === "" ? undefined : name;
};

/**
 * `url`'s database name with `_<tag>` before the run suffix, inside Postgres'
 * 63-byte limit. The suffix stays last because `test-db.sh` finds a run's
 * databases, to drop or reap them, by how their names end.
 */
export const taggedDatabaseName = (
  runDatabase: string,
  suffix: string,
  tag: string,
): string => {
  const tail = `_${tag}${suffix}`;
  const base = runDatabase.endsWith(suffix)
    ? runDatabase.slice(0, runDatabase.length - suffix.length)
    : runDatabase;
  return `${base.slice(0, 63 - tail.length)}${tail}`;
};

/** One statement from the server's `postgres` database, with no time limit. */
const onServer = async <T>(fn: (client: Client) => Promise<T>): Promise<T> => {
  const url = new URL(testDatabaseUrl());
  url.pathname = "/postgres";
  const client = new Client({ connectionString: url.toString() });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
};

/** The databases a run makes for the files that need their own (the header). */
export const OWN_DATABASES = [
  "map_index",
  "map_index_actor",
  // The one map-index test that commits.
  "map_swap",
  "map_tiles",
  "triggers",
] as const;
export type OwnDatabase = (typeof OWN_DATABASES)[number];

/**
 * The URL of this run's `own` database, or `undefined` when the run built none
 * because `ACTORS_TEST_DATABASE_URL` names one somebody else manages.
 */
export const ownDatabaseUrl = (own: OwnDatabase): string | undefined => {
  const runUrl = process.env.ACTORS_TEST_RUN_DATABASE_URL;
  const suffix = process.env.ACTORS_TEST_RUN_SUFFIX;
  if (runUrl === undefined || suffix === undefined) return undefined;
  const url = new URL(runUrl);
  const runDatabase = testDatabaseName(runUrl) ?? "";
  url.pathname = `/${taggedDatabaseName(runDatabase, suffix, own)}`;
  return url.toString();
};

/**
 * Clone the run's database once per {@link OWN_DATABASES}. Called by
 * `test-db-setup.ts` before any test connects: Postgres refuses to copy a
 * database that has connections.
 */
export const createOwnDatabases = (): Promise<void> =>
  onServer(async (client) => {
    const source = testDatabaseName(process.env.ACTORS_TEST_RUN_DATABASE_URL);
    for (const own of OWN_DATABASES) {
      const url = ownDatabaseUrl(own);
      if (url === undefined || source === undefined) return;
      await client.query(
        `create database "${testDatabaseName(url)}" template "${source}"`,
      );
    }
  });

/**
 * The setting {@link stampByTheClock} turns on, for one transaction, in the
 * function every `updated_at` trigger calls.
 */
const STAMP_SETTING = "cellar_test.stamp_by_the_clock";

const STAMP_FUNCTION = `
  create or replace function public.set_current_timestamp_updated_at()
  returns trigger language plpgsql as $$
  begin
    new.updated_at = case
      when current_setting('${STAMP_SETTING}', true) = 'on'
        then clock_timestamp()
      else now()
    end;
    return new;
  end $$`;

/**
 * Teach the run's database {@link stampByTheClock}. Called once by
 * `test-db-setup.ts`, after the files with a database of their own got theirs:
 * `updated-at-triggers.test.ts` tests the function as production has it.
 */
export const installStampByTheClock = async (): Promise<void> => {
  const client = new Client({ connectionString: testDatabaseUrl() });
  await client.connect();
  try {
    await client.query(STAMP_FUNCTION);
  } finally {
    await client.end();
  }
};

/**
 * For the rest of `db`'s transaction, the `updated_at` triggers read the clock.
 *
 * `now()` is one instant for a whole transaction, which a test is; in
 * production each actor's write has its own. A test that needs a stamp to move
 * with every write, as it does there, calls this first.
 *
 * It takes no lock. Replacing the function inside a test's transaction does,
 * until the rollback, so two files that did so ran one behind the other and
 * passed the 5 s test timeout.
 */
export const stampByTheClock = async (db: DbOrTx): Promise<void> => {
  // A database somebody else manages never got the function above.
  if (process.env.ACTORS_TEST_RUN_DATABASE_URL === undefined) {
    await db.execute(sql.raw(STAMP_FUNCTION));
  }
  await db.execute(sql`select set_config(${STAMP_SETTING}, 'on', true)`);
};

let db: Db | undefined;

/** The shared pool. One per test file; close it in `afterAll`. */
export const testDb = (): Db => {
  db ??= createDb(testDatabaseUrl());
  return db;
};

export const closeTestDb = async (): Promise<void> => {
  if (db === undefined) return;
  const client = db.$client;
  db = undefined;
  await client.end();
};

const SETUP = [
  "  bun run stack:up",
  "  packages/db/baseline/test-db.sh",
  "",
  "`drizzle-kit migrate` cannot replay the introspected baseline; the",
  "transform is how a development database is built (packages/db/README.md).",
  "vitest.config.ts runs test-db.sh for you, so reaching this message usually",
  "means Docker or the compose stack is down. Set ACTORS_TEST_DATABASE_URL to",
  "point somewhere else if you meant to.",
].join("\n");

/**
 * Decide, once per test file, whether the database is usable.
 *
 * Unreachable or unbuilt is **always a failure**: a silently skipped
 * suite is how a test stops being evidence, and a green check that ran fewer
 * tests than it claims is worse than no check at all. There used to be an
 * `ACTORS_TEST_DB_OPTIONAL=1` escape hatch that turned this into a skip —
 * CI set it because it could not build the database yet, which hid 589
 * database-backed tests behind a passing suite (X4). CI now builds a real
 * database (see `.github/workflows/stack-ci.yaml` and
 * `packages/db/baseline/schema.sql`), so there is no
 * longer a legitimate reason for this to skip anywhere: the return type keeps
 * the `{ skip, reason }` shape the 47 call sites already destructure, but
 * `skip` is now always `false` when this resolves at all — it never resolves
 * `true`.
 */
export const resolveTestDatabase = async (
  options: {
    /** The database this file has to itself (see the header). */
    readonly own?: OwnDatabase;
  } = {},
): Promise<{
  skip: boolean;
  reason: string | null;
}> => {
  let reason: string | null = null;
  try {
    if (options.own !== undefined) {
      const url = ownDatabaseUrl(options.own);
      // Each test file runs in a process of its own, so this moves only it.
      if (url !== undefined) process.env.ACTORS_TEST_DATABASE_URL = url;
    }
    const probe = createDb(testDatabaseUrl());
    try {
      await probe.execute(sql`select 1 from public.cellars limit 0`);
    } finally {
      await probe.$client.end();
    }
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  }

  if (reason === null) return { skip: false, reason: null };

  throw new Error(
    `No built test database at ${testDatabaseUrl()}: ${reason}\n\n${SETUP}`,
  );
};

/**
 * Run `fn` inside a transaction that is **always** rolled back.
 *
 * This is the isolation between tests: no truncation, no per-test database, no
 * ordering constraints between test files. The handle `fn` receives is a
 * transaction, and an actor given it opens savepoints rather than real
 * transactions — so `ActorBase.tx()` behaves identically and commits nothing.
 */
export const withTestDb = async <T>(
  fn: (db: DbOrTx) => Promise<T>,
): Promise<T> => {
  const rollback = new Error("harness rollback");
  let result: T | undefined;
  let captured = false;
  try {
    await testDb().transaction(async (tx) => {
      result = await fn(tx);
      captured = true;
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  if (!captured) throw new Error("withTestDb: callback did not complete");
  return result as T;
};

/**
 * Construct an actor as a plain class.
 *
 * The `DaprClient` opens no connection when constructed, and nothing in an
 * actor built on `ActorBase` reaches the sidecar: the state manager is
 * forbidden (§1.3) and cross-actor calls go through the outbox (§8.5). If a
 * test ever hangs here, an actor is calling the sidecar and that is the bug.
 */
export const createActor = <TActor extends ActorBase>(
  Actor: new (client: DaprClient, id: ActorId, db: DbOrTx) => TActor,
  id: string,
  actorDb: DbOrTx,
): TActor =>
  new Actor(
    new DaprClient({ daprHost: "127.0.0.1", daprPort: "3502" }),
    new ActorId(id),
    actorDb,
  );

/** Run the activation hook, as Dapr would before the first method call. */
export const activate = async <TActor extends ActorBase>(
  actor: TActor,
): Promise<TActor> => {
  await actor.onActivate();
  return actor;
};

/* -------------------------------------------------------------------------- */
/* Concealment                                                                 */
/* -------------------------------------------------------------------------- */

/** What a caller is told when refused: the wire envelope's two fields. */
export type Refusal = { readonly code: string; readonly message: string };

/**
 * The `{ code, message }` `call` is refused with, every occurrence of `id`
 * replaced by `<id>` — so a refusal about a real row and one about an id that
 * names nothing can be compared byte for byte, which is the only comparison
 * that proves neither is an existence oracle (`services/api` hands the
 * message to the client verbatim). Throws if `call` resolves, or rejects with
 * anything but a typed `ActorError`.
 */
export const refusalOf = async (
  call: () => Promise<unknown>,
  id: string,
): Promise<Refusal> => {
  try {
    await call();
  } catch (error) {
    if (!(error instanceof ActorError)) throw error;
    return { code: error.code, message: error.message.replaceAll(id, "<id>") };
  }
  throw new Error("expected a refusal; the call resolved");
};

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * This test file's own mark. The time and a counter are not enough: two files
 * seeding in the same millisecond made the same email, and the second waited
 * for the first's transaction, or failed on the unique key if that committed.
 */
const FILE_MARK = randomBytes(4).toString("hex");

let seq = 0;
const unique = (): string => {
  seq += 1;
  return `${Date.now().toString(36)}-${FILE_MARK}-${seq}`;
};

/**
 * A user row, for the 31 application tables with a foreign key to the identity
 * table.
 *
 * That table is better-auth's `user` — one identity row, in this database,
 * written here by the harness the same way better-auth writes it. Callers
 * never name the table, so a change to it changes this helper and
 * nothing that calls it.
 *
 * No `account` row is created. Nothing an actor does looks at credentials —
 * sign-in is `services/actors/src/auth`'s, and it has its own scratch databases.
 */
export const seedUser = async (
  tx: DbOrTx,
  overrides: { id?: string; displayName?: string; email?: string } = {},
): Promise<string> => {
  const suffix = unique();
  const displayName = overrides.displayName ?? `Test ${suffix}`;
  const email = overrides.email ?? `test-${suffix}@example.test`;
  const rows = await tx.execute<{ id: string }>(sql`
    insert into "user" (id, name, email, locale)
    values (
      coalesce(${overrides.id ?? null}::uuid, gen_random_uuid()),
      ${displayName}, ${email}, 'en'
    )
    returning id
  `);
  const id = rows.rows[0]?.id;
  if (id === undefined) throw new Error("seedUser: no id returned");
  return id;
};

/* -------------------------------------------------------------------------- */
/* Deliveries                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * The ctx `OutboxActor` delivers row `outboxId` with on the attempt after
 * `attempts` failures — built by the drainer's own `deliveryArgs`, so a test
 * standing in for the outbox hands its target exactly what production would.
 * `outboxId` must be a canonical uuid (`isWellFormedDelivery`), and need not
 * name a real row unless the code under test reads it.
 */
export const deliveryCtx = (outboxId: string, attempts = 0): Ctx =>
  deliveryArgs({ id: outboxId, attempts, payload: undefined })[0];

/**
 * {@link deliveryCtx} for a test that names its delivery with a label
 * (`"row-1"`, `"b0"`) rather than a uuid: the same label is the same
 * delivery, so a redelivery is `testDelivery("row-1")` twice. A label that is
 * already a canonical uuid is used as the row id unchanged.
 */
export const testDelivery = (label: string, attempts = 0): Ctx =>
  deliveryCtx(
    isCanonicalUuid(label) ? label : derivedUuid("test-outbox-row", label),
    attempts,
  );

/**
 * `ctx` — a user's, an admin's, an anonymous request's — **claiming** to be
 * delivery `outboxId`: the old `x-request-id: outbox:<uuid>` spoof, restated
 * for the field that replaced the prefix. The wire boundary refuses this shape
 * (`isWellFormedCtx`); a test uses it to prove the in-process readers
 * (`deliveryOf`, `causedByOf`) refuse it too.
 */
export const claimingDelivery = (ctx: Ctx, outboxId: string): Ctx => {
  const claimed = deliveryCtx(outboxId);
  return {
    ...ctx,
    ...(claimed.delivery === undefined ? {} : { delivery: claimed.delivery }),
    causedBy: outboxId,
  };
};

/**
 * Writes an `outbox` row for **any** pair, declared or not, with none of
 * `enqueueOutbox`'s typing — for tests of the drainer's own refusals, of
 * probes and of compensations, which the typed handles in
 * `./outbox-targets.ts` (correctly) cannot name. Test-only: the writers scan
 * and the outbox allow-list scan both skip `*testing.ts`, and a production
 * module that imported this would be importing the test harness.
 */
export const insertOutboxRowForTest = async (
  db: DbOrTx,
  row: {
    readonly targetActor: string;
    readonly targetId: string;
    readonly method: string;
    readonly payload?: unknown;
    readonly delayMs?: number;
  },
): Promise<string> => {
  const [inserted] = await db
    .insert(outbox)
    .values({
      targetActor: row.targetActor,
      targetId: row.targetId,
      method: row.method,
      payload: row.payload ?? {},
      runAfter:
        row.delayMs === undefined
          ? sql`now()`
          : sql`now() + make_interval(secs => ${row.delayMs / 1000}::double precision)`,
    })
    .returning({ id: outbox.id });
  if (inserted === undefined) throw new Error("insertOutboxRowForTest: no row");
  return inserted.id;
};

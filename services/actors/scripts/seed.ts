/**
 * `bun run db:seed` — A9. Reference data and the two test accounts.
 *
 *   DATABASE_URL=postgres://cellar:cellar@localhost:5433/cellar \
 *   BETTER_AUTH_URL=http://localhost:3002 \
 *   node scripts/seed.ts
 *
 * Two things, in order:
 *
 *   1. **Reference data** — inserts the ten §4 reference tables
 *      (`ReferenceDataActor`'s ten kinds) from `./reference-data.json`.
 *   2. **The two test accounts** — `test@test.com` / `test2@test.com`,
 *      password `123456789`, created through better-auth's `/api/auth/*`
 *      HTTP API on the running `actors` service, so their password hashes are
 *      native scrypt (`src/auth/auth.ts`) rather than a bcrypt string pasted
 *      into `account.password` by this script. This is why step 2 needs the
 *      `actors` container up (`bun run stack:up`) and step 1 does not — it talks
 *      to Postgres directly.
 *
 * Both steps are idempotent: reference rows insert `ON CONFLICT (value) DO
 * NOTHING`, and a sign-up for an email that already exists is treated as
 * "already seeded", not an error. Re-running this script is always safe.
 *
 * ## Where the reference data comes from
 *
 * `reference-data.json` is a point-in-time export of the ten reference tables
 * (`SELECT value, comment FROM <table> ORDER BY value`: 197 countries, 55 wine
 * varieties, …), captured once. The baseline (`packages/db/baseline/schema.sql`)
 * is schema-only, so it carries the tables' *shape* but none of their *rows*;
 * this file is the one source of the rows. Edit it, not a database, to change
 * them.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  beerStyle,
  coffeeCultivar,
  country,
  createDb,
  sakeCategory,
  sakeRiceVariety,
  sakeType,
  spiritType,
  teaCategory,
  wineStyle,
  wineVariety,
} from "@cellar-assistant/db";
import { sql } from "@cellar-assistant/db/orm";
import { STAGE_CONNECT_TIMEOUT_MS } from "./fixtures/lib/db.ts";
import { pinId, waitForStarterCellars } from "./seed-accounts.ts";

const DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://cellar:cellar@localhost:5433/cellar";
const BETTER_AUTH_URL = process.env.BETTER_AUTH_URL ?? "http://localhost:3002";
const TEST_PASSWORD = "123456789";

/**
 * The two development accounts, with **fixed ids**.
 *
 * The ids are the ones these accounts have always had, so an imported
 * environment and a seeded one agree. They are pinned because things outside
 * this script name them: `packages/e2e/fixtures/accounts.ts` asserts on
 * `ACCOUNTS.secondary.id` in the friends flow. A random id per `db:seed` would make every such fixture
 * a coin toss.
 *
 * better-auth mints its own id on sign-up and there is no hook to seed one, so
 * `pinId` (`./seed-accounts.ts`) moves the row afterwards, and the starter
 * cellar sign-up queued for it — see its comment.
 */
const TEST_ACCOUNTS = [
  {
    email: "test@test.com",
    name: "Test",
    id: "760a436d-a0d5-491c-a45f-f63204ae9bc0",
  },
  {
    email: "test2@test.com",
    name: "Test Two",
    id: "eed52e56-6451-47c8-86b5-1f318f0d3a99",
  },
] as const;

type ReferenceKind =
  | "beer_style"
  | "coffee_cultivar"
  | "country"
  | "sake_category"
  | "sake_rice_variety"
  | "sake_type"
  | "spirit_type"
  | "tea_category"
  | "wine_style"
  | "wine_variety";

type ReferenceRow = { value: string; comment: string | null };

const REFERENCE_DATA_FILE = fileURLToPath(
  new URL("./reference-data.json", import.meta.url),
);

const loadReferenceData = (): Record<ReferenceKind, ReferenceRow[]> =>
  JSON.parse(readFileSync(REFERENCE_DATA_FILE, "utf8"));

/* -------------------------------------------------------------------------- */
/* Step 1 — reference data                                                    */
/* -------------------------------------------------------------------------- */

/**
 * One switch branch per table, matching `ReferenceDataActor`'s own
 * `selectRows` — see that file's comment for why this is a switch and not a
 * `Record<ReferenceKind, PgTable>` lookup (Drizzle's insert overloads cannot
 * resolve a single `.values()` call against a union table type).
 */
const insertReferenceRows = (
  db: ReturnType<typeof createDb>,
  kind: ReferenceKind,
  rows: ReferenceRow[],
): Promise<unknown> => {
  if (rows.length === 0) return Promise.resolve();
  switch (kind) {
    case "beer_style":
      return db.insert(beerStyle).values(rows).onConflictDoNothing();
    case "coffee_cultivar":
      return db.insert(coffeeCultivar).values(rows).onConflictDoNothing();
    case "country":
      return db.insert(country).values(rows).onConflictDoNothing();
    case "sake_category":
      return db.insert(sakeCategory).values(rows).onConflictDoNothing();
    case "sake_rice_variety":
      return db.insert(sakeRiceVariety).values(rows).onConflictDoNothing();
    case "sake_type":
      return db.insert(sakeType).values(rows).onConflictDoNothing();
    case "spirit_type":
      return db.insert(spiritType).values(rows).onConflictDoNothing();
    case "tea_category":
      return db.insert(teaCategory).values(rows).onConflictDoNothing();
    case "wine_style":
      return db.insert(wineStyle).values(rows).onConflictDoNothing();
    case "wine_variety":
      return db.insert(wineVariety).values(rows).onConflictDoNothing();
  }
};

/**
 * The seed's Postgres handle. It waits as long for a connection as the
 * fixture stages do (F-38, FI-15): `createDb`'s 5 s is the service pool's,
 * and `db:seed` runs right after the stack restarts, when a connect under
 * load took longer and the seed gave up.
 */
export const seedDb = (
  url: string = DATABASE_URL,
): ReturnType<typeof createDb> => {
  const db = createDb(url);
  // pg's Pool reads this at each connect; set before the first query.
  db.$client.options.connectionTimeoutMillis = STAGE_CONNECT_TIMEOUT_MS;
  return db;
};

const seedReferenceData = async (): Promise<void> => {
  const db = seedDb();
  try {
    const data = loadReferenceData();
    console.log("[seed] reference data:");
    for (const kind of Object.keys(data) as ReferenceKind[]) {
      const rows = data[kind];
      await insertReferenceRows(db, kind, rows);
      console.log(`  ${kind.padEnd(18)} ${rows.length} row(s)`);
    }
  } finally {
    await db.$client.end();
  }
};

/* -------------------------------------------------------------------------- */
/* Step 2 — test accounts, through better-auth's API                          */
/* -------------------------------------------------------------------------- */

/** Retries until the actors service answers, or gives up. A fresh
 * `docker compose up -d` can take a few seconds to become reachable. */
const waitForAuth = async (
  timeoutMs = 60_000,
  intervalMs = 1_000,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BETTER_AUTH_URL}/api/auth/jwks`);
      if (response.ok) return;
      lastError = new Error(`GET /api/auth/jwks -> ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  throw new Error(
    `[seed] ${BETTER_AUTH_URL} never became reachable: ${String(lastError)}\n` +
      "Is the actors service up? (`bun run stack:up`)",
  );
};

const looksLikeAlreadyExists = (body: string): boolean =>
  /already exists/i.test(body) || /ALREADY_EXISTS/.test(body);

/**
 * better-auth refuses a state-changing request with no `Origin` header
 * (`MISSING_OR_NULL_ORIGIN` — the CSRF check every browser request carries for
 * free) — a plain server-side `fetch` does not send one, so this script sends
 * the first configured trusted origin itself. Must match an entry in
 * `AUTH_TRUSTED_ORIGINS` (`src/auth/config.ts`); the compose default is
 * `http://localhost:3000`, the frontend's own origin.
 */
const TRUSTED_ORIGIN =
  process.env.AUTH_TRUSTED_ORIGIN ?? "http://localhost:3000";

const signUp = async (
  email: string,
  name: string,
): Promise<"created" | "already-exists"> => {
  const response = await fetch(`${BETTER_AUTH_URL}/api/auth/sign-up/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: TRUSTED_ORIGIN,
    },
    body: JSON.stringify({ email, password: TEST_PASSWORD, name }),
  });
  if (response.ok) return "created";

  const body = await response.text();
  if (looksLikeAlreadyExists(body)) return "already-exists";
  throw new Error(
    `[seed] sign-up for ${email} failed (${response.status}): ${body}`,
  );
};

/**
 * Give an existing account its fixture display name.
 *
 * `signUp` sets the name only when it *creates* the account; an account that
 * already existed keeps whatever it had. That used to be harmless, and it hid
 * a coincidence: the shared stack's two accounts were imported named
 * `test@test.com` / `test2@test.com`, and `packages/e2e`'s friends spec
 * searches for `ACCOUNTS.primary.displayName` ("Test"), which an email
 * happens to contain. The display-name backfill
 * (`packages/db/migrations/…_display_names_are_not_emails`) renames exactly
 * those rows to a neutral `member-…` handle, so a re-seed has to put the
 * fixture names back or the search finds nobody. `ACCOUNTS` in
 * `packages/e2e/fixtures/accounts.ts` is the other half of this contract.
 *
 * A no-op when the name is already right, which keeps re-running safe.
 */
const pinName = async (
  db: ReturnType<typeof createDb>,
  id: string,
  name: string,
): Promise<"renamed" | "already"> => {
  const result = await db.execute<never>(sql`
    update "user" set name = ${name}, updated_at = now()
     where id = ${id}::uuid and name is distinct from ${name}
  `);
  return (result.rowCount ?? 0) > 0 ? "renamed" : "already";
};

const seedTestAccounts = async (): Promise<void> => {
  await waitForAuth();
  console.log("[seed] test accounts:");
  const db = seedDb();
  try {
    const moved: string[] = [];
    for (const account of TEST_ACCOUNTS) {
      const outcome = await signUp(account.email, account.name);
      const pinned = await pinId(db, account.email, account.id);
      if (pinned === "pinned") moved.push(account.id);
      const named = await pinName(db, account.id, account.name);
      console.log(
        `  ${account.email.padEnd(20)} ${outcome}, id ${pinned} (${account.id}), name ${named} (${account.name})`,
      );
    }
    // A moved account's starter cellar was re-queued by `pinId`; wait for it,
    // so whatever runs next (a fixture stage) finds it.
    await waitForStarterCellars(db, moved);
    if (moved.length > 0)
      console.log(`  starter cellars made for ${moved.length} account(s)`);
  } finally {
    await db.$client.end();
  }
};

/* -------------------------------------------------------------------------- */

/**
 * `--reference-only` runs step 1 and stops.
 *
 * `packages/db/baseline/test-db.sh` seeds the test template this way: the
 * ten reference tables are foreign-key targets and the schema-only baseline
 * carries none of their rows, but step 2 signs its accounts up over HTTP against a
 * running `actors` service, which a test database has no business needing.
 * Reading the rows from here rather than from a second copy of
 * `reference-data.json` is the point — one source, one insert path.
 */
const main = async (): Promise<void> => {
  await seedReferenceData();
  if (process.argv.includes("--reference-only")) {
    console.log("[seed] done (reference data only)");
    return;
  }
  await seedTestAccounts();
  console.log("[seed] done");
};

// Run as a script (`node scripts/seed.ts`), not when a test imports it.
if (import.meta.main) await main();

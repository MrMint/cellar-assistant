/**
 * The stage's Postgres handle, for reads and the few direct writes a stage lists in its header.
 * Opened on first use, so importing a stage (for its `stage` export) opens nothing.
 */
import { createDb } from "@cellar-assistant/db";
import { sql } from "@cellar-assistant/db/orm";
import { env } from "./api.ts";

export { sql };

type Db = ReturnType<typeof createDb>;
let handle: Db | undefined;

export function db(): Db {
  handle ??= createDb(env().databaseUrl);
  return handle;
}

export async function one<T>(
  query: ReturnType<typeof sql>,
): Promise<T | undefined> {
  return (
    ((await db().execute<Record<string, unknown>>(query)).rows[0] as
      | T
      | undefined) ?? undefined
  );
}

export async function exists(query: ReturnType<typeof sql>): Promise<boolean> {
  return (await one(query)) !== undefined;
}

/** The id of the user with `email`, or a thrown error naming the stage to run first. */
export async function userIdFor(email: string, hint: string): Promise<string> {
  const row = await one<{ id: string }>(
    sql`select id from "user" where email = ${email}`,
  );
  if (row === undefined) throw new Error(`${email} does not exist: ${hint}`);
  return row.id;
}

/**
 * A stage's body: runs `body`, closes the database, and exits non-zero on any failure (MC-stage).
 */
export async function runStage(
  name: string,
  body: () => Promise<void>,
): Promise<void> {
  const started = Date.now();
  try {
    await body();
    console.log(
      `[${name}] done (${((Date.now() - started) / 1000).toFixed(1)}s)`,
    );
  } catch (error) {
    console.error(`[${name}] failed:`, error);
    process.exitCode = 1;
  } finally {
    if (handle !== undefined) await handle.$client.end();
  }
}

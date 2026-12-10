/**
 * A tighter `statement_timeout` for one read than the pool's 30 s, so a read
 * that would outlast its caller's actor-call budget (15 s by default) fails in
 * time to be answered, instead of the caller giving up on a query that keeps
 * running (DSB-14).
 *
 * The setting is `set local`, inside a transaction (a savepoint when `db` is
 * already one), and put back when `run` is done, so it never outlives the read:
 * a savepoint's `set local` would otherwise last to the end of the outer
 * transaction.
 */
import { sql } from "@cellar-assistant/db/orm";
import type { DbOrTx, Tx } from "./db.ts";

export const withStatementTimeout = async <T>(
  db: DbOrTx,
  ms: number,
  run: (tx: Tx) => Promise<T>,
): Promise<T> => {
  if (!Number.isInteger(ms) || ms <= 0) {
    throw new RangeError(`a statement timeout is a positive whole ms: ${ms}`);
  }
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ previous: string }>(
      sql`select current_setting('statement_timeout') as previous`,
    );
    const previous = rows[0]?.previous ?? "0";
    await tx.execute(
      sql`select set_config('statement_timeout', ${String(ms)}, true)`,
    );
    const result = await run(tx);
    await tx.execute(
      sql`select set_config('statement_timeout', ${previous}, true)`,
    );
    return result;
  });
};

/** Postgres `query_canceled` (57014), as the driver or drizzle's wrapper carries it. */
export const isStatementTimeout = (error: unknown): boolean => {
  for (let e: unknown = error, depth = 0; e != null && depth < 4; depth += 1) {
    if ((e as { code?: unknown }).code === "57014") return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
};

/**
 * `seed.ts`'s account surgery, in a module of its own so a test can import it
 * without running the seed (`seed.ts` runs `main()` on import).
 *
 * better-auth mints its own id on sign-up and there is no hook to seed one, so
 * {@link pinId} moves the row afterwards. Signing up also queued
 * `CellarActor.createStarter` for the minted id (`enqueueStarterCellar`,
 * `../src/auth/auth.ts`); once the row had moved, that job pointed at a user
 * that no longer existed and failed its foreign key on every retry, so neither
 * seeded account got a starter cellar (hand-off H-6). The move now takes the
 * job with it: the stale one is dropped and the app's own enqueue runs again
 * for the pinned id.
 */
import { sql } from "@cellar-assistant/db/orm";
import { enqueueStarterCellar } from "../src/auth/auth.ts";
import type { DbOrTx } from "../src/lib/db.ts";
import { OUTBOX_TARGETS } from "../src/lib/outbox-targets.ts";
import { starterCellarId } from "../src/lib/starter-cellar.ts";

const STARTER = OUTBOX_TARGETS["CellarActor.createStarter"];

/**
 * Move a freshly signed-up account onto its fixed id.
 *
 * better-auth generates the id (`advanced.database.generateId` in
 * `src/auth/auth.ts`) and offers no way to supply one, so the row is created and
 * then moved. Delete-and-reinsert rather than `UPDATE "user" SET id = …`,
 * because `account.user_id` and `session.user_id` have no `ON UPDATE CASCADE`
 * and the check fires at the end of the statement that moved the parent.
 *
 * Safe precisely because the account is seconds old: the only rows referencing
 * it are its own `account` and `session`, and its starter cellar if the outbox
 * got to it first. The scrypt hash better-auth just computed is carried across
 * verbatim, so sign-in still goes through the same verifier with the same hash.
 *
 * The starter cellar moves with the account, in the same transaction: the old
 * id's unfinished `createStarter` rows are deleted, a starter cellar already
 * made for the old id is deleted (empty and seconds old, and its
 * `created_by_id` would block the user's delete), and `enqueueStarterCellar`
 * queues one for the pinned id.
 *
 * A no-op when the id is already right, which is what makes re-running safe.
 */
export const pinId = async (
  db: DbOrTx,
  email: string,
  wanted: string,
): Promise<"pinned" | "already"> => {
  const current = await db.execute<{
    id: string;
    name: string;
    email_verified: boolean;
    role: string;
    locale: string | null;
    disabled: boolean;
    password: string | null;
  }>(sql`
    select u.id, u.name, u.email_verified, u.role, u.locale, u.disabled,
           a.password
      from "user" u
      left join account a
        on a.user_id = u.id and a.provider_id = 'credential'
     where u.email = ${email}
  `);
  const row = current.rows[0];
  if (row === undefined) throw new Error(`[seed] no user row for ${email}`);
  if (row.id === wanted) return "already";

  const staleStarter = starterCellarId(row.id);
  await db.transaction(async (tx) => {
    await tx.execute(sql`
      delete from outbox
       where target_actor = ${STARTER.actorType} and method = ${STARTER.method}
         and target_id = ${staleStarter} and status <> 'delivered'
    `);
    await tx.execute(sql`delete from cellars where id = ${staleStarter}::uuid`);
    await tx.execute(sql`delete from "user" where id = ${row.id}::uuid`);
    await tx.execute(sql`
      insert into "user" (id, name, email, email_verified, role, locale, disabled)
      values (${wanted}::uuid, ${row.name}, ${email}, ${row.email_verified},
              ${row.role}, ${row.locale}, ${row.disabled})
    `);
    await tx.execute(sql`
      insert into account (id, account_id, provider_id, user_id, password, updated_at)
      values (gen_random_uuid(), ${wanted}, 'credential', ${wanted}::uuid,
              ${row.password}, now())
    `);
    await enqueueStarterCellar(tx, wanted);
  });
  return "pinned";
};

/**
 * Wait until each of `userIds` has its starter cellar, so a fixture stage
 * that runs straight after `dev:seed` finds it (`fixtures/stages/drafts.ts`).
 * Throws after `timeoutMs` with the job's last error, rather than leaving a
 * seed that looks done and is not.
 */
export const waitForStarterCellars = async (
  db: DbOrTx,
  userIds: readonly string[],
  timeoutMs = 60_000,
): Promise<void> => {
  const t0 = Date.now();
  for (const userId of userIds) {
    const id = starterCellarId(userId);
    for (;;) {
      const made = await db.execute<{ one: number }>(
        sql`select 1 as one from cellars where id = ${id}::uuid`,
      );
      if (made.rows.length > 0) break;
      if (Date.now() - t0 > timeoutMs) {
        const job = await db.execute<{ status: string; last_error: string }>(
          sql`select status, coalesce(last_error, '') as last_error from outbox
               where target_actor = ${STARTER.actorType} and method = ${STARTER.method}
                 and target_id = ${id} order by seq desc limit 1`,
        );
        const j = job.rows[0];
        throw new Error(
          `[seed] no starter cellar for ${userId} after ${timeoutMs / 1000}s${
            j === undefined
              ? " (no createStarter job queued)"
              : ` (job ${j.status}: ${j.last_error || "no error yet"})`
          }`,
        );
      }
      await new Promise((res) => setTimeout(res, 500));
    }
  }
};

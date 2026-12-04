/**
 * Hand-off H-6: `dev:seed` moves each test account onto its fixed id after
 * sign-up, and sign-up had already queued `CellarActor.createStarter` for the
 * id better-auth minted. The move has to take that job with it, or the job
 * fails its foreign key on every retry and the account never gets a starter
 * cellar.
 */
import { randomUUID } from "node:crypto";
import { cellars, outbox } from "@cellar-assistant/db";
import { and, eq, ne } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import { enqueueStarterCellar } from "../src/auth/auth.ts";
import type { DbOrTx } from "../src/lib/db.ts";
import { starterCellarId } from "../src/lib/starter-cellar.ts";
import {
  closeTestDb,
  resolveTestDatabase,
  seedUser,
  withTestDb,
} from "../src/lib/testing.ts";
import { pinId } from "./seed-accounts.ts";

const { skip } = await resolveTestDatabase();
afterAll(closeTestDb);

const starterJobs = (db: DbOrTx, ownerId: string) =>
  db
    .select({ payload: outbox.payload, status: outbox.status })
    .from(outbox)
    .where(
      and(
        eq(outbox.targetActor, "CellarActor"),
        eq(outbox.method, "createStarter"),
        eq(outbox.targetId, starterCellarId(ownerId)),
        ne(outbox.status, "delivered"),
      ),
    );

/** What sign-up leaves: a user at a minted id, with its starter job queued. */
const signedUp = async (db: DbOrTx) => {
  const email = `h6-${randomUUID()}@example.test`;
  const minted = await seedUser(db, { email });
  await enqueueStarterCellar(db, minted);
  return { email, minted, wanted: randomUUID() };
};

describe.skipIf(skip)("pinId", () => {
  it("re-queues the starter cellar for the pinned id and drops the stale job", async () => {
    await withTestDb(async (db) => {
      const { email, minted, wanted } = await signedUp(db);

      expect(await pinId(db, email, wanted)).toBe("pinned");

      expect(await starterJobs(db, minted)).toEqual([]);
      expect(await starterJobs(db, wanted)).toEqual([
        { payload: { ownerId: wanted }, status: "pending" },
      ]);
    });
  });

  it("moves an account whose starter cellar the outbox already made", async () => {
    await withTestDb(async (db) => {
      const { email, minted, wanted } = await signedUp(db);
      await db.insert(cellars).values({
        id: starterCellarId(minted),
        name: "My Cellar",
        createdById: minted,
        privacy: "PRIVATE",
      });

      expect(await pinId(db, email, wanted)).toBe("pinned");

      const left = await db
        .select({ id: cellars.id })
        .from(cellars)
        .where(eq(cellars.createdById, minted));
      expect(left).toEqual([]);
      expect(await starterJobs(db, wanted)).toHaveLength(1);
    });
  });

  it("is a no-op for an account already at its id", async () => {
    await withTestDb(async (db) => {
      const { email, minted } = await signedUp(db);

      expect(await pinId(db, email, minted)).toBe("already");

      expect(await starterJobs(db, minted)).toHaveLength(1);
    });
  });
});

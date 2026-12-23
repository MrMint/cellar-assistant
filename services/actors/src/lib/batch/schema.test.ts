/** `batch_entries`' constraints say what `contracts/batches.ts` says. */
import { randomUUID } from "node:crypto";
import {
  BATCH_ENTRY_KINDS,
  BATCH_ENTRY_STATUSES,
  BOTTLE_BATCH_JOB_KIND,
} from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { afterAll, describe, expect, it } from "vitest";
import type { DbOrTx } from "../db.ts";
import { closeTestDb, withTestDb } from "../testing.ts";

afterAll(closeTestDb);

const definition = async (db: DbOrTx, name: string): Promise<string> => {
  const { rows } = await db.execute<{ def: string }>(sql`
    select pg_get_constraintdef(oid) as def from pg_constraint
    where conname = ${name}
    union all
    select indexdef from pg_indexes where indexname = ${name}
  `);
  return rows[0]?.def ?? "";
};

const quoted = (def: string): string[] =>
  [...def.matchAll(/'([^']+)'/g)].map((match) => match[1] ?? "");

describe("batch_entries", () => {
  it("allows the contract's kinds and statuses, and no others", async () => {
    await withTestDb(async (db) => {
      expect(quoted(await definition(db, "batch_entries_kind_check"))).toEqual([
        ...BATCH_ENTRY_KINDS,
      ]);
      expect(
        quoted(await definition(db, "batch_entries_status_check")),
      ).toEqual([...BATCH_ENTRY_STATUSES]);
    });
  });

  it("indexes the jobs of the contract's kind", async () => {
    await withTestDb(async (db) => {
      expect(quoted(await definition(db, "idx_jobs_bottle_batches"))).toEqual([
        BOTTLE_BATCH_JOB_KIND,
      ]);
    });
  });

  it("goes with its batch, and keeps a stamp's microseconds", async () => {
    await withTestDb(async (db) => {
      const id = randomUUID();
      await db.execute(sql`
        insert into public.jobs (id, kind) values (${id}, ${BOTTLE_BATCH_JOB_KIND})
      `);
      await db.execute(sql`
        insert into public.batch_entries (batch_id, seq, kind, after_stamp)
        values (${id}, 0, 'BOTTLE', '2026-12-22 10:00:00.123456+00')
      `);
      const kept = await db.query.batchEntries.findFirst({
        where: { batchId: id },
      });
      expect(kept).toMatchObject({ status: "PENDING", bottles: 1 });
      expect(kept?.afterStamp).toContain(".123456");
      await db.execute(sql`delete from public.jobs where id = ${id}`);
      const { rows } = await db.execute<{ one: number }>(
        sql`select 1 as one from public.batch_entries where batch_id = ${id}`,
      );
      expect(rows).toEqual([]);
    });
  });
});

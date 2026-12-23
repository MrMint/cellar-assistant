/**
 * Stage `batch` (qa2 PR 2, Finish-many): a batch of test@test.com's as a later visit finds it.
 * It is Add all's on To finish, or with `--import` the 200-row spreadsheet's.
 *
 * What went in goes through the API (`confirmDrafts`, `importBottles`), so its drinks, bottles and
 * Undo are real. No request leaves the rest: a batch ends within seconds, and never on the board's
 * number. So written to Postgres directly, in one update once it has ended:
 * 1. the drafts or rows that are not in, as entries still to do or failed, and the job's status.
 *    Add the other 154 and Try again go on from there for real;
 * 2. when it began, 3:12 PM on the fixture's day as the board says, and that it ended in
 *    {@link ENDED_AT}: an Undo lasts a day, and a snapshot is restored on any later one;
 * 3. with `--poured`, four of its bottles, opened since, which its Undo then leaves.
 */
import { parseBatchRows } from "../../../src/lib/cellar-import.ts";
import {
  type ImportFileRow,
  importFile,
  MANY_COUNTS,
  type ManyDraft,
  manyDrafts,
} from "../corpus/many.ts";
import {
  type Data,
  daysAgo,
  env,
  eventually,
  fixtureId,
  gql,
  isoDate,
  run,
} from "../lib/api.ts";
import { ownCellar } from "../lib/boards-seed.ts";
import { db, one, runStage, sql, userIdFor } from "../lib/db.ts";
import { MANY_EMAIL, manyDraftId, manyItemId } from "../lib/many-seed.ts";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "batch",
  line: "a batch of test@test.com's, --running, --stopped or --part-failed part way, or over (--poured: 4 opened since); --import: the spreadsheet's",
  users: [{ key: "me", email: MANY_EMAIL }],
} as const satisfies StageInfo;

/** How a batch stands, and how many of its bottles went in: the board's numbers. */
export const BATCH_IN = {
  running: 311,
  stopped: 248,
  "part-failed": 347,
  import: 214,
} as const;

/** The end of a batch whose Undo is always on offer. */
export const ENDED_AT = "2099-01-01T11:00:00Z";
/** `--poured`: the bottles opened since. */
export const POURED = 4;

type State = "running" | "stopped" | "part-failed" | "done";

/** The state the arguments ask for. */
export const stateOf = (args: readonly string[]): State =>
  (["running", "stopped", "part-failed"] as const).find((s) =>
    args.includes(`--${s}`),
  ) ?? "done";

/** `xs` in their order, split so that `bottles` of them are in the first part. */
export function splitAt<T extends { readonly quantity: number }>(
  xs: readonly T[],
  bottles: number,
): { readonly inside: readonly T[]; readonly rest: readonly T[] } {
  const inside: T[] = [];
  const rest: T[] = [];
  let left = bottles;
  for (const x of xs) {
    if (x.quantity <= left) {
      inside.push(x);
      left -= x.quantity;
    } else rest.push(x);
  }
  if (left > 0) throw new Error(`no ${bottles} bottles: ${left} short`);
  return { inside, rest };
}

/** The drafts To finish's Add all takes. */
export const readyDrafts = (): readonly ManyDraft[] =>
  manyDrafts().drafts.filter((d) => d.need === "READY");

/** The file's ready rows, as the import page sends them; `rowIndex` is the row's place in it. */
export const readyRows = () =>
  importFile().rows.flatMap((r, rowIndex) =>
    r.group === "NEW" || r.group === "CATALOG" ? [rowOf(r, rowIndex)] : [],
  );

const rowOf = (r: ImportFileRow, rowIndex: number) => {
  if (r.item === undefined) throw new Error(`row ${rowIndex} names no drink`);
  const { vintage, style, spiritType } = r.item.attrs;
  // A new wine or spirit with no style goes to To finish instead.
  const named = style ?? spiritType;
  return {
    rowIndex,
    name: r.name,
    maker: r.maker,
    itemType: r.item.type,
    quantity: r.quantity,
    ...(typeof vintage === "string" && vintage !== ""
      ? { vintage: Number(vintage.slice(0, 4)) }
      : r.item.type === "WINE"
        ? { nonVintage: true }
        : {}),
    ...(typeof named === "string" ? { style: named } : {}),
    ...(r.group === "CATALOG" ? { itemId: manyItemId(r.item.key) } : {}),
  };
};

const CONFIRM_DRAFTS = gql`
  mutation FixtureBatchConfirmDrafts($input: ConfirmDraftsInput!) {
    confirmDrafts(input: $input) {
      __typename
      ... on BottleBatch { id status }
      ... on Error { message }
    }
  }
`;
const IMPORT_BOTTLES = gql`
  mutation FixtureBatchImportBottles($input: ImportBottlesInput!) {
    importBottles(input: $input) {
      __typename
      ... on BottleBatch { id status }
      ... on Error { message }
    }
  }
`;

/** An entry of `batch_entries` that never ran. */
type Left = {
  readonly kind: "DRAFT" | "ROW";
  readonly subject_id: string | null;
  readonly to_cellar_id: string;
  readonly bottles: number;
  readonly input: unknown;
};

async function confirm(
  batchId: string,
  me: string,
  bottles: number,
): Promise<readonly Left[]> {
  const { inside, rest } = splitAt(readyDrafts(), bottles);
  await run(
    MANY_EMAIL,
    CONFIRM_DRAFTS,
    {
      input: {
        batchId,
        only: inside.map((d) => manyDraftId(d.key)),
        expectedDrinks: inside.length,
        expectedBottles: bottles,
      },
    },
    "BottleBatch",
  );
  const cellars = new Map<string, string>();
  for (const name of Object.keys(MANY_COUNTS.cellars))
    cellars.set(name, await ownCellar(me, name));
  return rest.map((d) => ({
    kind: "DRAFT",
    subject_id: manyDraftId(d.key),
    to_cellar_id: cellars.get(d.cellar ?? "") ?? "",
    bottles: d.quantity,
    input: null,
  }));
}

/** Rows a call takes, as the page sends them. */
const ROWS_PER_CALL = 100;

async function importRows(
  batchId: string,
  me: string,
  bottles: number,
): Promise<readonly Left[]> {
  const { inside, rest } = splitAt(readyRows(), bottles);
  const cellarId = await ownCellar(me, "Home Cellar");
  for (let page = 0; page * ROWS_PER_CALL < inside.length; page++) {
    const rows = inside.slice(page * ROWS_PER_CALL, (page + 1) * ROWS_PER_CALL);
    const last = (page + 1) * ROWS_PER_CALL >= inside.length;
    await run(
      MANY_EMAIL,
      IMPORT_BOTTLES,
      { input: { batchId, cellarId, rows, page, last } },
      "BottleBatch",
    );
  }
  return parseBatchRows(rest).map((row) => ({
    kind: "ROW",
    subject_id: null,
    to_cellar_id: cellarId,
    bottles: row.quantity,
    input: row,
  }));
}

/** 3:12 PM on the fixture's day, by this machine's clock, which is the browser's too. */
const startedAt = (): string =>
  new Date(`${isoDate(env().today)}T15:12:00`).toISOString();

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const state = stateOf(args);
  const imports = args.includes("--import");
  const me = await userIdFor(MANY_EMAIL, "run `bun run dev:seed` first");
  const batchId = fixtureId(`batch:${args.join(" ")}`);
  const bottles =
    state === "done"
      ? MANY_COUNTS.bottles
      : imports
        ? BATCH_IN.import
        : BATCH_IN[state];

  const before = await one<Data>(
    sql`select 1 from jobs where id = ${batchId}::uuid`,
  );
  if (before !== undefined) {
    console.log("[batch] already there");
    return;
  }
  const left = await (imports ? importRows : confirm)(batchId, me, bottles);
  await eventually(
    async () => {
      const job = await one<{ status: string }>(
        sql`select status from jobs where id = ${batchId}::uuid`,
      );
      if (job?.status === "failed" || job?.status === "cancelled")
        throw new Error(`the batch ended ${job.status}`);
      return job?.status === "completed";
    },
    "the batch",
    300_000,
  );
  const went = await one<{ n: number }>(sql`
    select coalesce(sum(bottles), 0)::int as n from batch_entries
    where batch_id = ${batchId}::uuid and status = 'DONE'
  `);
  if (went?.n !== bottles) {
    const { rows } = await db().execute<{ code: string; name: string }>(sql`
      select code, coalesce(input->>'name', subject_id::text) as name from batch_entries
      where batch_id = ${batchId}::uuid and status <> 'DONE' order by seq
    `);
    throw new Error(
      `${went?.n ?? 0} of ${bottles} bottles went in; not: ${rows.map((r) => `${r.name} (${r.code})`).join(", ")}`,
    );
  }

  const failed = state === "part-failed";
  const status = {
    running: "running",
    stopped: "cancelled",
    "part-failed": "completed",
    done: "completed",
  }[state];
  await db().transaction(async (tx) => {
    if (left.length > 0)
      await tx.execute(sql`
        insert into batch_entries (batch_id, seq, kind, subject_id, status, code, to_cellar_id, bottles, input)
        select ${batchId}::uuid,
               (select max(seq) from batch_entries where batch_id = ${batchId}::uuid) + r.n,
               r.kind, r.subject_id, ${failed ? "FAILED" : "PENDING"}, ${failed ? "FAILED" : null},
               r.to_cellar_id, r.bottles, nullif(r.input, 'null'::jsonb)
        from jsonb_to_recordset(${JSON.stringify(left.map((l, i) => ({ ...l, n: i + 1 })))}::jsonb)
          as r(n int, kind text, subject_id uuid, to_cellar_id uuid, bottles int, input jsonb)
      `);
    await tx.execute(sql`
      update jobs
      set status = ${status},
          total = coalesce(total, 0) + ${left.length},
          created_at = ${startedAt()}::timestamptz,
          started_at = ${startedAt()}::timestamptz,
          finished_at = ${state === "running" ? null : ENDED_AT}::timestamptz
      where id = ${batchId}::uuid
    `);
  });

  if (args.includes("--poured")) {
    const { rows } = await db().execute<{ id: string }>(sql`
      update cellar_items
      set open_at = ${daysAgo(0).toISOString()}::timestamptz, percentage_remaining = 80,
          batch_id = null -- as the app's own pour does, so an undo leaves them in
      where id in (
        select bottle_ids[1] from batch_entries
        where batch_id = ${batchId}::uuid and bottles = 1
        order by seq limit ${POURED})
      returning id
    `);
    if (rows.length !== POURED)
      throw new Error(`${rows.length} bottles poured`);
  }
  console.log(`[batch] ${state}: ${bottles} in, ${left.length} entries not`);
}

if (import.meta.main) await runStage("batch", main);

/**
 * Stage `many-drafts` (qa2 PR 2, Finish-many): To finish with 240 drafts on test@test.com, 171 of
 * them ready to add as they are (402 bottles: 371 to Home Cellar, 31 to Lake House Fridge), and
 * the 69 others by what the board says each lacks. `corpus/many.ts` is the list; its test holds
 * the counts. `--unready-only` leaves the ready ones out (the board's `none-ready`).
 *
 * Every draft with fields goes through the API (`openItemDraft`, `saveDraft`). Written to
 * Postgres directly, each a state only a label read or the clock reaches:
 * 1. a read's own columns on the drafts it left something open on: the name nobody confirmed, the
 *    kind it did not name, the drinks it might be;
 * 2. the three failed photos (their files are uploaded through the API);
 * 3. the label photo and the days, over all of them at once. To finish sorts by `updated_at`,
 *    which a trigger stamps on every write, so that one update runs with triggers off.
 */
import { CATALOG_CANDIDATES_KEY } from "@cellar-assistant/contracts";
import { MANY_CELLARS, type ManyDraft, manyDrafts } from "../corpus/many.ts";
import { daysAgo, fixtureId, pool } from "../lib/api.ts";
import { db, exists, one, runStage, sql, userIdFor } from "../lib/db.ts";
import {
  cellarNamed,
  inCatalog,
  MANY_EMAIL,
  MANY_WIDTH,
  manyItemId,
  saveDraft,
} from "../lib/many-seed.ts";
import { readAttribution, uploadPhoto } from "../lib/photos.ts";
import type { StageInfo } from "../types.ts";

export const stage = {
  name: "many-drafts",
  line: "To finish with 240 drafts on test@test.com, 171 of them ready (--unready-only leaves those out)",
  users: [{ key: "me", email: MANY_EMAIL }],
} as const satisfies StageInfo;

const draftId = (d: ManyDraft): string => fixtureId(`many-draft:${d.key}`);

/** What the label read left on the row, for the three needs a read makes. */
export function readOf(d: ManyDraft): {
  readonly status: "NEEDS_DETAILS" | "COMPLETED";
  readonly defaults: Record<string, unknown>;
  readonly rawDefaults: Record<string, unknown> | null;
} | null {
  const read = {
    ...(d.name === undefined ? {} : { name: d.name }),
    ...(d.maker === undefined ? {} : { brandName: d.maker }),
    ...(d.country === undefined ? {} : { country: d.country }),
    ...d.attrs,
  };
  const raw = { ...read, labelItemType: d.type };
  switch (d.need) {
    case "CHECK_NAME":
      return {
        status: "NEEDS_DETAILS",
        defaults: { ...read, fieldConfidence: { name: "check" } },
        rawDefaults: raw,
      };
    case "NO_KIND":
      return { status: "NEEDS_DETAILS", defaults: read, rawDefaults: null };
    case "SEVERAL_MATCHES":
      return {
        status: "COMPLETED",
        defaults: {
          ...read,
          [CATALOG_CANDIDATES_KEY]: (d.candidates ?? []).map((key, n) => ({
            type: d.type,
            id: manyItemId(key),
            confidence: n === 0 ? 0.82 : 0.74,
          })),
        },
        rawDefaults: raw,
      };
    default:
      return null;
  }
}

/** A cast wine with no vintage is one that has none, so its draft says so. */
export const vintageAnswerOf = (d: ManyDraft) =>
  d.type !== "WINE" || d.need === "NO_YEAR"
    ? "UNANSWERED"
    : (d.attrs.vintage ?? null) === null
      ? "NON_VINTAGE"
      : "VINTAGE";

/** The fields the person stood behind when they saved it. */
export const confirmedOf = (d: ManyDraft): readonly string[] =>
  d.name === undefined || d.need === "CHECK_NAME" ? [] : ["name"];

/** A draft with a photo came from the camera; one without, from a spreadsheet or by hand. */
export const sourceOf = (
  d: ManyDraft,
  hasPhoto: boolean,
): "capture" | "import" =>
  hasPhoto || d.need === "NO_NAME" ? "capture" : "import";

async function writeDraft(
  d: ManyDraft,
  me: string,
  cellars: ReadonlyMap<string, string>,
): Promise<void> {
  const id = draftId(d);
  if (await exists(sql`select 1 from item_onboardings where id = ${id}::uuid`))
    return;
  const cellarId = d.cellar === null ? null : (cellars.get(d.cellar) ?? null);
  if (d.need === "PHOTO") {
    await db().execute(sql`
      insert into item_onboardings (id, user_id, item_type, status, cellar_id, read_failure)
      values (${id}::uuid, ${me}::uuid, ${d.type}, 'FAILED', ${cellarId}::uuid, 'PHOTO')
    `);
    return;
  }
  await saveDraft({
    id,
    type: d.type,
    name: d.name,
    maker: d.maker,
    country: d.country,
    attrs: d.attrs,
    quantity: d.quantity,
    cellarId,
    confirmed: confirmedOf(d),
    vintageAnswer: vintageAnswerOf(d),
  });
  const read = readOf(d);
  if (read === null) return;
  await db().execute(sql`
    update item_onboardings
    set status = ${read.status}, defaults = ${JSON.stringify(read.defaults)}::jsonb,
        raw_defaults = ${read.rawDefaults === null ? null : JSON.stringify(read.rawDefaults)}::jsonb,
        display_name = ${d.name ?? null}, display_maker = ${d.maker ?? null}
    where id = ${id}::uuid
  `);
}

async function main(): Promise<void> {
  const unreadyOnly = process.argv.includes("--unready-only");
  const me = await userIdFor(MANY_EMAIL, "run `bun run dev:seed` first");
  const { drafts: all, catalog } = manyDrafts();
  const drafts = unreadyOnly ? all.filter((d) => d.need !== "READY") : all;
  const cellars = new Map<string, string>();
  for (const name of MANY_CELLARS) cellars.set(name, await cellarNamed(name));
  await inCatalog(catalog);
  await pool(drafts, MANY_WIDTH, async (d) => writeDraft(d, me, cellars));

  // The label photos the cast has; a draft without one came from a spreadsheet or was typed.
  const files = new Map(readAttribution().map((a) => [a.item, a.file]));
  const photos = new Map<string, string>();
  await pool(drafts, MANY_WIDTH, async (d) => {
    const file = d.photo === undefined ? undefined : files.get(d.photo);
    if (file !== undefined)
      photos.set(
        d.key,
        await uploadPhoto(
          MANY_EMAIL,
          file,
          `many-label:${d.key}`,
          "label-front",
        ),
      );
    else if (d.need === "PHOTO") throw new Error(`${d.key} has no photo`);
  });

  // Newest day first, and within a day the list's own order, a minute apart.
  const rows = drafts.map((d, n) => ({
    id: draftId(d),
    at: new Date(daysAgo(d.daysAgo).getTime() - n * 60_000).toISOString(),
    photo: photos.get(d.key) ?? null,
    source: sourceOf(d, photos.has(d.key)),
  }));
  await db().transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(sql`
      update item_onboardings o
      set created_at = r.at, updated_at = r.at, front_label_image_id = r.photo, source = r.source
      from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        as r(id uuid, at timestamptz, photo uuid, source text)
      where o.id = r.id
    `);
  });
  const n = await one<{ n: number }>(sql`
    select count(*)::int as n from item_onboardings
    where user_id = ${me}::uuid and status in ('NEEDS_DETAILS', 'COMPLETED', 'FAILED')
  `);
  console.log(
    `[many-drafts] ${drafts.length} drafts (${n?.n ?? 0} on the account), ${photos.size} with a photo`,
  );
}

if (import.meta.main) await runStage("many-drafts", main);

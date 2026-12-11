/**
 * J-44 (MC-import, L7): a spreadsheet into one cellar — the matching and the
 * writes behind `CellarActor.importMatches` and `CellarActor.importItems`.
 *
 * Matching is MC-whichone's catalogue lookup (`catalog-look-alikes.ts`):
 * pg_trgm on the name, the vintage rule where the kind has one, no model
 * call. Writes are the two existing rows, each by its own writer (§1.2): a
 * matched row is `quantity` `cellar_items` rows (source `import`) that
 * `CellarActor` inserts; an unmatched one an `item_onboardings` draft
 * (`NEEDS_DETAILS`, source `import`) aimed at the cellar, which
 * `ItemOnboardingActor.openImportDraft` writes and To finish lists.
 *
 * Every id is derived from (cellar, importId, rowIndex) — and the draft's
 * from its owner too — and inserted `on conflict do nothing`, so a replayed
 * row writes nothing, and a draft finished or deleted since is not brought
 * back. A removed bottle is deleted, so its id no longer conflicts: F-38's
 * `importWrittenBefore` is what keeps a replay from bringing it back.
 */
import {
  IMPORT_BOTTLES_MAX,
  IMPORT_CANDIDATES_MAX,
  IMPORT_QUANTITY_MAX,
  IMPORT_ROWS_MAX,
  type ImportCandidateDto,
  type ImportCellarItemsResultDto,
  type ImportedRowDto,
  type ImportMatchDto,
  type ImportRowInput,
  type ImportWriteRow,
  ITEM_TYPES,
  type ItemType,
  isItemType,
  NON_VINTAGE,
  NotFoundError,
  ValidationError,
} from "@cellar-assistant/contracts";
import { cellarItems, itemOnboardings } from "@cellar-assistant/db";
import { inArray } from "@cellar-assistant/db/orm";
import {
  type LookAlikeRow,
  lookAlikeRows,
  normalisedName,
  sameVintage,
  VINTAGE_READ_KEY,
  vintageOf,
} from "./catalog-look-alikes.ts";
import type { DbOrTx } from "./db.ts";
import { derivedUuid } from "./derived-uuid.ts";
import { ITEM_TABLES } from "./item-bindings.ts";
import { requireUuid } from "./uuid.ts";

/** A row's name: a bottle's name, not an essay (`saveDraft`'s bound). */
export const IMPORT_NAME_MAX = 500;
/**
 * Look-alike rows read per name before the vintage rule and the cut to 3. A
 * row's own vintage reads first (F-4), so the cut never drops the asked one.
 */
const LOOK_ALIKES_READ = 24;

const ITEM_NAMESPACE = "CellarActor.importItems:cellar-item";
const DRAFT_NAMESPACE = "CellarActor.importItems:draft";

/** The `n`th bottle (from 0) of an imported row. */
export const importCellarItemId = (
  cellarId: string,
  importId: string,
  rowIndex: number,
  n: number,
): string =>
  derivedUuid(
    ITEM_NAMESPACE,
    `${cellarId.toLowerCase()}\0${importId.toLowerCase()}\0${rowIndex}\0${n}`,
  );

/** An imported row's draft: its owner's, in this cellar, for this row. */
export const importDraftId = (
  userId: string,
  cellarId: string,
  importId: string,
  rowIndex: number,
): string =>
  derivedUuid(
    DRAFT_NAMESPACE,
    `${userId.toLowerCase()}\0${cellarId.toLowerCase()}\0${importId.toLowerCase()}\0${rowIndex}`,
  );

/* -------------------------------------------------------------------------- */
/* Validation                                                                  */
/* -------------------------------------------------------------------------- */

const requireRowCount = (rows: readonly unknown[]): void => {
  if (!Array.isArray(rows)) {
    throw new ValidationError("rows must be a list");
  }
  if (rows.length > IMPORT_ROWS_MAX) {
    throw new ValidationError(
      `at most ${IMPORT_ROWS_MAX} rows a call; this one has ${rows.length}`,
    );
  }
};

const requireRowIndexes = (rows: readonly { rowIndex: number }[]): void => {
  const seen = new Set<number>();
  for (const row of rows) {
    if (!Number.isInteger(row.rowIndex) || row.rowIndex < 0) {
      throw new ValidationError("rowIndex must be a whole number, 0 or more");
    }
    if (seen.has(row.rowIndex)) {
      throw new ValidationError(`rowIndex ${row.rowIndex} appears twice`);
    }
    seen.add(row.rowIndex);
  }
};

const nameOf = (value: unknown, rowIndex: number): string => {
  if (typeof value !== "string") {
    throw new ValidationError(`row ${rowIndex}: name must be a string`);
  }
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length > IMPORT_NAME_MAX) {
    throw new ValidationError(
      `row ${rowIndex}: name must be at most ${IMPORT_NAME_MAX} characters`,
    );
  }
  return name;
};

const vintageYearOf = (
  value: number | null | undefined,
  rowIndex: number,
): number | null => {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || value < 1000 || value > 9999) {
    throw new ValidationError(`row ${rowIndex}: vintage must be a year`);
  }
  return value;
};

const itemTypeOf = (value: unknown, rowIndex: number): ItemType => {
  if (typeof value !== "string" || !isItemType(value)) {
    throw new ValidationError(
      `row ${rowIndex}: "${String(value)}" is not an item type`,
    );
  }
  return value;
};

/* -------------------------------------------------------------------------- */
/* importMatches                                                               */
/* -------------------------------------------------------------------------- */

const candidateOf = (row: LookAlikeRow): ImportCandidateDto => {
  const year = vintageOf(row.vintage);
  return {
    itemId: row.item_id,
    name: row.name,
    itemType: row.item_type as ItemType,
    vintage: year === undefined || year === NON_VINTAGE ? null : Number(year),
    score: Math.min(1, Math.max(0, Number(row.score))),
  };
};

/**
 * One row's verdict from its look-alikes. The vintage rule applies only when
 * the file gave a vintage: a sheet with no vintage column is not evidence the
 * bottle is the NV one. `MATCH` is MC-whichone's sure path — exactly one
 * look-alike has the row's name (case and spacing aside), and its vintage
 * agrees by capture's `sameVintage` — and it leads the candidates. A row
 * with no vintage is therefore never `MATCH` to a wine, nor to a dated beer,
 * spirit or sake (F-1). Any other look-alike is `CHECK`; none is `NEW`.
 */
export const verdictOf = (
  rowIndex: number,
  name: string,
  vintage: number | null,
  rows: readonly LookAlikeRow[],
): ImportMatchDto => {
  const agrees = (row: LookAlikeRow): boolean => {
    const type = row.item_type as ItemType;
    const key = VINTAGE_READ_KEY[type];
    return (
      key === null ||
      sameVintage(
        type,
        { [key]: vintage === null ? undefined : String(vintage) },
        row.vintage,
      )
    );
  };
  const kept = rows
    .filter((row) => isItemType(row.item_type))
    .filter((row) => vintage === null || agrees(row))
    .sort(
      (a, b) =>
        Number(b.score) - Number(a.score) ||
        a.name.localeCompare(b.name) ||
        a.item_id.localeCompare(b.item_id),
    );
  if (kept.length === 0) return { rowIndex, status: "NEW", candidates: [] };
  const wanted = normalisedName(name);
  const exact = kept.filter((row) => normalisedName(row.name) === wanted);
  const [only] = exact;
  if (exact.length === 1 && only !== undefined && agrees(only)) {
    const rest = kept.filter((row) => row !== only);
    return {
      rowIndex,
      status: "MATCH",
      candidates: [only, ...rest]
        .slice(0, IMPORT_CANDIDATES_MAX)
        .map(candidateOf),
    };
  }
  return {
    rowIndex,
    status: "CHECK",
    candidates: kept.slice(0, IMPORT_CANDIDATES_MAX).map(candidateOf),
  };
};

/**
 * Each row's verdict, in the order given. Rows naming the same thing are
 * looked up once. Run inside a transaction: the lookup sets its pg_trgm
 * threshold for the transaction only.
 */
export const matchImportRows = async (
  tx: DbOrTx,
  rows: readonly ImportRowInput[],
): Promise<readonly ImportMatchDto[]> => {
  requireRowCount(rows);
  requireRowIndexes(rows);
  const parsed = rows.map((row) => ({
    rowIndex: row.rowIndex,
    name: nameOf(row.name, row.rowIndex),
    types:
      row.itemType === undefined || row.itemType === null
        ? ITEM_TYPES
        : [itemTypeOf(row.itemType, row.rowIndex)],
    vintage: vintageYearOf(row.vintage, row.rowIndex),
  }));
  const looked = new Map<string, readonly LookAlikeRow[]>();
  const out: ImportMatchDto[] = [];
  for (const row of parsed) {
    if (row.name === "") {
      out.push({ rowIndex: row.rowIndex, status: "NEW", candidates: [] });
      continue;
    }
    const key = `${row.types.join(",")}\0${row.vintage ?? ""}\0${normalisedName(row.name)}`;
    let found = looked.get(key);
    if (found === undefined) {
      found = await lookAlikeRows(tx, row.name, row.types, LOOK_ALIKES_READ, {
        vintage: row.vintage,
      });
      looked.set(key, found);
    }
    out.push(verdictOf(row.rowIndex, row.name, row.vintage, found));
  }
  return out;
};

/* -------------------------------------------------------------------------- */
/* importItems                                                                 */
/* -------------------------------------------------------------------------- */

type ParsedWriteRow = {
  readonly rowIndex: number;
  readonly itemId: string | null;
  readonly itemType: ItemType;
  readonly name: string;
  readonly vintage: number | null;
  readonly quantity: number;
};

const parseWriteRow = (row: ImportWriteRow): ParsedWriteRow => {
  const itemType = itemTypeOf(row.itemType, row.rowIndex);
  const name = nameOf(row.name, row.rowIndex);
  const itemId =
    row.itemId === undefined || row.itemId === null
      ? null
      : requireUuid(
          String(row.itemId),
          `row ${row.rowIndex} itemId`,
        ).toLowerCase();
  if (itemId === null && name === "") {
    throw new ValidationError(
      `row ${row.rowIndex}: a row with no item needs a name for its draft`,
    );
  }
  if (
    !Number.isInteger(row.quantity) ||
    row.quantity < 1 ||
    row.quantity > IMPORT_QUANTITY_MAX
  ) {
    throw new ValidationError(
      `row ${row.rowIndex}: quantity must be 1 to ${IMPORT_QUANTITY_MAX}`,
    );
  }
  return {
    rowIndex: row.rowIndex,
    itemId,
    itemType,
    name,
    vintage: vintageYearOf(row.vintage, row.rowIndex),
    quantity: row.quantity,
  };
};

/** Every matched row's item exists, as the kind the row says. */
const requireItemsExist = async (
  tx: DbOrTx,
  rows: readonly ParsedWriteRow[],
): Promise<void> => {
  const byType = new Map<ItemType, Set<string>>();
  for (const row of rows) {
    if (row.itemId === null) continue;
    const ids = byType.get(row.itemType) ?? new Set<string>();
    ids.add(row.itemId);
    byType.set(row.itemType, ids);
  }
  for (const [type, ids] of byType) {
    const table = ITEM_TABLES[type];
    const found = await tx
      .select({ id: table.id })
      .from(table)
      .where(inArray(table.id, [...ids]));
    const have = new Set(found.map((row) => String(row.id).toLowerCase()));
    for (const id of ids) {
      if (!have.has(id)) {
        throw new NotFoundError(`${type.toLowerCase()} ${id} not found`);
      }
    }
  }
};

export type ImportWrite = {
  readonly cellarId: string;
  readonly userId: string;
  readonly importId: string;
  readonly rows: readonly ImportWriteRow[];
};

/** One bottle an import adds: its derived id, its row and its item. */
export type ImportBottle = {
  readonly id: string;
  readonly rowIndex: number;
  readonly item: { readonly type: ItemType; readonly id: string };
};

export type ImportPlan = {
  /** The bottles to insert, `quantity` per matched row. */
  readonly bottles: readonly ImportBottle[];
  /** What the call answers; each `draftId` is for `ItemOnboardingActor`. */
  readonly result: ImportCellarItemsResultDto;
};

/**
 * Every row checked — shape, bounds, and each matched item's existence as
 * the kind the row says — before anything is written, so a bad row writes
 * nothing; then each row's derived ids. Reads only: `CellarActor` inserts
 * the bottles, and each draft is `ItemOnboardingActor.openImportDraft`'s to
 * write (§1.2, one writer per table).
 */
export const planImportRows = async (
  tx: DbOrTx,
  input: ImportWrite,
): Promise<ImportPlan> => {
  requireRowCount(input.rows);
  requireRowIndexes(input.rows);
  const importId = requireUuid(
    String(input.importId),
    "importId",
  ).toLowerCase();
  const rows = input.rows.map(parseWriteRow);
  // F-39: rows and each row's quantity are bounded, the call's bottles too.
  const bottleCount = rows.reduce(
    (sum, row) => (row.itemId === null ? sum : sum + row.quantity),
    0,
  );
  if (bottleCount > IMPORT_BOTTLES_MAX) {
    throw new ValidationError(
      `at most ${IMPORT_BOTTLES_MAX} bottles an import; this one has ` +
        `${bottleCount}. Split the sheet and import each part.`,
    );
  }
  await requireItemsExist(tx, rows);

  const bottles: ImportBottle[] = [];
  const out: ImportedRowDto[] = [];
  let toFinish = 0;
  for (const row of rows) {
    if (row.itemId !== null) {
      const item = { type: row.itemType, id: row.itemId };
      const ids = Array.from({ length: row.quantity }, (_, n) =>
        importCellarItemId(input.cellarId, importId, row.rowIndex, n),
      );
      for (const id of ids) bottles.push({ id, rowIndex: row.rowIndex, item });
      out.push({
        rowIndex: row.rowIndex,
        cellarItemId: ids[0] ?? null,
        draftId: null,
      });
    } else {
      toFinish += 1;
      out.push({
        rowIndex: row.rowIndex,
        cellarItemId: null,
        draftId: importDraftId(
          input.userId,
          input.cellarId,
          importId,
          row.rowIndex,
        ),
      });
    }
  }
  return {
    bottles,
    result: { added: bottles.length, toFinish, rows: out },
  };
};

/**
 * F-38: whether an earlier call with this importId already wrote its
 * bottles. They are written in one transaction, so any one of them still
 * held anywhere (moves keep the id), or any of the call's drafts (opened
 * after the bottles, and discarded rather than deleted), means all were; a
 * replay then writes none, and a bottle removed since stays removed.
 *
 * The one case it cannot see is an import whose every bottle was removed and
 * which opened no draft: nothing of it is left to find. A ledger of written
 * (importId, rowIndex) would close that, and needs a table of its own.
 */
export const importWrittenBefore = async (
  tx: DbOrTx,
  plan: ImportPlan,
): Promise<boolean> => {
  const bottleIds = plan.bottles.map((bottle) => bottle.id);
  if (bottleIds.length > 0) {
    const held = await tx
      .select({ id: cellarItems.id })
      .from(cellarItems)
      .where(inArray(cellarItems.id, bottleIds))
      .limit(1);
    if (held.length > 0) return true;
  }
  const draftIds = plan.result.rows.flatMap((row) =>
    row.draftId === null ? [] : [row.draftId],
  );
  if (draftIds.length === 0) return false;
  const opened = await tx
    .select({ id: itemOnboardings.id })
    .from(itemOnboardings)
    .where(inArray(itemOnboardings.id, draftIds))
    .limit(1);
  return opened.length > 0;
};

/**
 * F-62 (FR-10): what a replayed page answers. The replay rule stays per page
 * (F-38), so a row edited after a failed try (a match picked, a quantity
 * raised) is not written; the answer then says what the cellar holds rather
 * than what the page asked for. `added` counts the page's bottles still held
 * anywhere (a move keeps the id, F-3), and a matched row names its first held
 * bottle or none, so the client can say which rows did not go in.
 */
export const heldImportResult = async (
  tx: DbOrTx,
  plan: ImportPlan,
): Promise<ImportCellarItemsResultDto> => {
  const bottleIds = plan.bottles.map((bottle) => bottle.id);
  const held =
    bottleIds.length === 0
      ? new Set<string>()
      : new Set(
          (
            await tx
              .select({ id: cellarItems.id })
              .from(cellarItems)
              .where(inArray(cellarItems.id, bottleIds))
          ).map((row) => String(row.id).toLowerCase()),
        );
  const firstHeld = new Map<number, string>();
  let added = 0;
  for (const bottle of plan.bottles) {
    if (!held.has(bottle.id.toLowerCase())) continue;
    added += 1;
    if (!firstHeld.has(bottle.rowIndex)) {
      firstHeld.set(bottle.rowIndex, bottle.id);
    }
  }
  return {
    ...plan.result,
    added,
    rows: plan.result.rows.map((row) =>
      row.cellarItemId === null
        ? row
        : { ...row, cellarItemId: firstHeld.get(row.rowIndex) ?? null },
    ),
  };
};

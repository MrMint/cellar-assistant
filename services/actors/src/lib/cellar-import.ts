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
  type ImportBottleRow,
  type ImportCandidateDto,
  type ImportCellarItemsResultDto,
  type ImportedRowDto,
  type ImportMatchDto,
  type ImportRowInput,
  type ImportWriteRow,
  ITEM_TYPES,
  type ItemType,
  isItemType,
  type MakerMatch,
  makerMatch,
  NON_VINTAGE,
  NotFoundError,
  ValidationError,
} from "@cellar-assistant/contracts";
import {
  brands,
  cellarItems,
  itemBrands,
  itemOnboardings,
} from "@cellar-assistant/db";
import { and, asc, desc, eq, inArray, sql } from "@cellar-assistant/db/orm";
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
import { ARCS } from "./item-arcs.ts";
import { ITEM_TABLES } from "./item-bindings.ts";
import { requireUuid } from "./uuid.ts";

/** A row's name: a bottle's name, not an essay (`saveDraft`'s bound). */
export const IMPORT_NAME_MAX = 500;
/**
 * Look-alike rows read per name before the vintage rule and the cut to 3. A
 * row's own vintage reads first (F-4), so the cut never drops the asked one.
 */
const LOOK_ALIKES_READ = 24;
/**
 * The lookup has no such order for "NV", so a row that says it reads enough to
 * hold every year of one name.
 */
const LOOK_ALIKES_READ_NV = 240;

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

const nameOf = (
  value: unknown,
  rowIndex: number,
  field: "name" | "maker" = "name",
): string => {
  if (typeof value !== "string") {
    throw new ValidationError(`row ${rowIndex}: ${field} must be a string`);
  }
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length > IMPORT_NAME_MAX) {
    throw new ValidationError(
      `row ${rowIndex}: ${field} must be at most ${IMPORT_NAME_MAX} characters`,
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

const requireOneYear = (
  vintage: number | null,
  nonVintage: boolean,
  rowIndex: number,
): void => {
  if (nonVintage && vintage !== null) {
    throw new ValidationError(
      `row ${rowIndex}: a year is a vintage or nonVintage, not both`,
    );
  }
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
    ...(row.brand ? { maker: row.brand } : {}),
    score: Math.min(1, Math.max(0, Number(row.score))),
  };
};

/**
 * Whether a drink is of the year a row asks for: a number, `NON_VINTAGE` where
 * the file says there is none, or `null` where it says nothing.
 */
const yearAgrees = (
  type: ItemType,
  vintage: number | typeof NON_VINTAGE | null,
  theirs: string | null | undefined,
): boolean => {
  const key = VINTAGE_READ_KEY[type];
  // A beer, spirit or sake keeps no NV of its own: its blank is one.
  if (vintage === NON_VINTAGE) return yearText(vintageOf(theirs)) === "";
  return (
    key === null ||
    sameVintage(
      type,
      { [key]: vintage === null ? undefined : String(vintage) },
      theirs,
    )
  );
};

/** The likelier maker first. */
const MAKER_ORDER: Readonly<Record<MakerMatch, number>> = {
  SAME: 0,
  UNKNOWN: 1,
  OTHER: 2,
};

/**
 * One row's verdict from its look-alikes. The vintage rule applies only when
 * the file gave a vintage, or said there is none (`NON_VINTAGE`, which agrees
 * with any drink that has no year): a sheet with no vintage column is not
 * evidence the bottle is the NV one. `MATCH` is MC-whichone's sure path — exactly one
 * look-alike has the row's name (case and spacing aside), and its vintage
 * agrees by capture's `sameVintage` — and it leads the candidates. A row
 * with no vintage is therefore never `MATCH` to a wine, nor to a dated beer,
 * spirit or sake (F-1). Given a `maker` (R-336), "" for a blank one, only a
 * drink of the same maker is sure (`makerMatch`), or one with none where the
 * row has none; one by a plainly different maker is another drink, and no
 * look-alike at all (R-395), but for a draft that asks (`otherMakers`): the
 * row may have named it. Any other look-alike is `CHECK`; none is `NEW`.
 */
export const verdictOf = (
  rowIndex: number,
  name: string,
  vintage: number | typeof NON_VINTAGE | null,
  rows: readonly LookAlikeRow[],
  maker?: string | null,
  otherMakers = false,
): ImportMatchDto => {
  const byMaker = (row: LookAlikeRow): MakerMatch =>
    maker === undefined ? "SAME" : makerMatch(maker, row.brand);
  const agrees = (row: LookAlikeRow): boolean =>
    yearAgrees(row.item_type as ItemType, vintage, row.vintage);
  const kept = rows
    .filter((row) => isItemType(row.item_type))
    .filter((row) => otherMakers || byMaker(row) !== "OTHER")
    .filter((row) => vintage === null || agrees(row))
    .sort(
      (a, b) =>
        Number(b.score) - Number(a.score) ||
        MAKER_ORDER[byMaker(a)] - MAKER_ORDER[byMaker(b)] ||
        a.name.localeCompare(b.name) ||
        a.item_id.localeCompare(b.item_id),
    );
  if (kept.length === 0) return { rowIndex, status: "NEW", candidates: [] };
  const wanted = normalisedName(name);
  const exact = kept.filter(
    (row) => normalisedName(row.name) === wanted && byMaker(row) === "SAME",
  );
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
  { otherMakers = false }: { readonly otherMakers?: boolean } = {},
): Promise<readonly ImportMatchDto[]> => {
  requireRowCount(rows);
  requireRowIndexes(rows);
  const parsed = rows.map((row) => {
    const vintage = vintageYearOf(row.vintage, row.rowIndex);
    const nonVintage = row.nonVintage === true;
    requireOneYear(vintage, nonVintage, row.rowIndex);
    const year: number | typeof NON_VINTAGE | null = nonVintage
      ? NON_VINTAGE
      : vintage;
    return {
      rowIndex: row.rowIndex,
      name: nameOf(row.name, row.rowIndex),
      types:
        row.itemType === undefined || row.itemType === null
          ? ITEM_TYPES
          : [itemTypeOf(row.itemType, row.rowIndex)],
      vintage: year,
      maker:
        row.maker === undefined || row.maker === null
          ? row.maker
          : nameOf(row.maker, row.rowIndex, "maker"),
    };
  });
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
      found =
        row.vintage === NON_VINTAGE
          ? await lookAlikeRows(tx, row.name, row.types, LOOK_ALIKES_READ_NV)
          : await lookAlikeRows(tx, row.name, row.types, LOOK_ALIKES_READ, {
              vintage: row.vintage,
            });
      looked.set(key, found);
    }
    out.push(
      verdictOf(
        row.rowIndex,
        row.name,
        row.vintage,
        found,
        row.maker,
        otherMakers,
      ),
    );
  }
  return out;
};

/** A drink with unfinished bottles in the cellar. */
type HeldDrink = Pick<
  LookAlikeRow,
  "item_type" | "item_id" | "name" | "vintage" | "brand"
> & { readonly bottles: number };

const heldDrinks = async (
  tx: DbOrTx,
  cellarId: string,
): Promise<readonly HeldDrink[]> => {
  const arms = ITEM_TYPES.map((type) => {
    const item = ARCS.cellarItems.column(type, "ci");
    return sql`
      select ${type}::text as item_type, t.id::text as item_id, t.name,
             ${VINTAGE_READ_KEY[type] === null ? sql`null::text` : sql`t.vintage::text`} as vintage,
             (select b.name from public.item_brands ib
              join public.brands b on b.id = ib.brand_id
              where ${ARCS.itemBrands.column(type, "ib")} = t.id
              order by ib.is_primary desc, b.name asc limit 1) as brand,
             held.bottles
      from (
        select ${item} as id, count(*)::int as bottles
        from public.cellar_items ci
        where ci.cellar_id = ${cellarId}::uuid and ci.empty_at is null
          and ${item} is not null
        group by 1
      ) held
      join ${ITEM_TABLES[type]} t on t.id = held.id`;
  });
  return (await tx.execute<HeldDrink>(sql.join(arms, sql` union all `))).rows;
};

/**
 * VF-5: each verdict with what is already there, sure of its drink or not
 * (LB22): the unfinished bottles in this cellar of the row's name and year,
 * but those a plainly different maker made; and for a row that is no `MATCH`,
 * whether one of `userId`'s own drafts in To finish is such a drink. Never a
 * co-owner's draft: drafts are their owner's alone. A row with no name waits
 * already when a nameless draft of an import has all it does have (R-394).
 *
 * A row sent with no `maker` at all is answered as 1.12.0 is (LB18): only the
 * bottles of a `MATCH`, and a draft whoever made it.
 */
export const withWhatIsHere = async (
  tx: DbOrTx,
  cellarId: string,
  userId: string,
  rows: readonly ImportRowInput[],
  matches: readonly ImportMatchDto[],
): Promise<readonly ImportMatchDto[]> => {
  const held = new Map<string, HeldDrink[]>();
  for (const drink of await heldDrinks(tx, cellarId)) {
    const name = normalisedName(drink.name);
    held.set(name, [...(held.get(name) ?? []), drink]);
  }

  const drafts = await tx
    .select({
      name: itemOnboardings.displayName,
      maker: itemOnboardings.displayMaker,
      itemType: itemOnboardings.itemType,
      fields: itemOnboardings.draftFields,
      source: itemOnboardings.source,
      quantity: itemOnboardings.quantity,
    })
    .from(itemOnboardings)
    .where(
      and(
        eq(itemOnboardings.userId, userId),
        eq(itemOnboardings.status, "NEEDS_DETAILS"),
      ),
    );
  // By name; a year of `null` is a kind that keeps none.
  const waiting = new Map<
    string,
    {
      readonly year: string | null;
      readonly maker: string | null;
      readonly itemType: ItemType;
      readonly quantity: number;
    }[]
  >();
  for (const draft of drafts) {
    if (!isItemType(draft.itemType)) continue;
    const name = normalisedName(draft.name ?? "");
    if (name === "" && draft.source !== "import") continue;
    const key = VINTAGE_READ_KEY[draft.itemType];
    const { attributes, brandName } = (draft.fields ?? {}) as {
      attributes?: Record<string, unknown> | null;
      brandName?: string | null;
    };
    waiting.set(name, [
      ...(waiting.get(name) ?? []),
      {
        year: key === null ? null : yearText(vintageOf(attributes?.[key])),
        maker: brandName ?? draft.maker,
        itemType: draft.itemType,
        quantity: draft.quantity,
      },
    ]);
  }

  const byIndex = new Map(rows.map((row) => [row.rowIndex, row]));
  return matches.map((match) => {
    const row = byIndex.get(match.rowIndex);
    const name = normalisedName(row?.name ?? "");
    const sure = match.status === "MATCH" ? match.candidates[0]?.itemId : null;
    const maker = row?.maker;
    const mayBeBy = (theirs: string | null | undefined): boolean =>
      maker === undefined || makerMatch(maker, theirs) !== "OTHER";
    const asked = row?.nonVintage === true ? NON_VINTAGE : row?.vintage;
    const isIt = ({ item_type, item_id, vintage, brand }: HeldDrink) => {
      const type = item_type as ItemType;
      return maker === undefined
        ? item_id === sure
        : (row?.itemType ?? type) === type &&
            yearAgrees(type, asked ?? null, vintage) &&
            mayBeBy(brand);
    };
    const year = yearText(row?.vintage?.toString());
    return {
      ...match,
      inCellar: (held.get(name) ?? [])
        .filter(isIt)
        .reduce((sum, { bottles }) => sum + Number(bottles), 0),
      draftWaiting:
        match.status !== "MATCH" &&
        (waiting.get(name) ?? []).some(
          (draft) =>
            (draft.year === null || draft.year === year) &&
            (name === ""
              ? makerMatch(maker, draft.maker) === "SAME" &&
                (row?.itemType ?? draft.itemType) === draft.itemType &&
                (row?.quantity ?? draft.quantity) === draft.quantity
              : mayBeBy(draft.maker)),
        ),
    };
  });
};

/** A year as compared: a file's blank and a draft's NV are both no year. */
const yearText = (year: string | undefined): string =>
  year === undefined || year === NON_VINTAGE ? "" : year;

/* -------------------------------------------------------------------------- */
/* importItems                                                                 */
/* -------------------------------------------------------------------------- */

type ParsedWriteRow = {
  readonly rowIndex: number;
  readonly name: string;
  readonly vintage: number | null;
  readonly quantity: number;
} & (
  | { readonly itemId: string; readonly itemType: ItemType }
  // V2-1: a draft's kind may be nobody's yet.
  | { readonly itemId: null; readonly itemType: ItemType | null }
);

/** A row of a batch, checked and with its spacing tidied (`parseBatchRow`). */
export type ParsedBatchRow = Required<ImportBottleRow>;

/**
 * One row of an `IMPORT` batch. Only what no reader of a file could mean is
 * refused here, naming the row, and refuses its call: what the row lacks to go
 * in is its draft's to ask for, a name and a kind included (D13).
 */
export const parseBatchRow = (row: ImportBottleRow): ParsedBatchRow => {
  const words = (value: unknown, field: "name" | "maker"): string | null =>
    value === undefined || value === null
      ? null
      : nameOf(value, row.rowIndex, field) || null;
  const base = {
    ...row,
    name: words(row.name, "name"),
    maker: words(row.maker, "maker"),
  };
  // The old path's checks of the rest; a name it does ask for.
  const { itemId, itemType, vintage, quantity } = parseWriteRow({
    ...base,
    name: base.name ?? "-",
  });
  const nonVintage = row.nonVintage === true;
  requireOneYear(vintage, nonVintage, row.rowIndex);
  const style = row.style?.trim() || null;
  return {
    rowIndex: row.rowIndex,
    itemId,
    itemType,
    name: base.name,
    maker: base.maker,
    vintage,
    nonVintage,
    style,
    quantity,
    askWhichOne: row.askWhichOne === true,
  };
};

/** One call's rows, each `rowIndex` once. */
export const parseBatchRows = (
  rows: readonly ImportBottleRow[],
): readonly ParsedBatchRow[] => {
  requireRowCount(rows);
  requireRowIndexes(rows);
  return rows.map(parseBatchRow);
};

const parseWriteRow = (row: ImportWriteRow): ParsedWriteRow => {
  const name = nameOf(row.name, row.rowIndex);
  // The draft keeps it (VF-2); checked here, before any bottle is written.
  if (row.maker !== undefined && row.maker !== null) {
    nameOf(row.maker, row.rowIndex, "maker");
  }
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
  const rest = {
    rowIndex: row.rowIndex,
    name,
    vintage: vintageYearOf(row.vintage, row.rowIndex),
    quantity: row.quantity,
  };
  if (itemId !== null) {
    return {
      ...rest,
      itemId,
      itemType: itemTypeOf(row.itemType, row.rowIndex),
    };
  }
  return {
    ...rest,
    itemId,
    itemType:
      row.itemType === null ? null : itemTypeOf(row.itemType, row.rowIndex),
  };
};

/** The items the matched rows name that aren't there, as the kind they say. */
export const missingImportItems = async (
  tx: DbOrTx,
  rows: readonly {
    readonly itemId: string | null;
    readonly itemType: ItemType | null;
  }[],
): Promise<readonly { readonly type: ItemType; readonly id: string }[]> => {
  const byType = new Map<ItemType, Set<string>>();
  for (const row of rows) {
    if (row.itemId === null || row.itemType === null) continue;
    const ids = byType.get(row.itemType) ?? new Set<string>();
    ids.add(row.itemId);
    byType.set(row.itemType, ids);
  }
  const missing: { type: ItemType; id: string }[] = [];
  for (const [type, ids] of byType) {
    const table = ITEM_TABLES[type];
    const found = await tx
      .select({ id: table.id })
      .from(table)
      .where(inArray(table.id, [...ids]));
    const have = new Set(found.map((row) => String(row.id).toLowerCase()));
    for (const id of ids) {
      if (!have.has(id)) missing.push({ type, id });
    }
  }
  return missing;
};

/**
 * R-336: the rows whose item is another maker's than the one the row names,
 * by `rowIndex`. A client matched them on name and year, and nobody looked.
 */
export const rowsOfOtherMakers = async (
  tx: DbOrTx,
  rows: readonly ParsedBatchRow[],
): Promise<ReadonlySet<number>> => {
  const BRANDED = ARCS.itemBrands;
  const asked = rows.flatMap((row) =>
    row.itemId === null || row.itemType === null || row.maker === null
      ? []
      : [{ ...row, item: { type: row.itemType, id: row.itemId } }],
  );
  const makers = new Map<string, string>();
  for (const type of ITEM_TYPES) {
    const ids = asked.flatMap(({ item }) =>
      item.type === type ? [item.id] : [],
    );
    if (ids.length === 0) continue;
    const column = BRANDED.columns[type];
    const found = await tx
      .select({ id: column, name: brands.name })
      .from(itemBrands)
      .innerJoin(brands, eq(brands.id, itemBrands.brandId))
      .where(inArray(column, [...new Set(ids)]))
      // The one a look-alike is shown by: the primary, else the first by name.
      .orderBy(desc(itemBrands.isPrimary), asc(brands.name));
    for (const { id, name } of found) {
      const key = `${type}:${String(id).toLowerCase()}`;
      if (!makers.has(key)) makers.set(key, name);
    }
  }
  return new Set(
    asked.flatMap(({ rowIndex, maker, item }) =>
      makerMatch(maker, makers.get(`${item.type}:${item.id}`)) === "SAME"
        ? []
        : [rowIndex],
    ),
  );
};

/** Every matched row's item exists, as the kind the row says. */
const requireItemsExist = async (
  tx: DbOrTx,
  rows: readonly ParsedWriteRow[],
): Promise<void> => {
  const [first] = await missingImportItems(tx, rows);
  if (first !== undefined) {
    throw new NotFoundError(
      `${first.type.toLowerCase()} ${first.id} not found`,
    );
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
  /** The cellar and the (lower-cased) import the ids are derived from. */
  readonly cellarId: string;
  readonly importId: string;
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
        cellarItemIds: ids,
        draftId: null,
      });
    } else {
      toFinish += 1;
      out.push({
        rowIndex: row.rowIndex,
        cellarItemId: null,
        cellarItemIds: [],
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
    cellarId: input.cellarId,
    importId,
    bottles,
    result: { added: bottles.length, toFinish, rows: out },
  };
};

/** Bottle ids read a query on a replay: far under Postgres' 65,535 binds. */
const HELD_READ_BATCH = 5_000;

/** Every bottle id these rows may have written, at any quantity. */
const bottleIdsOf = (
  plan: ImportPlan,
  rows: readonly { readonly rowIndex: number }[],
): Map<string, { rowIndex: number; n: number }> => {
  const ids = new Map<string, { rowIndex: number; n: number }>();
  for (const { rowIndex } of rows) {
    for (let n = 0; n < IMPORT_QUANTITY_MAX; n += 1) {
      ids.set(importCellarItemId(plan.cellarId, plan.importId, rowIndex, n), {
        rowIndex,
        n,
      });
    }
  }
  return ids;
};

/**
 * F-38: whether an earlier call with this importId already wrote its
 * bottles. They are written in one transaction, so any one of them still
 * held anywhere (moves keep the id), or any of the call's drafts (opened
 * after the bottles, and discarded rather than deleted), means all were; a
 * replay then writes none, and a bottle removed since stays removed.
 *
 * A row that now opens a draft may have been sent matched before (Type it's
 * Close keeps its rows for To finish under the same importId), so its
 * bottles are looked for as well: the first answer may have been lost, and a
 * draft of a bottle already in the cellar would count it twice (R-242).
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
  const drafted = plan.result.rows.filter((row) => row.draftId !== null);
  if (drafted.length === 0) return false;
  const asBottles = [...bottleIdsOf(plan, drafted).keys()];
  for (let i = 0; i < asBottles.length; i += HELD_READ_BATCH) {
    const held = await tx
      .select({ id: cellarItems.id })
      .from(cellarItems)
      .where(inArray(cellarItems.id, asBottles.slice(i, i + HELD_READ_BATCH)))
      .limit(1);
    if (held.length > 0) return true;
  }
  const draftIds = drafted.flatMap((row) =>
    row.draftId === null ? [] : [row.draftId],
  );
  const opened = await tx
    .select({ id: itemOnboardings.id })
    .from(itemOnboardings)
    .where(inArray(itemOnboardings.id, draftIds))
    .limit(1);
  return opened.length > 0;
};

/**
 * F-62, F-75 (FR-10): what a replayed page answers. The replay rule stays per
 * page (F-38), so a row edited after a failed try is not written; the answer
 * says, per row, what the cellar holds of it rather than what the page asked.
 *
 * Each row's held bottles are read at every index a row may have (a quantity
 * is at most `IMPORT_QUANTITY_MAX`), anywhere (a move keeps the id, F-3). A
 * matched row landed when what is held is what it sends: every held bottle
 * is its item, and the held run ends at its quantity (a lower one means the
 * earlier try sent fewer, a higher one more). It then names its first held
 * bottle and counts them. A row whose held bottles differ (another item, a
 * raised or lowered quantity) names none, and so does an unmatched row with
 * a bottle held from an earlier try: it was already sent, and opening its
 * draft as well would be a write a replay does not make. The client names
 * every row that names nothing as not added.
 */
export const heldImportResult = async (
  tx: DbOrTx,
  plan: ImportPlan,
): Promise<ImportCellarItemsResultDto> => {
  const indexOf = bottleIdsOf(plan, plan.result.rows);
  const ITEMS = ARCS.cellarItems;
  const ids = [...indexOf.keys()];
  const heldByRow = new Map<
    number,
    { id: string; n: number; item: string | null }[]
  >();
  for (let i = 0; i < ids.length; i += HELD_READ_BATCH) {
    const read = await tx
      .select({
        id: cellarItems.id,
        ...Object.fromEntries(
          ITEM_TYPES.map((type) => [
            ITEMS.properties[type],
            ITEMS.columns[type],
          ]),
        ),
      })
      .from(cellarItems)
      .where(inArray(cellarItems.id, ids.slice(i, i + HELD_READ_BATCH)));
    for (const row of read) {
      const id = String(row.id).toLowerCase();
      const at = indexOf.get(id);
      if (at === undefined) continue;
      const ref = ITEMS.refOf(row);
      const held = heldByRow.get(at.rowIndex) ?? [];
      held.push({
        id,
        n: at.n,
        item: ref === null ? null : `${ref.type}:${ref.id.toLowerCase()}`,
      });
      heldByRow.set(at.rowIndex, held);
    }
  }
  const sent = new Map<number, { item: string; quantity: number }>();
  for (const bottle of plan.bottles) {
    const was = sent.get(bottle.rowIndex);
    sent.set(bottle.rowIndex, {
      item: `${bottle.item.type}:${bottle.item.id.toLowerCase()}`,
      quantity: (was?.quantity ?? 0) + 1,
    });
  }
  let added = 0;
  let toFinish = 0;
  const rows = plan.result.rows.map((row): ImportedRowDto => {
    const held = (heldByRow.get(row.rowIndex) ?? []).sort((a, b) => a.n - b.n);
    const asSent = sent.get(row.rowIndex);
    if (asSent === undefined) {
      // Unmatched now: a draft, unless the row was sent matched before.
      if (held.length > 0 || row.draftId === null) {
        return {
          ...row,
          cellarItemId: null,
          cellarItemIds: [],
          draftId: null,
        };
      }
      toFinish += 1;
      return row;
    }
    const last = held.at(-1);
    const landed =
      last !== undefined &&
      last.n + 1 === asSent.quantity &&
      held.every((bottle) => bottle.item === asSent.item);
    if (!landed) {
      return { ...row, cellarItemId: null, cellarItemIds: [], draftId: null };
    }
    added += held.length;
    return {
      ...row,
      cellarItemId: held[0]?.id ?? null,
      cellarItemIds: held.map((bottle) => bottle.id),
    };
  });
  return { added, toFinish, rows };
};

/**
 * The catalogue items a name looks like: MC-whichone's lookup (H-44), shared
 * by `ItemOnboardingActor` ("Which one?") and `CellarActor.importMatches`
 * (J-44), so an imported row is matched by the same rule a photo's read is.
 *
 * A direct read of the item tables, which neither actor owns: reading is not
 * writing (§1.1), and an `ItemSearchActor` call would be an entity →
 * collection edge §8.5 does not allow. Items carry no privacy column, so every
 * signed-in viewer may see each one. No model call: pg_trgm only.
 */
import type { ItemType } from "@cellar-assistant/contracts";
import { NON_VINTAGE } from "@cellar-assistant/contracts";
import { sql } from "@cellar-assistant/db/orm";
import { foldText } from "./cellar-search.ts";
import type { DbOrTx } from "./db.ts";
import { ITEM_TABLES } from "./item-bindings.ts";

/**
 * `pg_trgm.strict_word_similarity_threshold` for the look-alike lookup: the
 * read's name has to match a run of whole words in the item's name at least
 * this well. Item search's lexical arm uses the same value
 * (`LEXICAL_THRESHOLD`), so "Which one?" offers what a search for the name
 * would have found first.
 */
export const CANDIDATE_WORD_THRESHOLD = 0.5;

export type LookAlikeRow = {
  readonly item_type: string;
  readonly item_id: string;
  readonly name: string;
  readonly score: number;
  /** The item's vintage column as text (`2015-01-01`, `2015`), or `null`. */
  readonly vintage?: string | null;
  /** The item's primary brand's name, or `null` (the duplicate check's text). */
  readonly brand?: string | null;
  /** The kind's style columns joined (`STYLE_SQL`), or `null`. */
  readonly style?: string | null;
};

/**
 * Each kind's style columns, as one text for the duplicate check: what tells
 * two items of the same house apart besides the name and vintage. No item
 * table has a size column, so no size is sent.
 */
const STYLE_SQL: Readonly<Record<ItemType, ReturnType<typeof sql>>> = {
  WINE: sql`nullif(concat_ws(', ', t.variety::text, t.style::text), '')`,
  BEER: sql`t.style::text`,
  SPIRIT: sql`nullif(concat_ws(', ', t.type::text, t.style::text), '')`,
  SAKE: sql`nullif(concat_ws(', ', t.type::text, t.category::text), '')`,
  COFFEE: sql`nullif(concat_ws(', ', t.roast_level::text, t.process::text), '')`,
  TEA: sql`nullif(concat_ws(', ', t.category::text, t.form::text), '')`,
};

/** `item_brands`' column naming each kind's item. */
const ITEM_BRAND_COLUMN: Readonly<Record<ItemType, ReturnType<typeof sql>>> = {
  WINE: sql`ib.wine_id`,
  BEER: sql`ib.beer_id`,
  SPIRIT: sql`ib.spirit_id`,
  COFFEE: sql`ib.coffee_id`,
  SAKE: sql`ib.sake_id`,
  TEA: sql`ib.tea_id`,
};

/**
 * The read's key for each kind's vintage, and the item column it compares
 * with — `null` for the two kinds with no vintage. The client's quick-add
 * (`OnboardingWizard/catalog-match.ts`, `VINTAGE_KEY`) uses the same table.
 */
export const VINTAGE_READ_KEY: Readonly<Record<ItemType, string | null>> = {
  WINE: "vintage",
  BEER: "vintage",
  SPIRIT: "vintage",
  SAKE: "vintageYear",
  COFFEE: null,
  TEA: null,
};

const NON_VINTAGE_TEXT = /^(n\.?\s*v\.?|non[-\s]?vintage|multi[-\s]?vintage)$/i;

/** A year, or "NV" — `undefined` for anything else (catalog-match's `vintageOf`). */
export const vintageOf = (value: unknown): string | undefined => {
  if (typeof value === "number" && Number.isInteger(value)) {
    return vintageOf(String(value));
  }
  if (typeof value !== "string") return undefined;
  if (NON_VINTAGE_TEXT.test(value.trim())) return NON_VINTAGE;
  const year = value.trim().slice(0, 4);
  return /^\d{4}$/.test(year) ? year : undefined;
};

/**
 * MC-whichone's vintage rule, the client's `sameVintage` (catalog-match.ts):
 * the same year, or both NV — NV is never a dated bottle, nor a dated one NV.
 * A wine's `NULL` vintage is NV (X19), and a wine read with no vintage at all
 * matches nothing: it is not evidence the bottle is the NV one. A beer,
 * spirit or sake also matches when neither side has one; coffee and tea
 * have no vintage to compare.
 */
export const sameVintage = (
  type: ItemType,
  read: Record<string, unknown>,
  itemVintage: string | null | undefined,
): boolean => {
  const key = VINTAGE_READ_KEY[type];
  if (key === null) return true;
  const ours = vintageOf(read[key]);
  if (type === "WINE" && ours === undefined) return false;
  const theirs =
    itemVintage === null || itemVintage === undefined
      ? type === "WINE"
        ? NON_VINTAGE
        : undefined
      : vintageOf(itemVintage);
  return ours === theirs;
};

/** A name as compared for "the same name": spacing, case and accents aside. */
export const normalisedName = (name: string): string =>
  foldText(name.trim().replace(/\s+/g, " "));

/**
 * The items of `types` whose name has `name` as a run of whole words, scored
 * by the mean of `strict_word_similarity` and whole-string `similarity`, best
 * first, at most `limit`. Given `options.vintage`, the items of that year
 * read ahead of the rest, so a name with more vintages than `limit` still
 * answers the asked one (F-4). Sets the threshold for the caller's
 * transaction only, so run it inside one.
 */
export const lookAlikeRows = async (
  tx: DbOrTx,
  name: string,
  types: readonly ItemType[],
  limit: number,
  options: { readonly vintage?: number | null } = {},
): Promise<readonly LookAlikeRow[]> => {
  const phrase = name.trim();
  if (phrase.length === 0 || types.length === 0) return [];
  const year =
    options.vintage === null || options.vintage === undefined
      ? null
      : String(options.vintage);
  await tx.execute(sql`
    select set_config('pg_trgm.strict_word_similarity_threshold',
                      ${String(CANDIDATE_WORD_THRESHOLD)}, true)
  `);
  const arms = sql.join(
    types.map(
      (type) => sql`
        select ${type}::text as item_type, t.id::text as item_id, t.name as name,
               ${VINTAGE_READ_KEY[type] === null ? sql`null::text` : sql`t.vintage::text`} as vintage,
               (select b.name from item_brands ib join brands b on b.id = ib.brand_id
                where ${ITEM_BRAND_COLUMN[type]} = t.id
                order by ib.is_primary desc, b.name asc limit 1) as brand,
               ${STYLE_SQL[type]} as style,
               ((strict_word_similarity(public.fold_accents(${phrase}), public.fold_accents(t.name))
                 + similarity(public.fold_accents(${phrase}), public.fold_accents(t.name))) / 2)::float8 as score
        from ${ITEM_TABLES[type]} t
        where public.fold_accents(${phrase}) <<% public.fold_accents(t.name)`,
    ),
    sql` union all `,
  );
  const { rows } = await tx.execute<LookAlikeRow>(sql`
    select item_type, item_id, name, vintage, brand, style, score
    from (${arms}) look_alikes
    order by ${year === null ? sql`` : sql`(left(vintage, 4) = ${year}) is true desc, `}score desc, name asc, item_id asc
    limit ${limit}
  `);
  return rows;
};

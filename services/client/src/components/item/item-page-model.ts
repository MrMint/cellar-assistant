/**
 * X09 — the one item page, as data: the taste header's three numbers, the
 * fact sheet for all six types, "Your bottles", the producer heading, and
 * which recipes the page lists beside "Cocktails with this".
 *
 * Plain module (no `"use client"`, no React): the server page and the client
 * leaves both import it, and every rule here is a unit test
 * (`item-page-model.test.ts`) rather than a render.
 *
 * Grounded numbers only (design §3.7, the roadmap's "no invented numbers"): every
 * figure on the page is a count or an average of rows somebody wrote. No
 * match percentage, no estimate, and a missing number is said in words.
 */

import {
  type BlockNoun,
  type BottleBlock,
  bottleBlock,
  bottleState,
  countOf,
} from "@/components/cellar/bottle-state";
import { cellarNoun } from "@/components/cellar/list/model";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  formatAsPercentage,
  formatEnum,
  formatItemVintage,
  formatVintage,
} from "@/utilities";
import {
  formatBeerStyle,
  formatCountry,
  formatSpiritType,
  formatWineStyle,
  formatWineVariety,
} from "@/utilities/formatters";
import {
  type Characteristic,
  type ItemAttributesSource,
  type ItemCoreSource,
  itemCharacteristics,
} from "./adapter";
import type { ItemRecipeIngredient } from "./ItemRecipes";

/* -------------------------------------------------------------------------- */
/* The taste header: You · Friends · Everyone                                  */
/* -------------------------------------------------------------------------- */

export type ScoreSummary = {
  readonly average: number | null;
  readonly count: number;
};

export type TasteCell = {
  readonly key: "you" | "friends" | "everyone";
  /** The overline: "You", "Friends", "Everyone". */
  readonly label: string;
  /** The number, or null when there is none to show. */
  readonly value: number | null;
  /** What the number is made of, or why there is none — always words. */
  readonly note: string;
  /** Where a tap goes on the page. */
  readonly href: `#${string}`;
};

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/**
 * The three cells, always three and always in this order, so the header
 * never reflows as numbers arrive. "You" is your review's score — the one
 * rating per item (D5), not an average of your logs. "Friends" and
 * "Everyone" are averages with the count beside them, so 5.0 from one
 * person never reads like 4.6 from forty.
 */
export const tasteCells = ({
  mine,
  friends,
  everyone,
}: {
  mine: number | null;
  friends: ScoreSummary;
  everyone: ScoreSummary;
}): readonly TasteCell[] => [
  {
    key: "you",
    label: "You",
    value: mine,
    note: mine === null ? "Rate it" : "Your rating",
    href: "#your-review",
  },
  {
    key: "friends",
    label: "Friends",
    value: friends.count > 0 ? friends.average : null,
    note:
      friends.count > 0
        ? plural(friends.count, "friend", "friends")
        : "No friends' ratings",
    href: "#reviews",
  },
  {
    key: "everyone",
    label: "Everyone",
    value: everyone.count > 0 ? everyone.average : null,
    note:
      everyone.count > 0
        ? plural(everyone.count, "rating", "ratings")
        : "No ratings yet",
    href: "#reviews",
  },
];

/* -------------------------------------------------------------------------- */
/* The fact sheet, for all six types                                           */
/* -------------------------------------------------------------------------- */

export type Fact = { readonly label: string; readonly value: string };

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;
const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const facts = (
  rows: readonly { label: string; value: string | number | undefined }[],
): Fact[] =>
  rows.flatMap((row) =>
    row.value === undefined || row.value === ""
      ? []
      : [{ label: row.label, value: String(row.value) }],
  );

const fromCharacteristics = (rows: readonly Characteristic[]): Fact[] =>
  rows.map((row) => ({
    label: sentence(row.label) ?? row.label,
    value:
      typeof row.value === "string"
        ? (sentence(row.value) ?? row.value)
        : String(row.value),
  }));

/**
 * The About card's values in sentence case, as the board writes them
 * ("Loose leaf", "Medium roast"): the enum formatters title-case every word.
 * Only for words the app spells itself; names (regions, varieties,
 * makers) keep their own capitals.
 */
export const sentence = (value: string | undefined): string | undefined =>
  value === undefined || value === ""
    ? value
    : value.charAt(0).toUpperCase() +
      value
        .slice(1)
        .replace(
          /\b([A-Z])([a-z]+)/g,
          (_, first: string, rest: string) => `${first.toLowerCase()}${rest}`,
        );

/**
 * What the item *is*, one labelled row per recorded attribute, for every
 * type — the old page had a card of chips for sake and tea and only a
 * subtitle for the other four. Nothing unrecorded is shown, and nothing is
 * estimated: an empty attribute is simply not a row. Sake and tea keep their
 * restored labels and order (`itemCharacteristics`), with region and country
 * added, since their subtitle was the only place those appeared.
 */
export const itemFacts = (
  type: ApiItemType,
  core: ItemCoreSource,
  attributes: ItemAttributesSource,
): Fact[] => {
  const country = formatCountry(core.country);
  const abv = formatAsPercentage(num(attributes.alcoholContentPercentage));
  switch (type) {
    case "WINE":
      return facts([
        {
          label: "Style",
          value: sentence(formatWineStyle(str(attributes.wineStyle))),
        },
        {
          label: "Variety",
          value: formatWineVariety(str(attributes.variety)),
        },
        { label: "Region", value: str(attributes.region) },
        { label: "Strength", value: abv },
        { label: "Country", value: country },
        {
          label: "Vintage",
          value: formatItemVintage(
            "WINE",
            attributes.vintage === null ? null : str(attributes.vintage),
          ),
        },
        {
          label: "Designation",
          value: formatEnum(str(attributes.specialDesignation)),
        },
        { label: "Vineyard", value: str(attributes.vineyardDesignation) },
      ]);
    case "BEER":
      return facts([
        {
          label: "Style",
          value: sentence(formatBeerStyle(str(attributes.beerStyle))),
        },
        { label: "Strength", value: abv },
        { label: "Country", value: country },
        { label: "IBU", value: num(attributes.internationalBitternessUnit) },
        { label: "Vintage", value: formatVintage(str(attributes.vintage)) },
      ]);
    case "SPIRIT":
      return facts([
        {
          label: "Type",
          value: formatSpiritType(str(attributes.spiritType)),
        },
        { label: "Style", value: sentence(str(attributes.spiritStyle)) },
        { label: "Strength", value: abv },
        { label: "Country", value: country },
        { label: "Vintage", value: formatVintage(str(attributes.vintage)) },
      ]);
    case "COFFEE":
      return facts([
        {
          label: "Roast",
          value: sentence(formatEnum(str(attributes.roastLevel))),
        },
        {
          label: "Species",
          value: sentence(formatEnum(str(attributes.species))),
        },
        {
          label: "Cultivar",
          value: sentence(formatEnum(str(attributes.cultivar))),
        },
        {
          label: "Process",
          value: sentence(formatEnum(str(attributes.process))),
        },
        { label: "Country", value: country },
      ]);
    case "SAKE":
      return [
        ...fromCharacteristics(itemCharacteristics("SAKE", attributes)),
        ...facts([
          { label: "Amino acid", value: num(attributes.aminoAcid) },
          { label: "Region", value: str(attributes.region) },
          { label: "Country", value: country },
        ]),
      ];
    case "TEA":
      return [
        ...fromCharacteristics(itemCharacteristics("TEA", attributes)),
        ...facts([
          { label: "Region", value: str(attributes.region) },
          { label: "Country", value: country },
        ]),
      ];
  }
};

/* -------------------------------------------------------------------------- */
/* One producer heading per type                                               */
/* -------------------------------------------------------------------------- */

/**
 * Who makes it, in the word each type's world uses — the same word on the
 * item page and the bottle page (they used to disagree: "Wine Brands" on
 * one, "Wineries" on the other). The words follow the brand types the
 * catalog infers (`PRODUCER_OF` in `brand/adapter.ts`), in plain English
 * for sake's kura.
 */
export const PRODUCER_TITLE = {
  WINE: { one: "Winery", many: "Wineries" },
  BEER: { one: "Brewery", many: "Breweries" },
  SPIRIT: { one: "Distillery", many: "Distilleries" },
  COFFEE: { one: "Roaster", many: "Roasters" },
  SAKE: { one: "Brewery", many: "Breweries" },
  TEA: { one: "Tea house", many: "Tea houses" },
} as const satisfies Record<ApiItemType, { one: string; many: string }>;

/** The producer section's heading for `count` linked brands. */
export const producerTitle = (type: ApiItemType, count: number): string =>
  count > 1 ? PRODUCER_TITLE[type].many : PRODUCER_TITLE[type].one;

/* -------------------------------------------------------------------------- */
/* Your bottles                                                                */
/* -------------------------------------------------------------------------- */

/** One of the viewer's bottles of this item (`Item.myBottles`). */
export type YourBottle = {
  readonly id: string;
  readonly cellarId: string;
  /** Null when the cellar could not be read back (it is still yours). */
  readonly cellarName: string | null;
  readonly openAt: string | null;
  readonly emptyAt: string | null;
  readonly percentageRemaining: number;
  /**
   * F-150 (H-125): the level kept through a finish, which Put back restores;
   * null when nothing was kept (or the read did not say).
   */
  readonly levelBeforeEmpty?: number | null;
  /** When it went into the cellar: the row's "Added Nov 3" (H5-44). */
  readonly createdAt?: string | null;
  /** Where in the cellar it sits ("Rack A"), when you said (H5-44). */
  readonly location?: string | null;
  /** The owner's own dates: the row's Added, and the drink window's line. */
  readonly acquiredOn?: string | null;
  readonly packagedOn?: string | null;
  readonly drinkFrom?: string | null;
  readonly drinkUntil?: string | null;
};

/**
 * The row's state line: "Open · 60% left", "Sealed", "Finished" — the
 * BottleCard's rules (`cellar/bottle-state.ts`: finished wins; a level below
 * full counts as open even without `openAt`), with the level spelled out
 * since the row has no bar of its own. No dates, so the server and the
 * browser print the same words.
 */
export const bottleStateLine = (bottle: {
  readonly openAt: string | null;
  readonly emptyAt: string | null;
  readonly percentageRemaining: number;
}): string => {
  const state = bottleState(bottle, null);
  return state.kind === "open"
    ? `Open · ${Math.round(state.level)}% left`
    : state.label;
};

/** "Your bottles" heading count: "2 bottles" — bottles, not cellars (D13). */
export const bottlesCountLabel = (count: number): string | null =>
  count === 0 ? null : plural(count, "bottle", "bottles");

/**
 * The bottle a drink is logged from by default: the selected bottle when it
 * is yours and still in the cellar, else your one open bottle, else none —
 * two open bottles is a question, not a guess.
 */
export const defaultLogBottle = (
  bottles: readonly YourBottle[],
  selectedId: string | null,
): YourBottle | null => {
  const selected =
    selectedId === null
      ? undefined
      : bottles.find((bottle) => bottle.id === selectedId);
  if (selected !== undefined) {
    return selected.emptyAt === null ? selected : null;
  }
  const open = bottles.filter(
    (bottle) => bottleState(bottle, null).kind === "open",
  );
  return open.length === 1 ? (open[0] ?? null) : null;
};

/**
 * The bottle the menu's Delete takes when the URL names none of yours: the
 * bottle block's lead, your next-up bottle here (H5-46, H5-143). The page
 * and the desktop pane both hand it to `ItemMenu` (H5-179).
 */
export const menuNextUp = (
  type: ApiItemType,
  bottles: readonly YourBottle[],
): {
  id: string;
  cellarId: string;
  isOwner: true;
  openAt: string | null;
  emptyAt: string | null;
  percentageRemaining: number;
  location: string | null;
} | null => {
  const lead = bottleBlock(type, bottles).lead;
  if (lead === null) return null;
  return {
    id: lead.id,
    cellarId: lead.cellarId,
    isOwner: true,
    openAt: lead.openAt,
    emptyAt: lead.emptyAt,
    percentageRemaining: lead.percentageRemaining,
    location: lead.location ?? null,
  };
};

/** An item's bottles in one of your cellars, as the server counts them. */
export type CellarCount = {
  readonly cellarId: string;
  readonly sealed: number;
  readonly open: number;
};

/**
 * The bottle block of an item with more bottles than were read (R-399): its
 * numbers from `counts`, and with none yet (null) no number at all. A group
 * that may go on past the last row read says so ("50+ beers"). `names` are
 * your cellars', for one with none of its bottles among the rows.
 */
export const countedBlock = (
  block: BottleBlock,
  counts: readonly CellarCount[] | null,
  noun: BlockNoun,
  names: ReadonlyMap<string, string>,
): BottleBlock => {
  const { lead } = block;
  const leadIsSealed =
    lead !== null && bottleState(lead, null).kind === "sealed";
  const sealed = counts?.reduce((sum, count) => sum + count.sealed, 0) ?? 0;

  const sealedRead = new Map<string, number>();
  const lastSealed = new Map<string, number>();
  block.rows.forEach((row, index) => {
    const cellarId = row.bottles[0]?.cellarId;
    if (row.kind !== "sealed" || cellarId === undefined) return;
    sealedRead.set(
      cellarId,
      (sealedRead.get(cellarId) ?? 0) + row.bottles.length,
    );
    lastSealed.set(cellarId, index);
  });
  const isShort = (cellarId: string): boolean =>
    counts === null ||
    (counts.find((count) => count.cellarId === cellarId)?.sealed ?? 0) >
      (sealedRead.get(cellarId) ?? 0);

  const known = new Map(block.cellars.map((cellar) => [cellar.id, cellar]));
  const inOrder =
    counts === null
      ? []
      : [
          ...block.cellars.flatMap(
            ({ id }) => counts.find((count) => count.cellarId === id) ?? [],
          ),
          ...counts.filter(({ cellarId }) => !known.has(cellarId)),
        ];
  return {
    ...block,
    status: !leadIsSealed
      ? block.status
      : sealed > 1
        ? `${sealed} sealed`
        : "Sealed",
    rows: block.rows.map((row, index) => {
      const cellarId = row.bottles[0]?.cellarId ?? "";
      return row.bottles.length > 1 &&
        lastSealed.get(cellarId) === index &&
        isShort(cellarId)
        ? { ...row, title: `${row.bottles.length}+ ${noun.many}` }
        : row;
    }),
    cellars:
      counts === null
        ? block.cellars.map((cellar) => ({ ...cellar, count: "" }))
        : inOrder.map((count) => ({
            id: count.cellarId,
            name:
              known.get(count.cellarId)?.name ??
              names.get(count.cellarId) ??
              "Your cellar",
            count: countOf(noun, count.sealed + count.open),
          })),
  };
};

/** What you hold: the bottles still in a cellar, not the finished rows. */
export const heldCount = (bottles: readonly YourBottle[]): number =>
  bottles.filter((bottle) => bottle.emptyAt === null).length;

/* -------------------------------------------------------------------------- */
/* Recipes                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * "Cocktails with this" (X14) already lists every cocktail that uses the
 * item or its kind, judged against the viewer's bar, on all six types — so
 * the restored "Used in Recipes" keeps only what that section cannot show:
 * the **food** recipes that cook with this exact item. Spirits get them too
 * now; the old page fetched and dropped them for beer, spirit and coffee.
 */
export const cookingRecipes = (
  recipes: readonly ItemRecipeIngredient[],
): ItemRecipeIngredient[] =>
  recipes.filter((ingredient) => ingredient.recipe.type === "food");

/* -------------------------------------------------------------------------- */
/* RA-11's check card: the label read's guesses, one at a time                 */
/* -------------------------------------------------------------------------- */

/** One guess the check card asks about: "Style · Geuze". */
export type CheckField = {
  /** As the server names it in `unconfirmedFields` (sent back verbatim). */
  readonly key: string;
  readonly label: string;
  readonly value: string;
};

/** "alcohol_content_percentage" and "alcoholContentPercentage" alike. */
const word = (key: string): string => key.replace(/[_\s-]/g, "").toLowerCase();

const CHECK_LABEL: Readonly<Record<string, string>> = {
  name: "Name",
  brandname: "Maker",
  country: "Country",
  vintage: "Vintage",
  winestyle: "Style",
  beerstyle: "Style",
  spiritstyle: "Style",
  style: "Style",
  spirittype: "Type",
  variety: "Variety",
  region: "Region",
  alcoholcontentpercentage: "Strength",
  category: "Style",
  form: "Form",
  roastlevel: "Roast",
  process: "Process",
  saketype: "Type",
};

/** "polishingRatio" → "Polishing ratio": a key no table names. */
const keyLabel = (key: string): string => {
  const spaced = key
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/** A stored enum ("LOOSE_LEAF") in the card's words ("Loose leaf"). */
const checkValue = (key: string, value: unknown): string | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return word(key) === "alcoholcontentpercentage"
      ? formatAsPercentage(value)
      : String(value);
  }
  if (typeof value !== "string" || value.trim() === "") return undefined;
  if (word(key) === "country") return formatCountry(value) ?? value;
  return /^[A-Z0-9_]+$/.test(value) ? sentence(formatEnum(value)) : value;
};

/**
 * RA-11 (ADD-68): what the item page's check card asks, in order — each
 * field the label read guessed (`Item.unconfirmedFields`) that still holds a
 * value, labelled as About labels it. A guess with no value left is not a
 * question this card can ask ("Looks right" about nothing), so it drops out;
 * the edit form still marks it.
 */
export const checkFields = (
  unconfirmed: readonly string[],
  core: { name: string; country?: string | null },
  attributes: ItemAttributesSource,
  maker: string | null,
): CheckField[] =>
  unconfirmed.flatMap((key) => {
    const w = word(key);
    const raw =
      w === "name"
        ? core.name
        : w === "brandname"
          ? maker
          : w === "country"
            ? core.country
            : Object.entries(attributes).find(([k]) => word(k) === w)?.[1];
    const value = checkValue(key, raw);
    return value === undefined
      ? []
      : [{ key, label: CHECK_LABEL[w] ?? keyLabel(key), value }];
  });

/**
 * The one write "Looks right" makes: `updateItem` with this guess in
 * `confirmedFields` and nothing in `input`, so no value changes. Null for a
 * field that is not among the item's guesses — the card never confirms
 * something the label read did not guess.
 */
export const confirmCheckVariables = (
  item: { itemId: string; type: ApiItemType; unconfirmed: readonly string[] },
  key: string,
): {
  itemId: string;
  type: ApiItemType;
  confirmedFields: string[];
  input: Record<string, never>;
} | null =>
  item.unconfirmed.includes(key)
    ? {
        itemId: item.itemId,
        type: item.type,
        confirmedFields: [key],
        input: {},
      }
    : null;

/* -------------------------------------------------------------------------- */
/* RSH-10's pager: Previous / Next through the shelf you came from             */
/* -------------------------------------------------------------------------- */

/** A neighbour on the shelf, as the pager's tile draws it. */
export type PagerStop = {
  readonly name: string;
  readonly href: string;
  readonly type: ApiItemType;
  readonly photoUrl: string | null;
  readonly photoPlaceholder: string | null;
};

export type ShelfPager = {
  /** "20 of 26 bottles · A–Z" (Q-26: the pager walks tiles; F-161's noun). */
  readonly line: string;
  readonly previous: PagerStop | null;
  readonly next: PagerStop | null;
};

/**
 * MC-pager (RSH-10): where this item sits on the shelf it was opened from,
 * in the order the shelf drew (`sections`, already arranged), and its
 * neighbours — each linked with the same `from`/`sort`, so the pager keeps
 * walking. The tile is found by its lead bottle on a bottle's URL, else by
 * the item. Null when it is not on that shelf (it moved, or the link is
 * stale): then there is no pager, never a wrong one.
 */
export const shelfPager = (
  sections: readonly {
    readonly bottles: readonly {
      readonly key: string;
      readonly itemId: string;
      readonly type: ApiItemType;
      readonly name: string;
      readonly href: string;
      readonly photoUrl: string | null;
      readonly photoPlaceholder: string | null;
      /** ×N: how many identical bottles the tile stands for. */
      readonly count?: number;
    }[];
  }[],
  at: { readonly itemId: string; readonly bottleId: string | null },
  link: (href: string) => string,
  sortWord: string,
): ShelfPager | null => {
  const seen = new Set<string>();
  const tiles = sections
    .flatMap((section) => section.bottles)
    .filter((tile) => {
      if (seen.has(tile.key)) return false;
      seen.add(tile.key);
      return true;
    });
  const byBottle =
    at.bottleId === null
      ? -1
      : tiles.findIndex((tile) => tile.key === at.bottleId);
  const index =
    byBottle >= 0
      ? byBottle
      : tiles.findIndex((tile) => tile.itemId === at.itemId);
  if (index < 0) return null;
  const stop = (i: number): PagerStop | null => {
    const tile = tiles[i];
    return tile === undefined
      ? null
      : {
          name: tile.name,
          href: link(tile.href),
          type: tile.type,
          photoUrl: tile.photoUrl,
          photoPlaceholder: tile.photoPlaceholder,
        };
  };
  // F-161 (W2-7): the shelf's own count noun, never "items". F-196: and
  // its own count — bottles, not tiles: a ×2 tile is two bottles, so the
  // total is the shelf's "27 bottles" and the place is this tile's first.
  const [one, many] = cellarNoun(tiles.map((tile) => tile.type));
  const bottlesIn = (tile: { readonly count?: number }) =>
    Math.max(1, tile.count ?? 1);
  const total = tiles.reduce((sum, tile) => sum + bottlesIn(tile), 0);
  const place =
    tiles.slice(0, index).reduce((sum, tile) => sum + bottlesIn(tile), 0) + 1;
  return {
    line: `${place} of ${total} ${total === 1 ? one : many} · ${sortWord}`,
    previous: stop(index - 1),
    next: stop(index + 1),
  };
};

/**
 * About's Maker row (H5-47): the maker's name and its page, `/makers/<id>`
 * (L19, H-25 — never the `/brands/` redirect). Null with no maker.
 */
export const makerLink = (
  producer: { readonly brandId: string; readonly name: string } | null,
): { name: string; href: string } | null =>
  producer === null
    ? null
    : { name: producer.name, href: `/makers/${producer.brandId}` };

/**
 * MC-pager: the shelf a tile link names (`?from=<cellarId>&sort=<sort>`),
 * or nulls. Only a single, non-empty value counts.
 */
export const shelfOrigin = (
  params: Record<string, string | string[] | undefined>,
): {
  from: string | null;
  sort: string | null;
  fromListId: string | null;
  startPhoto: boolean;
} => {
  const one = (value: string | string[] | undefined) =>
    typeof value === "string" && value !== "" ? value : null;
  return {
    from: one(params.from),
    sort: one(params.sort),
    // FR-16 (H5-153): the list it was opened from, so its rank leads Your
    // rank on the first render (F-122), not only after mount.
    fromListId: one(params.list),
    // H5-164: a list's "Add a photo" link (`?photo=1`) opens the camera.
    startPhoto: params.photo === "1",
  };
};

/**
 * The hero's one meta line (CEL-69, ITM-65): "2019 · Zinfandel · 14.5% ·
 * Ridge" — year, style and strength first, the maker last. Country and region
 * are About's. Blank phrases and a maker the phrases already name drop out.
 */
export const heroMetaLine = (
  phrases: readonly (string | null | undefined)[],
  maker: string | null,
): string => {
  const shown = phrases.filter(
    (phrase): phrase is string =>
      phrase !== null &&
      phrase !== undefined &&
      phrase.trim() !== "" &&
      phrase !== maker,
  );
  return (maker === null ? shown : [...shown, maker]).join(" · ");
};

/**
 * New API shapes → the old item components' props.
 *
 * The six `82450ad1:src/components/{wine,…}/{T}Details.tsx` and
 * `Cellar{T}Details.tsx` built their children's props inline from query
 * rows (`formatVintage(coreData.vintage)`, `x.cellar.co_owners.map(…)`); this
 * is those mappings, lifted out so they are unit-tested, over the fields in
 * `./fragments.ts`.
 *
 * Plain module (no `"use client"`): server pages and client leaves both
 * import it. Inputs are structural, so a test can feed them without a
 * GraphQL round trip.
 */

import type { PlateStyleFields } from "@/components/app/LabelPlate";
import { inferBrandType } from "@/components/brand/adapter";
import { homeCellarIdOf } from "@/components/capture/home-cellar";
import {
  type ApiItemType,
  cellarItemHref,
} from "@/components/cellar-api/itemTypes";
import { richTextFromReviewText } from "@/components/common/rich-text";
import { type FragmentOf, readFragment } from "@/lib/api/graphql";
import {
  ItemAttributesFragment,
  ItemBrandFragment,
  ItemCoreFragment,
} from "@/lib/api/items";
import { type LabelPlateData, labelPlateFrom } from "@/lib/items/label-plate";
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
import { displayItemName } from "@/utilities/smart-title-case";
import {
  ItemPageBottlesFragment,
  ItemPageItemFragment,
  ItemPageRecipesFragment,
  ItemPageRelationsFragment,
  ItemPageReviewFragment,
} from "./fragments";
import type { FreshnessItem } from "./freshness";
import type { ItemBrand } from "./ItemBrands";
import { plateStyleFields } from "./ItemCard/adapter";
import type { ItemRecipeIngredient } from "./ItemRecipes";
import type { Review } from "./ItemReviews";
import type { ItemTierListEntry } from "./ItemTierLists";
import {
  type CheckField,
  checkFields,
  type Fact,
  itemFacts,
  type ScoreSummary,
  type YourBottle,
} from "./item-page-model";

/* -------------------------------------------------------------------------- */
/* Routes                                                                      */
/* -------------------------------------------------------------------------- */

const SEGMENTS: Record<ApiItemType, string> = {
  WINE: "wines",
  BEER: "beers",
  SPIRIT: "spirits",
  COFFEE: "coffees",
  SAKE: "sakes",
  TEA: "teas",
};

/** `/wines/<id>` — the item's own page. */
export const itemPageHref = (type: ApiItemType, itemId: string): string =>
  `/${SEGMENTS[type]}/${itemId}`;

/** The share target: absolute, with its scheme (the old QR had neither). */
export const itemShareUrl = (
  origin: string,
  type: ApiItemType,
  itemId: string,
): string => `${origin.replace(/\/+$/, "")}${itemPageHref(type, itemId)}`;

/** `/cellars/<c>/wines/<bottleId>` — one bottle's page (decision 1). */
export const bottleHref = (
  cellarId: string,
  type: ApiItemType,
  bottleId: string,
): string => cellarItemHref(cellarId, type, bottleId);

/**
 * Where a cellar-item URL goes when its id is not simply a bottle of the
 * URL's type in that cellar (decision 1).
 *
 * - a bottle of another type → that bottle's own segment;
 * - a catalog item id with exactly one bottle here (`Cellar.bottleFor`) → that
 *   bottle;
 * - a bottle of yours that was moved (`movedTo`) → its address now (ITEM-5);
 * - anything else → the item page, which says "not found" itself when the id
 *   is not an item either.
 *
 * `null` means "render the bottle".
 */
export const cellarItemRedirect = ({
  cellarId,
  type,
  id,
  bottle,
  bottleForId,
  movedTo = null,
}: {
  cellarId: string;
  type: ApiItemType;
  id: string;
  bottle: { id: string; itemType: ApiItemType } | null;
  bottleForId: string | null;
  movedTo?: { cellarId: string; id: string; itemType: ApiItemType } | null;
}): string | null => {
  if (bottle !== null) {
    return bottle.itemType === type
      ? null
      : bottleHref(cellarId, bottle.itemType, bottle.id);
  }
  if (bottleForId !== null) return bottleHref(cellarId, type, bottleForId);
  if (movedTo !== null) {
    return bottleHref(movedTo.cellarId, movedTo.itemType, movedTo.id);
  }
  return itemPageHref(type, id);
};

/* -------------------------------------------------------------------------- */
/* Attributes                                                                  */
/* -------------------------------------------------------------------------- */

/** `...ItemAttributes`, read loosely: the six types' columns by name. */
export type ItemAttributesSource = { __typename?: string } & Record<
  string,
  unknown
>;

export type ItemCoreSource = {
  name: string;
  description?: string | null;
  country?: string | null;
};

const str = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
const num = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;
const text = (value: unknown): string | number | undefined =>
  typeof value === "string" || typeof value === "number" ? value : undefined;

/**
 * The line under the title, per type, exactly as each old `{T}Details` built
 * it (`subTitlePhrases`). `undefined` entries are dropped by `ItemDetails`.
 * `style` is aliased per type in `ItemAttributesFragment` (`wineStyle`,
 * `beerStyle`, `spiritStyle`).
 */
export const itemSubtitlePhrases = (
  type: ApiItemType,
  core: ItemCoreSource,
  attributes: ItemAttributesSource,
): Array<string | undefined> => {
  const country = formatCountry(core.country);
  const abv = formatAsPercentage(num(attributes.alcoholContentPercentage));
  switch (type) {
    case "WINE":
      return [
        // X19: a NULL wine vintage is non-vintage, and says so.
        formatItemVintage(
          "WINE",
          attributes.vintage === null ? null : str(attributes.vintage),
        ),
        formatWineVariety(str(attributes.variety)),
        country,
        str(attributes.region),
        abv,
      ];
    case "BEER":
      return [
        formatVintage(str(attributes.vintage)),
        country,
        formatBeerStyle(str(attributes.beerStyle)),
        abv,
      ];
    case "SPIRIT":
      return [
        formatVintage(str(attributes.vintage)),
        formatSpiritType(str(attributes.spiritType)),
        str(attributes.spiritStyle),
        country,
        abv,
      ];
    case "COFFEE":
      return [
        formatEnum(str(attributes.roastLevel)),
        country,
        formatEnum(str(attributes.species)),
        formatEnum(str(attributes.cultivar)),
      ];
    case "SAKE":
      return [
        formatEnum(str(attributes.category)),
        formatEnum(str(attributes.sakeType)),
        country,
        str(attributes.region),
      ];
    case "TEA":
      return [
        formatEnum(str(attributes.category)),
        formatEnum(str(attributes.form)),
        country,
        str(attributes.region),
      ];
  }
};

/**
 * The hero's one meta line (CEL-69, ITM-65), in the board's order: year ·
 * style · strength, the maker appended by the hero. Country and region live
 * in About. A wine with no vintage reads "NV" (D21); every other kind drops
 * the year it does not have. Style words are sentence case ("Green tea").
 */
export const itemMetaPhrases = (
  type: ApiItemType,
  attributes: ItemAttributesSource,
): string[] => {
  const abv = formatAsPercentage(num(attributes.alcoholContentPercentage));
  const year = formatVintage(str(attributes.vintage));
  const word = (value: string | undefined) => sentenceWord(value);
  const phrases = ((): Array<string | undefined> => {
    switch (type) {
      case "WINE":
        return [
          formatItemVintage(
            "WINE",
            attributes.vintage === null ? null : str(attributes.vintage),
          ),
          formatWineVariety(str(attributes.variety)) ??
            word(formatWineStyle(str(attributes.wineStyle))),
          abv,
        ];
      case "BEER":
        return [year, word(formatBeerStyle(str(attributes.beerStyle))), abv];
      case "SPIRIT":
        return [
          year,
          word(str(attributes.spiritStyle)) ??
            word(formatSpiritType(str(attributes.spiritType))),
          abv,
        ];
      case "COFFEE": {
        const roast = word(formatEnum(str(attributes.roastLevel)));
        return [roast === undefined ? undefined : `${roast} roast`];
      }
      case "SAKE":
        return [
          word(formatEnum(str(attributes.sakeType))) ??
            word(formatEnum(str(attributes.category))),
          abv,
        ];
      case "TEA": {
        const category = word(formatEnum(str(attributes.category)));
        // A tea's year is its harvest year (FI2-28), an integer on the wire.
        const harvest = num(attributes.harvestYear);
        return [
          harvest === undefined ? year : String(harvest),
          category === undefined ? undefined : `${category} tea`,
        ];
      }
    }
  })();
  return phrases.filter(
    (phrase): phrase is string => phrase !== undefined && phrase !== "",
  );
};

/** "Loose Leaf" → "Loose leaf": the app's own words, not names. */
const sentenceWord = (value: string | undefined): string | undefined =>
  value === undefined || value === ""
    ? undefined
    : value.charAt(0).toUpperCase() +
      value
        .slice(1)
        .replace(
          /\b([A-Z])([a-z]+)/g,
          (_, first: string, rest: string) => `${first.toLowerCase()}${rest}`,
        );

export type Characteristic = { label: string; value: string | number };

/**
 * The "Sake Characteristics" / "Tea Characteristics" chips, in the old
 * order and with the old labels and formatting; empty values are dropped,
 * as the old `.filter` did. Other types have none.
 */
export const itemCharacteristics = (
  type: ApiItemType,
  attributes: ItemAttributesSource,
): Characteristic[] => {
  const rows: { label: string; value: string | number | undefined }[] =
    type === "SAKE"
      ? [
          { label: "Category", value: formatEnum(str(attributes.category)) },
          { label: "Type", value: formatEnum(str(attributes.sakeType)) },
          {
            label: "Polish Grade",
            value:
              num(attributes.polishGrade) === undefined
                ? undefined
                : `${num(attributes.polishGrade)}%`,
          },
          {
            label: "ABV",
            value:
              num(attributes.alcoholContentPercentage) === undefined
                ? undefined
                : `${num(attributes.alcoholContentPercentage)}%`,
          },
          { label: "SMV", value: num(attributes.sakeMeterValue) },
          { label: "Acidity", value: num(attributes.acidity) },
          { label: "Rice Variety", value: str(attributes.riceVariety) },
          { label: "Yeast Strain", value: str(attributes.yeastStrain) },
          {
            label: "Serving Temp",
            value: formatEnum(str(attributes.servingTemperature)),
          },
          { label: "Vintage", value: num(attributes.vintageYear) },
        ]
      : type === "TEA"
        ? [
            { label: "Category", value: formatEnum(str(attributes.category)) },
            { label: "Form", value: formatEnum(str(attributes.form)) },
            {
              label: "Caffeine",
              value: formatEnum(str(attributes.caffeineLevel)),
            },
            {
              label: "Oxidation",
              value: formatEnum(str(attributes.oxidationLevel)),
            },
            {
              label: "Processing",
              value: formatEnum(str(attributes.processing)),
            },
            { label: "Cultivar", value: str(attributes.cultivar) },
            { label: "Harvest Year", value: text(attributes.harvestYear) },
            { label: "Steep Temp", value: str(attributes.steepingTemperature) },
            { label: "Steep Time", value: str(attributes.steepingTime) },
            {
              label: "Organic",
              value: attributes.isOrganic === true ? "Yes" : undefined,
            },
            {
              label: "Fair Trade",
              value: attributes.isFairTrade === true ? "Yes" : undefined,
            },
          ]
        : [];
  return rows.filter(
    (row): row is Characteristic => row.value !== undefined && row.value !== "",
  );
};

/** Tea's two free-text cards ("Flavor Profile", "Ingredients"). */
export const teaTextCards = (
  type: ApiItemType,
  attributes: ItemAttributesSource,
): { flavorProfile: string | null; ingredients: string | null } => {
  if (type !== "TEA") return { flavorProfile: null, ingredients: null };
  const flavor = str(attributes.flavorProfile);
  const ingredients = str(attributes.ingredients);
  return {
    flavorProfile: flavor === undefined || flavor === "" ? null : flavor,
    ingredients:
      ingredients === undefined || ingredients === "" ? null : ingredients,
  };
};

/* -------------------------------------------------------------------------- */
/* Rows                                                                        */
/* -------------------------------------------------------------------------- */

type Profile = {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
};

/** A cellar owner as the item page holds it (from the old `ItemCellars`). */
export type ItemCellarUser = {
  id: string;
  displayName: string;
  avatarUrl: string;
};

/** A cellar the item is in, with its owners (from the old `ItemCellars`). */
export type ItemCellar = {
  id: string;
  name: string;
  createdBy: ItemCellarUser;
  co_owners: ItemCellarUser[];
};

/**
 * A `UserProfile` → the old `User`. `avatarUrl` was non-null;
 * `""` makes `UserAvatar` show the initial.
 */
export const userFromProfile = (profile: Profile): ItemCellarUser => ({
  id: profile.id,
  displayName: profile.displayName,
  avatarUrl: profile.avatarUrl ?? "",
});

/** A deleted or invisible author (`user` null) still gets a row. */
const UNKNOWN_USER = (id: string): ItemCellarUser => ({
  id,
  displayName: "Unknown user",
  avatarUrl: "",
});

export type ReviewSource = {
  id: string;
  score: number;
  text?: unknown;
  createdAt: string;
  userId: string;
  user?: Profile | null;
};

/** `ItemReview` (+ `user`, G4) → the old `Review`. */
export const reviewFromRow = (row: ReviewSource): Review => {
  const user =
    row.user === null || row.user === undefined
      ? UNKNOWN_USER(row.userId)
      : userFromProfile(row.user);
  return {
    id: row.id,
    score: row.score,
    user: { displayName: user.displayName, avatarUrl: user.avatarUrl },
    text: richTextFromReviewText(row.text),
    createdAt: row.createdAt,
  };
};

/**
 * `Item.myReview` → `AddReview`'s pre-fill, and (F-151) when you last rated
 * it, for "Your rating · Nov 3".
 */
export const myReviewFromRow = (
  row:
    | { id: string; score: number; text?: unknown; updatedAt?: unknown }
    | null
    | undefined,
): MyReview | null =>
  row === null || row === undefined
    ? null
    : {
        id: row.id,
        score: row.score,
        text: richTextFromReviewText(row.text),
        ratedAt: typeof row.updatedAt === "string" ? row.updatedAt : null,
      };

export type MyReview = {
  id: string;
  score: number;
  text: string | null;
  /** F-151: when you last rated it; null when the read did not say. */
  ratedAt?: string | null;
};

export type CellarSource = {
  id: string;
  name: string;
  createdById: string;
  createdBy?: Profile | null;
  coOwners?: { edges: readonly { node: Profile }[] } | null;
};

/** `Item.cellars` node (G9, G4) → the old `ItemCellars` cellar. */
export const cellarFromNode = (node: CellarSource): ItemCellar => ({
  id: node.id,
  name: node.name,
  createdBy:
    node.createdBy === null || node.createdBy === undefined
      ? UNKNOWN_USER(node.createdById)
      : userFromProfile(node.createdBy),
  co_owners: (node.coOwners?.edges ?? []).map((edge) =>
    userFromProfile(edge.node),
  ),
});

/** `Item.tierListEntries` node (G8) → the old row. */
export const tierListEntryFromNode = (node: {
  id: string;
  band: number;
  tierList?: { id: string; name: string } | null;
}): ItemTierListEntry => ({
  id: node.id,
  band: node.band,
  tier_list:
    node.tierList === null || node.tierList === undefined
      ? null
      : { id: node.tierList.id, name: node.tierList.name },
});

/** `Item.recipeIngredients` node (G11) → the old `ItemRecipeIngredient`. */
export const recipeIngredientFromNode = (node: {
  id: string;
  quantity?: number | null;
  unit?: string | null;
  isOptional: boolean;
  recipe: {
    id: string;
    name: string;
    type: string;
    imageUrl?: string | null;
    difficultyLevel?: number | null;
  };
}): ItemRecipeIngredient => ({
  id: node.id,
  quantity: node.quantity ?? null,
  unit: node.unit ?? null,
  is_optional: node.isOptional,
  recipe: {
    id: node.recipe.id,
    name: node.recipe.name,
    type: node.recipe.type,
    image_url: node.recipe.imageUrl ?? null,
    difficulty_level: node.recipe.difficultyLevel ?? null,
  },
});

/** `Item.brands` node → the old `ItemBrand`. */
export const brandFromNode = (node: {
  id: string;
  isPrimary: boolean;
  brand: {
    id: string;
    name: string;
    brandType?: string | null;
    /** X23: the earliest-linked item's type, when `brandType` says nothing. */
    firstItemType?: ApiItemType | null;
    logoUrl?: string | null;
  };
}): ItemBrand => ({
  id: node.id,
  is_primary: node.isPrimary,
  brand: {
    id: node.brand.id,
    name: node.brand.name,
    logo_url: node.brand.logoUrl ?? null,
    // The same inference as the brand pages (X23): a stored type, else the
    // producer of its first item, else nothing — never "Other".
    brand_type: inferBrandType(node.brand.brandType, node.brand.firstItemType),
  },
});

export type CheckInRow = {
  id: string;
  createdAt: string;
  user: ItemCellarUser;
};

/** `CellarItem.checkIns` node (G14, G4) → the old `ItemCheckIns` row. */
export const checkInFromNode = (node: {
  id: string;
  createdAt: string;
  userId: string;
  user?: Profile | null;
}): CheckInRow => ({
  id: node.id,
  createdAt: node.createdAt,
  user:
    node.user === null || node.user === undefined
      ? UNKNOWN_USER(node.userId)
      : userFromProfile(node.user),
});

/**
 * The old `groupBy(format(createdAt, "yyyy-MM-dd"))`, by **UTC** day (the
 * key is the ISO string's date part, so server and browser agree). Groups
 * keep first-seen order, which is the API's newest-first order.
 */
export const groupCheckInsByDay = <T extends { createdAt: string }>(
  checkIns: readonly T[],
): [string, T[]][] => {
  const groups = new Map<string, T[]>();
  for (const checkIn of checkIns) {
    const key = checkIn.createdAt.slice(0, 10);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [checkIn]);
    else group.push(checkIn);
  }
  return Array.from(groups.entries());
};

/**
 * The cellars "Add to Cellar" offers: `myCellars` is everything the viewer
 * may *see*, and only the creator or a co-owner may add (`CellarActor`
 * refuses anyone else) — the old page passed the viewer's own cellars.
 */
export const addableCellars = (
  nodes: readonly {
    id: string;
    name: string;
    createdById: string;
    coOwnerIds: readonly string[];
    /** Bottles still in it, for the add sheet's "29 items" (H5-40). */
    itemCount?: number | null;
    /** When it was made: the home cellar is the oldest you made. */
    createdAt?: string | null;
  }[],
  viewerId: string | null,
): {
  id: string;
  name: string;
  itemCount?: number | null;
  /** The viewer's home cellar, as Home's where block names it (FR-27). */
  home?: boolean;
}[] => {
  if (viewerId === null) return [];
  const mine = nodes.filter(
    (node) =>
      node.createdById === viewerId || node.coOwnerIds.includes(viewerId),
  );
  // One rule for home, capture's (`home-cellar.ts`, FR-27).
  const homeId = homeCellarIdOf(
    mine.flatMap((node) =>
      node.createdAt == null ? [] : [{ ...node, createdAt: node.createdAt }],
    ),
    viewerId,
  );
  return mine.map((node) => ({
    id: node.id,
    name: node.name,
    ...(node.itemCount === undefined ? {} : { itemCount: node.itemCount }),
    ...(node.id === homeId ? { home: true } : {}),
  }));
};

/** The old `getIsCellarOwner`: creator or co-owner. */
export const isCellarOwner = (
  cellar: { createdById: string; coOwnerIds: readonly string[] },
  viewerId: string | null,
): boolean =>
  viewerId !== null &&
  (cellar.createdById === viewerId || cellar.coOwnerIds.includes(viewerId));

/**
 * Which bottle a cellar URL carrying a catalog item id opens: the cellar's
 * one bottle of it (`bottleFor`, UI parity decision 1); else, for a visitor,
 * its first live one (F-208, Cellars-Pour `visitor`: open first, then
 * sealed), because a visitor's item page has no "Your bottles" and the
 * bottle's card counts the rest. Else null: the owner goes to the item page.
 */
export const cellarBottleForId = (
  cellar: {
    createdById: string;
    coOwnerIds: readonly string[];
    bottleFor?: { id: string } | null;
    firstLiveBottleFor?: { id: string } | null;
  },
  viewerId: string | null,
): string | null =>
  cellar.bottleFor?.id ??
  (isCellarOwner(cellar, viewerId)
    ? null
    : (cellar.firstLiveBottleFor?.id ?? null));

/* -------------------------------------------------------------------------- */
/* Whole pages                                                                 */
/* -------------------------------------------------------------------------- */

/** Everything both views show of the catalog item, in the old props' shapes. */
export type ItemView = {
  itemId: string;
  type: ApiItemType;
  name: string;
  description: string | null;
  createdById: string;
  isFavorite: boolean;
  /** X08: on the viewer's Want to try list. */
  isWantToTry: boolean;
  /** The item's keys into the shelf-life table (the drink window's line). */
  freshness?: FreshnessItem;
  subTitlePhrases: Array<string | undefined>;
  /** The hero's meta line, before the maker: "2019 · Zinfandel · 14.5%". */
  meta?: readonly string[];
  /**
   * RA-11's check card: fields the label read guessed that nobody has
   * confirmed (`Item.unconfirmedFields`), for the item's creator.
   */
  unconfirmedFields?: readonly string[];
  /** Those guesses as the check card asks them ("Style · Geuze"). */
  checks?: readonly CheckField[];
  /** X09: the fact sheet — every recorded attribute, for all six types. */
  facts: Fact[];
  flavorProfile: string | null;
  ingredients: string | null;
  image: { url: string; placeholder: string | null } | null;
  brands: ItemBrand[];
  reviews: Review[];
  reviewsEndCursor: string | null;
  reviewsHasNextPage: boolean;
  myReview: MyReview | null;
  /** X09's taste header: everyone's average (`Item.score`)… */
  everyone: ScoreSummary;
  /** …and the viewer's friends' (`Item.friendsScore`). */
  friends: ScoreSummary;
  /** The hero's LabelPlate when there is no photo (N28). */
  plate: LabelPlateData;
  /** That plate's `styleFields`: the item's style vessel (imagery, H-2). */
  plateStyle: PlateStyleFields | null;
};

/**
 * The plate an item page draws in place of a missing photo: the primary
 * brand (else the first) as producer, and the vintage, region/country and
 * ABV the page's own attributes already carry.
 */
export const itemPlate = (
  type: ApiItemType,
  core: ItemCoreSource,
  attributes: ItemAttributesSource,
  brands: readonly ItemBrand[],
): LabelPlateData =>
  labelPlateFrom({
    type,
    name: core.name,
    producer: (brands.find((brand) => brand.is_primary === true) ?? brands[0])
      ?.brand.name,
    vintage: str(attributes.vintage),
    vintageYear: num(attributes.vintageYear),
    region: str(attributes.region),
    country: core.country,
    alcoholContentPercentage: num(attributes.alcoholContentPercentage),
  });

/**
 * The style fields an item page's plate reads (H-2), off the page's own
 * `...ItemAttributes` (which aliases Wine's `style` as `wineStyle`).
 */
export const itemPlateStyle = (
  type: ApiItemType,
  attributes: ItemAttributesSource,
): PlateStyleFields | null =>
  plateStyleFields(type, {
    wineStyle: str(attributes.wineStyle),
    variety: str(attributes.variety),
    beerStyle: str(attributes.beerStyle),
    spiritType: str(attributes.spiritType),
    spiritStyle: str(attributes.spiritStyle),
    category: str(attributes.category),
    form: str(attributes.form),
  });

/** `...ItemPageItem` → {@link ItemView}. */
/** `freshnessItemOf` over the page's own attributes read. */
const itemFreshness = (
  type: ApiItemType,
  attributes: ItemAttributesSource,
): FreshnessItem => {
  const text = (value: unknown): string | null =>
    typeof value === "string" ? value : null;
  const year =
    type === "WINE" ? attributes.vintage : (attributes.vintageYear ?? null);
  return {
    type,
    style:
      type === "SPIRIT"
        ? text(attributes.spiritType)
        : type === "SAKE" || type === "TEA"
          ? text(attributes.category)
          : text(attributes.wineStyle ?? attributes.beerStyle),
    form: type === "TEA" ? text(attributes.form) : null,
    vintageYear:
      typeof year === "string" || typeof year === "number"
        ? Number(`${year}`.slice(0, 4)) || null
        : null,
  };
};

export const itemViewFromFragment = (
  data: FragmentOf<typeof ItemPageItemFragment>,
): ItemView => {
  const item = readFragment(ItemPageItemFragment, data);
  const core = readFragment(ItemCoreFragment, item);
  const attributes = readFragment(
    ItemAttributesFragment,
    item,
  ) as unknown as ItemAttributesSource;
  const type = core.type;
  const image = item.images.edges[0]?.node ?? null;
  const tea = teaTextCards(type, attributes);
  const brands = item.brands.edges.map((edge) =>
    brandFromNode(readFragment(ItemBrandFragment, edge.node)),
  );
  return {
    itemId: core.id,
    type,
    name: displayItemName(core.name),
    description: core.description ?? null,
    createdById: core.createdById,
    isFavorite: item.isFavorite,
    isWantToTry: item.isWantToTry,
    subTitlePhrases: itemSubtitlePhrases(type, core, attributes),
    meta: itemMetaPhrases(type, attributes),
    unconfirmedFields: item.unconfirmedFields ?? [],
    checks: checkFields(
      item.unconfirmedFields ?? [],
      core,
      attributes,
      (brands.find((brand) => brand.is_primary === true) ?? brands[0])?.brand
        .name ?? null,
    ),
    freshness: itemFreshness(type, attributes),
    facts: itemFacts(type, core, attributes),
    flavorProfile: tea.flavorProfile,
    ingredients: tea.ingredients,
    image:
      image === null
        ? null
        : { url: image.file.url, placeholder: image.placeholder ?? null },
    brands,
    reviews: item.reviews.edges.map((edge) =>
      reviewFromRow(readFragment(ItemPageReviewFragment, edge.node)),
    ),
    reviewsEndCursor: item.reviews.pageInfo.endCursor ?? null,
    reviewsHasNextPage: item.reviews.pageInfo.hasNextPage,
    myReview: myReviewFromRow(item.myReview),
    everyone: {
      average: core.score.average ?? null,
      count: core.score.count,
    },
    friends: {
      average: item.friendsScore.average ?? null,
      count: item.friendsScore.count,
    },
    plate: itemPlate(type, core, attributes, brands),
    plateStyle: itemPlateStyle(type, attributes),
  };
};

/**
 * One bottle row, for the block's list and for the bottle the URL names: one
 * mapping, so neither can miss a field the other has (ITEM-12).
 */
export const yourBottleFromNode = (
  node: {
    id: string;
    cellarId: string;
    openAt?: string | null;
    emptyAt?: string | null;
    percentageRemaining: number;
    levelBeforeEmpty?: number | null;
    createdAt?: string | null;
    location?: string | null;
    acquiredOn?: string | null;
    packagedOn?: string | null;
    drinkFrom?: string | null;
    drinkUntil?: string | null;
  },
  cellarName: string | null,
): YourBottle => ({
  id: node.id,
  cellarId: node.cellarId,
  cellarName,
  openAt: node.openAt ?? null,
  emptyAt: node.emptyAt ?? null,
  percentageRemaining: node.percentageRemaining,
  levelBeforeEmpty: node.levelBeforeEmpty ?? null,
  createdAt: node.createdAt ?? null,
  location: node.location ?? null,
  acquiredOn: node.acquiredOn ?? null,
  packagedOn: node.packagedOn ?? null,
  drinkFrom: node.drinkFrom ?? null,
  drinkUntil: node.drinkUntil ?? null,
});

/** `...ItemPageBottles` → X09's "Your bottles", in the API's order. */
export const yourBottlesFromFragment = (
  data: FragmentOf<typeof ItemPageBottlesFragment>,
): { bottles: YourBottle[]; total: number | null } => {
  const connection = readFragment(ItemPageBottlesFragment, data).myBottles;
  return {
    bottles: connection.edges.map(({ node }) =>
      yourBottleFromNode(node, node.cellar?.name ?? null),
    ),
    total: connection.totalCount ?? null,
  };
};

/** `...ItemPageRelations` → "Located in:" and "On Lists". */
export const itemRelationsFromFragment = (
  data: FragmentOf<typeof ItemPageRelationsFragment>,
): {
  cellars: ItemCellar[];
  tierLists: ItemTierListEntry[];
  /** `tierListEntries.totalCount` — exact, where the rows stop at 100. */
  tierListsTotal: number | null;
} => {
  const relations = readFragment(ItemPageRelationsFragment, data);
  return {
    cellars: relations.cellars.edges.map((edge) => cellarFromNode(edge.node)),
    tierLists: relations.tierListEntries.edges.map((edge) =>
      tierListEntryFromNode(edge.node),
    ),
    tierListsTotal: relations.tierListEntries.totalCount ?? null,
  };
};

/** `...ItemPageRecipes` → "Used in Recipes". */
export const itemRecipesFromFragment = (
  data: FragmentOf<typeof ItemPageRecipesFragment>,
): ItemRecipeIngredient[] =>
  readFragment(ItemPageRecipesFragment, data).recipeIngredients.edges.map(
    (edge) => recipeIngredientFromNode(edge.node),
  );

/** `recipeIngredients.totalCount` — exact, where the rows stop at 100. */
export const recipeIngredientsTotal = (
  data: FragmentOf<typeof ItemPageRecipesFragment>,
): number | null =>
  readFragment(ItemPageRecipesFragment, data).recipeIngredients.totalCount ??
  null;

/**
 * "Showing N of M" for a list the API stops at 100 rows (`cellars`,
 * `tierListEntries`, `recipeIngredients`, a bottle's `checkIns`), or null
 * when nothing was held back — so a capped list is never a silent one.
 */
export const heldBackNote = (
  shown: number,
  total: number | null | undefined,
  noun: string,
  order: "first" | "newest" = "first",
): string | null =>
  total === null || total === undefined || total <= shown
    ? null
    : `Showing the ${order} ${shown} of ${total} ${noun}.`;

/** F-145: the bottle as `BottleForRestoreQuery` read it. */
export type BottleRestoreRow = {
  id: string;
  cellarId: string;
  createdAt: unknown;
  acquiredOn?: unknown;
  displayImageId?: string | null;
  drinkFrom?: unknown;
  drinkUntil?: unknown;
  emptyAt?: unknown;
  location?: string | null;
  openAt?: unknown;
  packagedOn?: unknown;
  percentageRemaining: number;
  priceAmount?: number | null;
  priceCurrency?: string | null;
  sourceMenuItemId?: string | null;
  sourcePlaceId?: string | null;
  sourceType?: "import" | "manual" | "menu_discovery" | "menu_scan" | null;
  item: { id: string; type: string };
};

const asDate = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

/**
 * F-145: `restoreCellarItem`'s variables from the bottle read before it was
 * deleted — the same id and `createdAt`, so it returns to its place, and
 * every field it had. No read is no restore (null): the Undo is then not
 * offered rather than one that would put back a different bottle.
 */
export const restoreBottleVariables = (
  row: BottleRestoreRow | null | undefined,
) => {
  if (row === null || row === undefined) return null;
  const createdAt = asDate(row.createdAt);
  if (createdAt === null) return null;
  return {
    cellarId: row.cellarId,
    cellarItemId: row.id,
    createdAt,
    input: {
      item: { id: row.item.id, type: row.item.type as ApiItemType },
      acquiredOn: asDate(row.acquiredOn),
      displayImageId: row.displayImageId ?? null,
      drinkFrom: asDate(row.drinkFrom),
      drinkUntil: asDate(row.drinkUntil),
      emptyAt: asDate(row.emptyAt),
      location: row.location ?? null,
      openAt: asDate(row.openAt),
      packagedOn: asDate(row.packagedOn),
      percentageRemaining: row.percentageRemaining,
      priceAmount: row.priceAmount ?? null,
      priceCurrency: row.priceCurrency ?? null,
      sourceMenuItemId: row.sourceMenuItemId ?? null,
      sourcePlaceId: row.sourcePlaceId ?? null,
      sourceType: row.sourceType ?? null,
    },
  };
};

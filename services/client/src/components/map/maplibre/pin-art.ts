/**
 * The map's marks, as data (J-35, Map board § Components; RA-9).
 *
 * Colour on the map is band colour and nothing else: an unranked place is a
 * raised neutral disc with its kind's glyph in ink; a ranked place is its
 * rank chip in the band's colour joined to that disc; a ranked place with a
 * photo is the photo in a ring of the band's colour with the chip under it.
 * A cluster is a count disc, ringed in its best place's band when the tile
 * says which (neutral otherwise).
 *
 * Every mark is a sprite whose *name* says what to draw
 * (`ca-place:<glyph>`, `ca-rank:<band>:<glyph>:<rank>`,
 * `ca-photo:<band>:<glyph>:<placeId>:<rank>`, `ca-cluster:<band>`,
 * `ca-badge:want`): the style asks for a name with an expression over the
 * tile's properties, and `pin-draw.ts` draws whatever name MapLibre reports
 * missing. This module holds the glyphs, the names and the expressions; it
 * touches no DOM, so it is tested in node.
 */
import { mapKindOf } from "@cellar-assistant/contracts/map-tiles";
import type { ExpressionSpecification } from "maplibre-gl";
import {
  type FilterKind,
  filterKindOfCategory,
  type PlaceKind,
} from "../core/map-places";
import { categoryToIcon } from "./utils/geoJsonTransform";

/* -------------------------------------------------------------------------- */
/* Glyphs                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Each glyph's strokes on Lucide's 24 grid: the kit's own glyphs
 * (`app/parts/glyphs.ts`) and Lucide's Martini (`app/icons.ts` `Cocktail`),
 * copied as path data because a canvas draws them (`Path2D`), not React.
 */
export const PIN_GLYPHS = {
  wine: ["M8 3h8v5a4 4 0 0 1-8 0z", "M12 12v8M8.5 20h7"],
  beer: [
    "M5 7h10v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z",
    "M15 10h2.5a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5H15",
    "M8.5 11v5M11.5 11v5",
    "M5 7a2.5 2.5 0 0 1 2.5-3h5A2.5 2.5 0 0 1 15 7",
  ],
  cocktail: ["M8 22h8", "M12 11v11", "m19 3-7 8-7-8Z"],
  spirit: ["M4 4h16l-8 9z", "M12 13v7M8 20h8"],
  coffee: [
    "M5 8h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z",
    "M16 9h1.5a2.5 2.5 0 0 1 0 5H16",
    "M4 21h13",
  ],
  tea: [
    "M5 9h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z",
    "M16 10h1.5a2.5 2.5 0 0 1 0 5H16",
    "M4 21h13M10.5 9V4.5l3 1.5",
  ],
  food: [
    "M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10",
    "M17 21V3c-2 1-3.5 3.5-3.5 7v3H17",
  ],
} as const satisfies Record<string, readonly string[]>;

export type PinGlyph = keyof typeof PIN_GLYPHS;

/** Lucide's Bookmark: the want-to-try badge, as everywhere else. */
export const BOOKMARK_GLYPH = [
  "M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z",
] as const;

const ICON_GLYPH: Readonly<Record<string, PinGlyph>> = {
  "poi-wine": "wine",
  "poi-beer": "beer",
  "poi-cocktail": "cocktail",
  "poi-spirit": "spirit",
  "poi-coffee": "coffee",
  "poi-restaurant": "food",
};

/** Tea houses have their own glyph (Map board § Components). */
const TEA = new Set(["tea_house", "tea_shop", "bubble_tea"]);

/**
 * Categories the map knows by name: the pin icon table plus the kind table's
 * own (`core/map-places.ts`). A category outside it is still drawn (the
 * default glyph) and still filtered (food's `_restaurant` suffix rule).
 */
export const KNOWN_CATEGORIES: readonly string[] = Array.from(
  new Set([
    "winery",
    "wine_bar",
    "wine_tasting_room",
    "vineyard",
    "wine_shop",
    "wine_wholesaler",
    "brewery",
    "brewpub",
    "beer_bar",
    "beer_garden",
    "taproom",
    "pub",
    "sports_bar",
    "cocktail_bar",
    "bar",
    "lounge",
    "night_club",
    "speakeasy",
    "whiskey_bar",
    "distillery",
    "liquor_store",
    "beer_wine_and_spirits",
    "cafe",
    "coffee_shop",
    "coffee_roastery",
    "coffee_roaster",
    "espresso_bar",
    "bakery",
    "tea_house",
    "tea_shop",
    "bubble_tea",
    "restaurant",
    "food",
    "diner",
    "pizzeria",
    "bistro",
    "brasserie",
    "deli",
    "steakhouse",
    "italian_restaurant",
    "french_restaurant",
    "japanese_restaurant",
    "sushi_restaurant",
    "mexican_restaurant",
    "thai_restaurant",
    "chinese_restaurant",
    "gastropub",
    "tapas_bar",
    "sake_bar",
    "izakaya",
    "grocery_store",
    "supermarket",
    "specialty_grocery_store",
    "organic_grocery_store",
    "beverage_store",
    "specialty_store",
    "hotel",
    "resort",
    "casino",
    "music_venue",
  ]),
);

/** The glyph a place's primary category draws; food when the kit has none. */
export function pinGlyphOf(category: string | null | undefined): PinGlyph {
  if (!category) return "food";
  if (TEA.has(category)) return "tea";
  return ICON_GLYPH[categoryToIcon(category)] ?? "food";
}

/** The tile's `kind` property: the place's primary category, or absent. */
const KIND: ExpressionSpecification = ["coalesce", ["get", "kind"], ""];

function groupBy<T extends string>(
  values: readonly string[],
  keyOf: (value: string) => T,
): Map<T, string[]> {
  const groups = new Map<T, string[]>();
  for (const value of values) {
    const key = keyOf(value);
    const group = groups.get(key) ?? [];
    group.push(value);
    groups.set(key, group);
  }
  return groups;
}

/** The glyph name for a tile feature, as a style expression. */
export function glyphExpression(): ExpressionSpecification {
  const out: unknown[] = ["match", KIND];
  for (const [glyph, categories] of Array.from(
    groupBy(KNOWN_CATEGORIES, pinGlyphOf),
  )) {
    if (glyph === "food") continue;
    out.push(categories, glyph);
  }
  out.push("food");
  return out as ExpressionSpecification;
}

/* -------------------------------------------------------------------------- */
/* Kinds (the kind chips)                                                      */
/* -------------------------------------------------------------------------- */

/**
 * A category's kind, by the mapping the index and the tiles share
 * (`mapKindOf`, F-24): the Beer and Wine slots are bars here, and shop and
 * hotel, which are not chips, count as other.
 */
export const kindOfCategory = (
  category: string | null | undefined,
): PlaceKind => {
  const kind = mapKindOf(category);
  if (kind === "beer" || kind === "wine") return "bar";
  return kind === "coffee" || kind === "food" || kind === "bar"
    ? kind
    : "other";
};

/** True when a place of primary category `category` passes the kind chips. */
export const passesKinds = (
  category: string | null | undefined,
  kinds: readonly FilterKind[],
): boolean =>
  kinds.length === 0 ||
  (kinds as readonly string[]).includes(filterKindOfCategory(category));

/**
 * The same test as a layer filter over a tile feature, or null for no chips.
 * The tile carries the primary category only, so this is `placeKind` on it.
 */
export function kindsFilter(
  kinds: readonly FilterKind[],
): ExpressionSpecification | null {
  if (kinds.length === 0) return null;
  const wanted = new Set<string>(kinds);
  const named = KNOWN_CATEGORIES.filter((c) =>
    wanted.has(filterKindOfCategory(c)),
  );
  const tests: ExpressionSpecification[] = [];
  if (named.length > 0) tests.push(["in", KIND, ["literal", named]]);
  if (wanted.has("food")) {
    tests.push([">=", ["index-of", "_restaurant", KIND], 0]);
  }
  if (tests.length === 0) return ["boolean", false];
  return tests.length === 1 ? (tests[0] ?? null) : ["any", ...tests];
}

/* -------------------------------------------------------------------------- */
/* Names                                                                       */
/* -------------------------------------------------------------------------- */

export type Band = 1 | 2 | 3 | 4 | 5;

export type PinImage =
  | { kind: "place"; glyph: PinGlyph }
  | { kind: "rank"; band: Band; glyph: PinGlyph; rank: number | null }
  | {
      kind: "photo";
      band: Band;
      glyph: PinGlyph;
      /** The place: its photo's URL comes from the list's copy of it. */
      placeId: string;
      rank: number | null;
    }
  | {
      kind: "cluster";
      band: Band | null;
      /**
       * The count, drawn in the sprite: two discs that touch hide each other
       * whole, never mixing their digits into one garbled number (F-144).
       */
      count: number | null;
    }
  | { kind: "want" }
  | {
      /**
       * A place's mark lit (Map-desktop `pin-hover`, `plan-select`): the
       * same mark in an ink ring, drawn a size up by the lit layer.
       */
      kind: "lit";
      mark: MarkImage;
    };

/** The marks a place draws (not a cluster or a badge). */
export type MarkImage = Extract<
  PinImage,
  { kind: "place" } | { kind: "rank" } | { kind: "photo" }
>;

export const PIN_IMAGE_PREFIX = "ca-";

/** A lit mark's name: the mark's own, behind this. */
export const LIT_PREFIX = `${PIN_IMAGE_PREFIX}lit~`;

const asBand = (value: string | undefined): Band | null => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 5 ? (n as Band) : null;
};
const asGlyph = (value: string | undefined): PinGlyph | null =>
  value !== undefined && Object.hasOwn(PIN_GLYPHS, value)
    ? (value as PinGlyph)
    : null;
const asRank = (value: string | undefined): number | null => {
  const n = Number(value);
  return value && Number.isInteger(n) && n > 0 ? n : null;
};

/** A sprite name → what to draw, or null when the name is not ours. */
export function parsePinImage(name: string): PinImage | null {
  if (name.startsWith(LIT_PREFIX)) {
    const mark = parsePinImage(name.slice(LIT_PREFIX.length));
    return mark &&
      (mark.kind === "place" || mark.kind === "rank" || mark.kind === "photo")
      ? { kind: "lit", mark }
      : null;
  }
  if (!name.startsWith(PIN_IMAGE_PREFIX)) return null;
  const [head, ...parts] = name.slice(PIN_IMAGE_PREFIX.length).split(":");
  switch (head) {
    case "place": {
      const glyph = asGlyph(parts[0]);
      return glyph ? { kind: "place", glyph } : null;
    }
    case "rank": {
      const band = asBand(parts[0]);
      const glyph = asGlyph(parts[1]);
      return band && glyph
        ? { kind: "rank", band, glyph, rank: asRank(parts[2]) }
        : null;
    }
    case "photo": {
      const band = asBand(parts[0]);
      const glyph = asGlyph(parts[1]);
      const placeId = parts[2];
      return band && glyph && placeId
        ? { kind: "photo", band, glyph, placeId, rank: asRank(parts[3]) }
        : null;
    }
    case "cluster":
      return {
        kind: "cluster",
        band: asBand(parts[0]),
        count: asRank(parts[1]),
      };
    case "badge":
      return parts[0] === "want" ? { kind: "want" } : null;
    default:
      return null;
  }
}

/** The inverse of `parsePinImage`. */
export function pinImageName(image: PinImage): string {
  const p = PIN_IMAGE_PREFIX;
  switch (image.kind) {
    case "place":
      return `${p}place:${image.glyph}`;
    case "rank":
      return `${p}rank:${image.band}:${image.glyph}:${image.rank ?? ""}`;
    case "photo":
      return `${p}photo:${image.band}:${image.glyph}:${image.placeId}:${image.rank ?? ""}`;
    case "cluster":
      return `${p}cluster:${image.band ?? 0}:${image.count ?? ""}`;
    case "want":
      return `${p}badge:want`;
    case "lit":
      return `${LIT_PREFIX}${pinImageName(image.mark)}`;
  }
}

/** The lit sprite a `places` feature draws (the lit layer). */
export function litImageExpression(): ExpressionSpecification {
  return ["concat", LIT_PREFIX, placeImageExpression()];
}

/* -------------------------------------------------------------------------- */
/* Expressions over a `places` feature                                         */
/* -------------------------------------------------------------------------- */

const BAND: ExpressionSpecification = ["coalesce", ["get", "band"], 0];
const RANKED: ExpressionSpecification = [">=", BAND, 1];
const HAS_PHOTO: ExpressionSpecification = ["has", "photoId"];
const RANK: ExpressionSpecification = [
  "case",
  ["has", "rank"],
  ["to-string", ["get", "rank"]],
  "",
];

/** The sprite a `places` feature draws. */
export function placeImageExpression(): ExpressionSpecification {
  const glyph = glyphExpression();
  const band: ExpressionSpecification = ["to-string", BAND];
  return [
    "case",
    ["all", RANKED, HAS_PHOTO],
    [
      "concat",
      `${PIN_IMAGE_PREFIX}photo:`,
      band,
      ":",
      glyph,
      ":",
      ["get", "id"],
      ":",
      RANK,
    ],
    RANKED,
    ["concat", `${PIN_IMAGE_PREFIX}rank:`, band, ":", glyph, ":", RANK],
    ["concat", `${PIN_IMAGE_PREFIX}place:`, glyph],
  ];
}

/**
 * A cluster's name label (Map board § Components, F-144): its best place's
 * name, and under it the rank (when that place is ranked) and how many more
 * it holds: "Saint Agnes / #2 · +12 more". A cluster with no name says
 * nothing beside its disc; the count in the disc stands.
 */
export const CLUSTER_LABEL: ExpressionSpecification = [
  "case",
  ["has", "name"],
  [
    "format",
    ["get", "name"],
    {},
    "\n",
    {},
    [
      "concat",
      [
        "case",
        ["has", "rank"],
        ["concat", "#", ["to-string", ["get", "rank"]], " · "],
        "",
      ],
      "+",
      ["to-string", ["-", ["coalesce", ["get", "count"], 1], 1]],
      " more",
    ],
    { "font-scale": 0.85 },
  ],
  "",
];

/** The sprite a `clusters` feature draws: ringed in its best band if told. */
export function clusterImageExpression(): ExpressionSpecification {
  return [
    "concat",
    `${PIN_IMAGE_PREFIX}cluster:`,
    ["to-string", ["coalesce", ["get", "band"], 0]],
    ":",
    ["to-string", ["coalesce", ["get", "count"], ""]],
  ];
}

/**
 * Placement order: a photo pin first, then ranked places best band first,
 * then the rest (a lower key is placed first and wins a label collision).
 */
export function placeSortKey(): ExpressionSpecification {
  return [
    "-",
    20,
    ["+", ["*", BAND, 2], ["case", ["all", RANKED, HAS_PHOTO], 1, 0]],
  ];
}

/** X27: a rejected place is the creator's alone, drawn dimmed. */
export const REJECTED_OPACITY = 0.55;

export function placeOpacityExpression(): ExpressionSpecification {
  return [
    "case",
    ["==", ["downcase", ["coalesce", ["get", "reviewStatus"], ""]], "rejected"],
    REJECTED_OPACITY,
    1,
  ];
}

/**
 * PLC-17: a pin's label is the place's name and nothing else. Review status
 * lives on the place's page ("Only you see it until it's checked").
 */
export const PLACE_LABEL: ExpressionSpecification = ["get", "name"];

/** X08: true for a feature among the viewer's want-to-go places. */
export function wantToGoFilter(
  ids: ReadonlySet<string>,
): ExpressionSpecification {
  return ["in", ["get", "id"], ["literal", Array.from(ids).sort()]];
}

/**
 * Our sprites the style holds now, parsed. Empty while the style is still
 * loading: maplibre's `listImages` throws "Style is not done loading" then,
 * and no sprite of ours can exist before the style has asked for one.
 */
export function stylePinImages(map: {
  listImages(): string[];
}): { id: string; image: PinImage }[] {
  let ids: string[];
  try {
    ids = map.listImages();
  } catch {
    return [];
  }
  const out: { id: string; image: PinImage }[] = [];
  for (let i = 0; i < ids.length; i++) {
    const image = parsePinImage(ids[i] ?? "");
    if (image) out.push({ id: ids[i] ?? "", image });
  }
  return out;
}

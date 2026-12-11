/**
 * The map's marks, as data (Map board § mapperf; L17–L19, A168, A169).
 *
 * Colour on the map means kind (A169): a place is a disc filled with its
 * kind's colour and its kind's glyph in `on-kind`; your place (one on your
 * lists, band 0 included, FR-2) is a larger kind disc in a ring of its
 * band's colour with its rank chip. A cluster is neutral: a bubble sized by
 * its count, the count abbreviated inside. From z13 the places a tile does
 * not name are kind-tinted dots (`DOTS_LAYER`).
 *
 * Every mark is a sprite whose *name* says what to draw (`ca-place:<kind>`,
 * `ca-rank:<band>:<kind>:<rank>`, `ca-cluster:<count>`, `ca-badge:want`):
 * the style asks for a name with an expression over the tile's properties,
 * and `pin-draw.ts` draws whatever name MapLibre reports missing. This module
 * holds the glyphs, the names and the expressions; it touches no DOM, so it
 * is tested in node.
 */
import {
  type MapKind as ContractKind,
  MAP_KIND_CATEGORIES,
  MAP_KINDS,
  mapKindOf,
} from "@cellar-assistant/contracts/map-tiles";
import type { ExpressionSpecification } from "maplibre-gl";
import { MAP_KIND_ORDER, type MapKind } from "@/lib/tokens";
import {
  type FilterKind,
  filterKindOfCategory,
  type PlaceKind,
} from "../core/map-places";

/* -------------------------------------------------------------------------- */
/* Glyphs                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Each kind's glyph on Lucide's 24 grid (L19: one per kind, 8 kinds): the
 * kit's own glyphs (`app/parts/glyphs.ts`), Lucide's Martini for a bar,
 * `store` for a shop and `bed-double` for a hotel, and a plain dot for the
 * rest. Copied as path data because a canvas draws them (`Path2D`), not
 * React. A path ending in `z` with no stroke-only meaning is still stroked;
 * `DOT_GLYPH` is the one glyph that is filled.
 */
export const PIN_GLYPHS = {
  food: [
    "M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10",
    "M17 21V3c-2 1-3.5 3.5-3.5 7v3H17",
  ],
  bar: ["M8 22h8", "M12 11v11", "m19 3-7 8-7-8Z"],
  beer: [
    "M5 7h10v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z",
    "M15 10h2.5a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5H15",
    "M8.5 11v5M11.5 11v5",
    "M5 7a2.5 2.5 0 0 1 2.5-3h5A2.5 2.5 0 0 1 15 7",
  ],
  wine: ["M8 3h8v5a4 4 0 0 1-8 0z", "M12 12v8M8.5 20h7"],
  coffee: [
    "M5 8h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z",
    "M16 9h1.5a2.5 2.5 0 0 1 0 5H16",
    "M4 21h13",
  ],
  shop: [
    "M15 21v-5a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v5",
    "M17.774 10.31a1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.451 0 1.12 1.12 0 0 0-1.548 0 2.5 2.5 0 0 1-3.452 0 1.12 1.12 0 0 0-1.549 0 2.5 2.5 0 0 1-3.77-3.248l2.889-4.184A2 2 0 0 1 7 2h10a2 2 0 0 1 1.653.873l2.895 4.192a2.5 2.5 0 0 1-3.774 3.244",
    "M4 10.95V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8.05",
  ],
  hotel: [
    "M2 20v-8a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v8",
    "M4 10V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4",
    "M12 4v6",
    "M2 18h20",
  ],
  other: [],
} as const satisfies Record<MapKind, readonly string[]>;

/** The other kind's glyph: a filled dot this many grid units across. */
export const DOT_GLYPH_DIAMETER = 7;

export type PinGlyph = keyof typeof PIN_GLYPHS;

/** Lucide's Bookmark: the want-to-try badge, as everywhere else. */
export const BOOKMARK_GLYPH = [
  "M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z",
] as const;

/**
 * Categories the map knows by name (the chips' table, `config/kind-categories.ts`,
 * reads it). A category outside it is still drawn (as other, or food by the
 * `_restaurant` suffix) and still filtered.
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

/**
 * The glyph a place's primary category draws: its kind (`mapKindOf`, the
 * mapping the index and the tiles share), other when it has none.
 */
export function pinGlyphOf(category: string | null | undefined): PinGlyph {
  return mapKindOf(category) ?? "other";
}

/** The tile's `kind` property: the place's primary category, or absent. */
const CATEGORY: ExpressionSpecification = ["coalesce", ["get", "kind"], ""];

/**
 * A `places` feature's kind (`mapKindOf` as an expression): its primary
 * category's kind, food for any `_restaurant`, other for the rest.
 */
export function kindExpression(): ExpressionSpecification {
  const out: unknown[] = ["match", CATEGORY];
  for (const kind of MAP_KINDS) {
    const categories = MAP_KIND_CATEGORIES[kind];
    if (categories.length > 0) out.push([...categories], kind);
  }
  out.push([
    "case",
    [">=", ["index-of", "_restaurant", CATEGORY], 0],
    "food",
    "other",
  ]);
  return out as ExpressionSpecification;
}

/** The glyph name for a tile feature, as a style expression: its kind. */
export function glyphExpression(): ExpressionSpecification {
  return kindExpression();
}

/**
 * A colour per kind as an expression over a `places` feature (by its
 * category) or a `dots` feature (by its slot `k`, `DOTS_KIND_PROP`).
 */
export function kindColorExpression(
  colours: Readonly<Record<MapKind, string>>,
): ExpressionSpecification {
  const out: unknown[] = ["match", kindExpression()];
  for (const kind of MAP_KIND_ORDER) {
    if (kind !== "other") out.push(kind, colours[kind]);
  }
  out.push(colours.other);
  return out as ExpressionSpecification;
}

export function slotColorExpression(
  colours: Readonly<Record<MapKind, string>>,
): ExpressionSpecification {
  const out: unknown[] = ["match", ["coalesce", ["get", "k"], -1]];
  MAP_KINDS.forEach((kind, i) => {
    out.push(i, colours[kind]);
  });
  out.push(colours.other);
  return out as ExpressionSpecification;
}

/* -------------------------------------------------------------------------- */
/* Kinds (the kind chips)                                                      */
/* -------------------------------------------------------------------------- */

/**
 * A category's kind for "In view" (`tile-view.ts`), by the mapping the index
 * and the tiles share (`mapKindOf`, F-24): the Beer and Wine slots are bars
 * here, and shop and hotel, which are not chips, count as other.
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
 * The chips as a filter over a `places` feature, or null for no chips. A
 * place passes by its primary category's kind (FR-8: the kind its pin
 * shows), so a bar with a café category is not a Coffee pin, as it is not
 * in the server's Coffee count.
 */
export function kindsFilter(
  kinds: readonly FilterKind[],
): ExpressionSpecification | null {
  if (kinds.length === 0) return null;
  return [
    "in",
    kindExpression(),
    ["literal", Array.from(new Set(kinds)).sort()],
  ];
}

/** The same chips over a `dots` feature, by its kind slot. */
export function dotsKindsFilter(
  kinds: readonly FilterKind[],
): ExpressionSpecification | null {
  if (kinds.length === 0) return null;
  const slots = MAP_KINDS.flatMap((kind: ContractKind, i) =>
    (kinds as readonly string[]).includes(kind) ? [i] : [],
  );
  return ["in", ["coalesce", ["get", "k"], -1], ["literal", slots]];
}

/* -------------------------------------------------------------------------- */
/* Names                                                                       */
/* -------------------------------------------------------------------------- */

/** A list place's band: 0 (on a list, not yet banded) to 5. */
export type Band = 0 | 1 | 2 | 3 | 4 | 5;

export type PinImage =
  | { kind: "place"; glyph: PinGlyph }
  | {
      /** Your place: the kind disc in its band's ring, with its rank chip. */
      kind: "rank";
      band: Band;
      glyph: PinGlyph;
      rank: number | null;
    }
  | {
      kind: "cluster";
      /**
       * The count, drawn in the sprite: two bubbles that touch hide each
       * other whole, never mixing their digits into one number (F-144).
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
export type MarkImage = Extract<PinImage, { kind: "place" } | { kind: "rank" }>;

export const PIN_IMAGE_PREFIX = "ca-";

/** A lit mark's name: the mark's own, behind this. */
export const LIT_PREFIX = `${PIN_IMAGE_PREFIX}lit~`;

const asBand = (value: string | undefined): Band | null => {
  if (value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 5 ? (n as Band) : null;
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
    return mark && (mark.kind === "place" || mark.kind === "rank")
      ? { kind: "lit", mark }
      : null;
  }
  if (!name.startsWith(PIN_IMAGE_PREFIX)) return null;
  const [head, ...parts] = name.slice(PIN_IMAGE_PREFIX.length).split(":");
  switch (head) {
    case "place": {
      const glyph = asGlyph(parts[0]);
      return glyph && parts.length === 1 ? { kind: "place", glyph } : null;
    }
    case "rank": {
      const band = asBand(parts[0]);
      const glyph = asGlyph(parts[1]);
      return band !== null && glyph
        ? { kind: "rank", band, glyph, rank: asRank(parts[2]) }
        : null;
    }
    case "cluster":
      return parts.length === 1
        ? { kind: "cluster", count: asRank(parts[0]) }
        : null;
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
    case "cluster":
      return `${p}cluster:${image.count ?? ""}`;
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
/** On one of the viewer's lists: a band (0 included, FR-2) or a rank. */
export const LISTED: ExpressionSpecification = [
  "any",
  ["has", "band"],
  ["has", "rank"],
];
const RANK: ExpressionSpecification = [
  "case",
  ["has", "rank"],
  ["to-string", ["get", "rank"]],
  "",
];

/**
 * A point's `prio` (`PointPriority`, L17): 0 yours or listed, 1 rated, 2 the
 * rest. A tile from before #1092 carries none; it is derived the same way.
 */
export const PRIO: ExpressionSpecification = [
  "coalesce",
  ["get", "prio"],
  [
    "case",
    ["any", LISTED, ["==", ["get", "mine"], true]],
    0,
    ["has", "rating"],
    1,
    2,
  ],
];

/** Your places (prio 0): never dots, drawn whether or not they fit (L17). */
export const MINE: ExpressionSpecification = ["==", PRIO, 0];
/** Every other place: a dot, and a pin where it fits. */
export const NOT_MINE: ExpressionSpecification = [">=", PRIO, 1];

/** The sprite a `places` feature draws. */
export function placeImageExpression(): ExpressionSpecification {
  const glyph = glyphExpression();
  return [
    "case",
    LISTED,
    [
      "concat",
      `${PIN_IMAGE_PREFIX}rank:`,
      ["to-string", BAND],
      ":",
      glyph,
      ":",
      RANK,
    ],
    ["concat", `${PIN_IMAGE_PREFIX}place:`, glyph],
  ];
}

/** L18's lead kinds in words ("mostly coffee", "mostly bars"; the board's `MARK.lead`). */
export const LEAD_WORDS = {
  food: "food",
  bar: "bars",
  beer: "beer",
  wine: "wine",
  coffee: "coffee",
  shop: "shops",
  hotel: "hotels",
} as const satisfies Record<ContractKind, string>;

const LEAD_TEXT: ExpressionSpecification = [
  "concat",
  "mostly ",
  [
    "match",
    ["coalesce", ["get", "lead"], ""],
    ...MAP_KINDS.flatMap((kind) => [kind, LEAD_WORDS[kind]]),
    "",
  ],
] as unknown as ExpressionSpecification;

const SUB = { "font-scale": 0.85 } as const;

/**
 * A cluster's words (L18, Map board § mapperf): a small cluster (it carries
 * `name`, up to `CLUSTER_NAMED_MAX`) names its best place, its rank when that
 * place is ranked and how many more it holds ("Saint Agnes / #2 · +12 more").
 * A big one never names a place: its area ("Shibuya"), and under it the
 * lead kind when one stands out ("mostly coffee"); with no area, the lead
 * alone. A cluster with neither says nothing; the count in it stands.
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
    SUB,
  ],
  ["has", "area"],
  [
    "case",
    ["has", "lead"],
    ["format", ["get", "area"], {}, "\n", {}, LEAD_TEXT, SUB],
    ["get", "area"],
  ],
  ["has", "lead"],
  LEAD_TEXT,
  "",
];

/** The sprite a `clusters` feature draws: neutral, its count inside. */
export function clusterImageExpression(): ExpressionSpecification {
  return [
    "concat",
    `${PIN_IMAGE_PREFIX}cluster:`,
    ["to-string", ["coalesce", ["get", "count"], ""]],
  ];
}

/**
 * F-27: a point's placement order, its `prio` (0 first, so it wins a
 * collision), then the better rated. A lower key is placed first.
 */
export function placeSortKey(): ExpressionSpecification {
  return ["-", ["*", PRIO, 10], ["coalesce", ["get", "rating"], 0]];
}

/** A rank for ordering; no rank sorts after every rank. */
const RANK_ORDER: ExpressionSpecification = [
  "coalesce",
  ["get", "rank"],
  99999,
];

/**
 * Your places' draw order (A168: "where they crowd, the better rank sits on
 * top"): a higher key draws later, so on top. Best band, then best rank.
 */
export function mineDrawKey(): ExpressionSpecification {
  return ["-", ["*", BAND, 100000], RANK_ORDER];
}

/** Your places' names: the better rank is placed first, so wins the space. */
export function mineLabelKey(): ExpressionSpecification {
  return ["-", RANK_ORDER, ["*", BAND, 100000]];
}

/**
 * F-16: a cluster's (and its label's) placement order: a cluster holding a
 * list place first, so it keeps its label, then the bigger.
 */
export function clusterSortKey(): ExpressionSpecification {
  return [
    "-",
    ["case", ["any", ["has", "band"], ["has", "rank"]], 0, 1e7],
    ["coalesce", ["get", "count"], 0],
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

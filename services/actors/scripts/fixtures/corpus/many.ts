/**
 * The people and files of Finish-many (qa2 PR 2, FRESH-06): To finish with 240 drafts, and a
 * 200-row spreadsheet with an account it was made for. Pure data, so `many.test.ts` holds the
 * board's counts without a stack; the stages `many-drafts` and `many-import` write it.
 *
 * Both start from `first-run`, not `full`: a draft that is ready is a drink the catalog lacks
 * (LB11's R14), and `full` has the whole cast in its catalog. The drinks are the cast's own
 * (`demo-seed-data.ts` and `scale.ts`), in the board's order where the board names them.
 */
import { type DemoItem, ITEMS } from "../../demo-seed-data.ts";
import { rng } from "../lib/api.ts";
import { scaleCorpus } from "./scale.ts";

/** The two cellars the boards file into. */
export const MANY_CELLARS = ["Home Cellar", "Lake House Fridge"] as const;
export type ManyCellar = (typeof MANY_CELLARS)[number];

/** Every drink of the cast, by key. */
export const manyCast = (): ReadonlyMap<string, DemoItem> =>
  new Map([...ITEMS, ...scaleCorpus().items].map((i) => [i.key, i]));

/** Its year: a wine's vintage, a tea's harvest. */
const vintageOf = (i: DemoItem): string | undefined => {
  const year = i.attrs.vintage ?? i.attrs.harvestYear;
  return typeof year === "string" || typeof year === "number"
    ? String(year).slice(0, 4)
    : undefined;
};

/** `n` bottle counts of 1 to 12 that add up to `total`, the same ones every run. */
export function bottleCounts(n: number, total: number, seed: string): number[] {
  if (total < n || total > n * 12)
    throw new Error(`${total} bottles don't fit ${n} drinks`);
  const next = rng(seed);
  const usual = [1, 1, 1, 2, 2, 3, 3, 4, 6];
  const out = Array.from(
    { length: n },
    () => usual[Math.floor(next() * usual.length)] ?? 1,
  );
  let over = out.reduce((s, q) => s + q, 0) - total;
  for (let i = 0; over !== 0; i = (i + 1) % n) {
    const q = out[i] ?? 1;
    if (over > 0 && q > 1) {
      out[i] = q - 1;
      over--;
    } else if (over < 0 && q < 12) {
      out[i] = q + 1;
      over++;
    }
  }
  return out;
}

/** Takes drinks from the cast once each: by key first, then the next ones that fit. */
function takeFrom(cast: ReadonlyMap<string, DemoItem>) {
  const left = new Map(cast);
  const key = (k: string): DemoItem => {
    const i = left.get(k);
    if (i === undefined) throw new Error(`the cast has no free drink ${k}`);
    left.delete(k);
    return i;
  };
  const next = (n: number, fits: (i: DemoItem) => boolean): DemoItem[] => {
    const found = [...left.values()].filter(fits).slice(0, n);
    if (found.length < n) throw new Error(`the cast is ${n} drinks short`);
    for (const i of found) left.delete(i.key);
    return found;
  };
  return { key, next };
}

/* ── To finish: 240 drafts ─────────────────────────────────────────────────────────────── */

/** What the board's chips count; `READY` is the other 171. */
export type ManyNeed =
  | "READY"
  | "SEVERAL_MATCHES"
  | "NO_YEAR"
  | "CHECK_NAME"
  | "NO_KIND"
  | "NO_NAME"
  | "PHOTO"
  | "NO_CELLAR";

export type ManyDraft = {
  /** The cast key, or a key of its own for a draft that is no drink yet. */
  readonly key: string;
  readonly need: ManyNeed;
  readonly type: DemoItem["type"];
  readonly name?: string;
  readonly maker?: string;
  readonly country?: string;
  readonly attrs: Readonly<Record<string, unknown>>;
  readonly quantity: number;
  readonly cellar: ManyCellar | null;
  /** Days before the fixture day it was last touched. */
  readonly daysAgo: number;
  /** `SEVERAL_MATCHES`: the catalog drinks it may be, best first. */
  readonly candidates?: readonly string[];
  /** The cast key whose label photo it carries, when it came from the camera. */
  readonly photo?: string;
};

export const MANY_COUNTS = {
  drafts: 240,
  ready: 171,
  bottles: 402,
  cellars: { "Home Cellar": [158, 371], "Lake House Fridge": [13, 31] },
  needs: {
    SEVERAL_MATCHES: 24,
    NO_YEAR: 22,
    CHECK_NAME: 8,
    NO_KIND: 6,
    /** The chip "No name": three failed photos among them (LB15). */
    NO_NAME: 6,
    NO_CELLAR: 3,
  },
} as const;

/** The board's Ready rows, in its order: cast key, bottles. */
const READY_ROWS: readonly (readonly [string, number])[] = [
  ["x_w004", 6],
  ["x_s016", 1],
  ["x_w000", 3],
  ["x_s028", 1],
  ["x_w028", 2],
  ["x_s003", 1],
  ["x_b050", 12],
  ["x_w044", 6],
  ["x_w012", 2],
  ["x_w008", 3],
];

const without = (
  attrs: Readonly<Record<string, unknown>>,
  key: string,
): Record<string, unknown> =>
  Object.fromEntries(Object.entries(attrs).filter(([k]) => k !== key));

/** The drafts, and the drinks the catalog holds so that 24 of them match several. */
export function manyDrafts(): {
  readonly drafts: readonly ManyDraft[];
  readonly catalog: readonly DemoItem[];
} {
  const take = takeFrom(manyCast());
  const drafts: ManyDraft[] = [];
  const draft = (
    need: ManyNeed,
    i: DemoItem,
    daysAgo: number,
    over: Partial<ManyDraft> = {},
  ): void => {
    drafts.push({
      key: i.key,
      need,
      type: i.type,
      name: i.name,
      ...(i.brand === "" ? {} : { maker: i.brand }),
      country: i.country,
      attrs: i.attrs,
      quantity: 1,
      cellar: "Home Cellar",
      daysAgo,
      photo: i.key,
      ...over,
    });
  };
  const wine = (i: DemoItem) => i.type === "WINE";

  // The board's own rows first, so no other group takes their drinks.
  const ready = READY_ROWS.map(([key]) => take.key(key));
  const corralejo = [take.key("x_s007"), take.key("x_s013")];
  const gloger = take.key("x_b047");
  const yearless = ["w_tondonia", "w_billecart", "w_musar"].map(take.key);
  const yearlessLater = ["x_w025", "x_w002"].map(take.key);
  const square = take.key("x_w022");
  const houseRed = take.key("x_w048");
  const barefoot = take.key("x_w034");
  const nevel = take.key("x_b009");
  // Six coffees with a label photo: with none, a name was typed and needs no check.
  const misread = [
    "x_c001",
    "x_c003",
    "x_c007",
    "x_c009",
    "x_c011",
    "x_c013",
  ].map(take.key);

  // Several matches: the read named the maker's drink, and the catalog has more than one like it.
  const several = [
    gloger,
    ...take.next(16, (i) => i.type === "BEER"),
    ...take.next(6, (i) => i.type === "SPIRIT"),
  ];
  draft("SEVERAL_MATCHES", corralejo[0] as DemoItem, 0, {
    key: "many:corralejo",
    name: "Tequila Corralejo",
    candidates: corralejo.map((i) => i.key),
    photo: "x_s007",
  });
  several.forEach((i, n) => {
    const like = several.filter((o) => o.type === i.type && o.key !== i.key);
    const other = like[n % like.length];
    if (other === undefined) throw new Error(`nothing is like ${i.name}`);
    draft("SEVERAL_MATCHES", i, n === 0 ? 8 : 10 + (n % 5), {
      candidates: [i.key, other.key],
    });
  });

  // No year: a wine whose label or row had none, and nobody said "No vintage".
  const year = (i: DemoItem, daysAgo: number) =>
    draft("NO_YEAR", i, daysAgo, { attrs: without(i.attrs, "vintage") });
  yearless.forEach((i, n) => {
    year(i, n === 2 ? 1 : 0);
  });
  for (const i of yearlessLater) year(i, 8);
  take.next(17, wine).forEach((i, n) => {
    year(i, 9 + (n % 6));
  });

  // Check the name: read off a photo, not sure, and nobody has confirmed it (LB10).
  draft("CHECK_NAME", square, 1, { name: "California Square" });
  draft("CHECK_NAME", houseRed, 8);
  for (const [n, i] of misread.entries()) draft("CHECK_NAME", i, 9 + n);

  draft("NO_KIND", nevel, 9, { attrs: {} });
  take
    .next(5, (i) => i.type === "BEER")
    .forEach((i, n) => {
      draft("NO_KIND", i, 10 + n, { attrs: {} });
    });

  draft("NO_CELLAR", barefoot, 8, { cellar: null });
  for (const i of take.next(2, (d) => d.type === "SAKE"))
    draft("NO_CELLAR", i, 11, { cellar: null });

  // No name: three photos too blurry to read (Retake), three drafts saved without one.
  for (const [n, photo] of ["x_b003", "x_w050", "x_s005"].entries())
    drafts.push({
      key: `many:blurry-${n + 1}`,
      need: "PHOTO",
      type: n === 0 ? "BEER" : n === 1 ? "WINE" : "SPIRIT",
      attrs: {},
      quantity: 1,
      cellar: "Home Cellar",
      daysAgo: n === 0 ? 0 : 11 + n,
      photo,
    });
  for (const n of [1, 2, 3])
    drafts.push({
      key: `many:nameless-${n}`,
      need: "NO_NAME",
      type: n === 1 ? "BEER" : "SAKE",
      attrs: {},
      quantity: 1,
      cellar: "Home Cellar",
      daysAgo: 12 + n,
    });

  // The 171 that are ready: the board's ten, then the rest of the cast.
  ready.push(...take.next(MANY_COUNTS.ready - ready.length, () => true));
  const [home, homeBottles] = MANY_COUNTS.cellars["Home Cellar"];
  const [lake, lakeBottles] = MANY_COUNTS.cellars["Lake House Fridge"];
  const named = READY_ROWS.map(([, n]) => n);
  const counts = [
    ...named,
    ...bottleCounts(
      home - named.length,
      homeBottles - named.reduce((s, n) => s + n, 0),
      "many:home",
    ),
    ...bottleCounts(lake, lakeBottles, "many:lake"),
  ];
  for (const [n, i] of ready.entries()) {
    draft("READY", i, 8, {
      quantity: counts[n] ?? 1,
      cellar: n < home ? "Home Cellar" : "Lake House Fridge",
    });
  }
  return { drafts, catalog: [...corralejo, ...several] };
}

/* ── The import: 200 rows ──────────────────────────────────────────────────────────────── */

export const IMPORT_COUNTS = {
  rows: 200,
  ready: 143,
  readyBottles: 321,
  /** Ready rows the catalog lacks. */
  readyNew: 59,
  have: 40,
  haveBottles: 91,
  /** Of `have`: the rest wait in To finish. */
  inCellar: 38,
  notReady: { NO_KIND: 3, NO_YEAR: 6, SEVERAL_MATCHES: 5, NO_NAME: 3 },
} as const;

export type ImportGroup =
  | "NEW"
  | "CATALOG"
  | "IN_CELLAR"
  | "IN_DRAFT"
  | keyof typeof IMPORT_COUNTS.notReady;

export type ImportFileRow = {
  readonly group: ImportGroup;
  /** The cast drink it is, unless it has no name or matches several. */
  readonly item?: DemoItem;
  readonly name: string;
  readonly maker: string;
  readonly year: string;
  readonly style: string;
  readonly quantity: number;
  readonly price: string;
};

/** A style as a person's own spreadsheet says it, in words the import knows as a kind. */
const STYLE_WORDS: Readonly<Record<string, string>> = {
  RED: "Red",
  WHITE: "White",
  ROSE: "Rosé",
  SPARKLING: "Sparkling",
  DESSERT: "Dessert wine",
  INDIA_PALE_ALE: "IPA",
  HEFEWEIZEN: "Hefeweizen",
  CREAM_ALE: "Cream ale",
  STOUT: "Stout",
  SAISON: "Saison",
  PILSENER_PILSNER_PILS: "Pilsner",
  FLANDERS_RED_ALE: "Flanders red ale",
  PALE_ALE: "Pale ale",
  DOPPELBOCK: "Doppelbock",
  WITBIER: "Witbier",
  WEIZENBOCK: "Weizen bock",
  GEUZE: "Geuze",
  HELLES: "Helles",
  BLONDE_ALE: "Blonde ale",
  WILD_BEER: "Wild beer",
  BROWN_ALE: "Brown ale",
  OUD_BRUIN: "Oud bruin beer",
  SCOTCH: "Scotch",
  BOURBON: "Bourbon",
  GIN: "Gin",
  MEZCAL: "Mezcal",
  AMARO_APERITIF_VERMOUTH: "Amaro",
  RUM: "Rum",
  TEQUILA: "Tequila",
  WHISKEY: "Whiskey",
};

export function styleWordOf(i: DemoItem): string {
  if (i.type === "COFFEE") return "Coffee";
  if (i.type === "SAKE") return "Sake";
  if (i.type === "TEA") return i.attrs.category === "oolong" ? "Oolong" : "Tea";
  const style = String(i.attrs.style ?? i.attrs.spiritType);
  const word = STYLE_WORDS[style];
  if (word === undefined) throw new Error(`no word for the style ${style}`);
  return word;
}

/** The rows the board names: cast key, bottles. */
const NAMED: Readonly<
  Record<
    Exclude<ImportGroup, "SEVERAL_MATCHES" | "NO_NAME">,
    readonly (readonly [string, number])[]
  >
> = {
  CATALOG: [
    ["x_w004", 6],
    ["s_montenegro", 1],
    ["b_allagash", 6],
    ["x_w025", 3],
    ["x_b009", 4],
    ["x_w002", 2],
    ["x_b035", 6],
    ["w_billecart", 3],
  ],
  NEW: [
    ["x_b051", 2],
    ["x_s029", 1],
    ["w_guiraud", 2],
  ],
  IN_CELLAR: [
    ["x_b031", 6],
    ["s_hendricks", 1],
    ["t_tieguanyin", 2],
    ["b_celebrator", 4],
  ],
  IN_DRAFT: [
    ["x_s016", 1],
    ["x_w012", 2],
  ],
  NO_KIND: [
    ["x_b050", 12],
    ["x_b047", 6],
    ["x_s028", 1],
  ],
  NO_YEAR: [
    ["w_tondonia", 2],
    ["w_musar", 1],
    ["x_w000", 3],
    ["x_w008", 2],
    ["x_w028", 1],
    ["x_w044", 2],
  ],
};

/**
 * Rows whose name fits more than one drink of the catalog: the name as typed, its maker, its
 * style, its bottles and the drinks it could be.
 */
const SEVERAL: readonly {
  readonly name: string;
  readonly maker: string;
  readonly style: string;
  readonly quantity: number;
  readonly like: readonly string[];
}[] = [
  {
    name: "Tequila Corralejo",
    maker: "Tequila Corralejo",
    style: "Tequila",
    quantity: 1,
    like: ["x_s007", "x_s013"],
  },
  {
    name: "Black Heron Rye",
    maker: "",
    style: "Rye",
    quantity: 2,
    like: ["x_s014", "x_s004", "x_s022"],
  },
  {
    name: "Ballycroft 12",
    maker: "",
    style: "Whiskey",
    quantity: 1,
    like: ["x_s011", "x_s024"],
  },
  {
    name: "Pocket Change Ale",
    maker: "",
    style: "Ale",
    quantity: 6,
    like: ["x_b038", "x_b039", "x_b018"],
  },
  {
    name: "Slow Ferry Beer",
    maker: "",
    style: "Beer",
    quantity: 4,
    like: ["x_b021", "x_b026"],
  },
];

/**
 * The other new drinks. Each has a name nothing in the cast looks like, by the import's own rule
 * (`catalog-look-alikes.ts`), so the import calls it new and not "Several matches".
 */
const NEW_KEYS = [
  "x_b000",
  "x_b001",
  "x_b003",
  "x_b005",
  "x_b007",
  "x_b011",
  "x_b013",
  "x_b017",
  "x_b019",
  "x_b022",
  "x_b025",
  "x_b029",
  "x_b036",
  "x_b037",
  "x_b040",
  "x_b041",
  "x_b057",
  "x_b058",
  "x_b059",
  "x_c000",
  "x_c001",
  "x_c003",
  "x_c004",
  "x_c007",
  "x_c009",
  "x_c011",
  "x_c013",
  "x_k002",
  "x_k005",
  "x_k008",
  "x_s000",
  "x_s001",
  "x_s003",
  "x_s005",
  "x_s008",
  "x_s009",
  "x_s015",
  "x_s017",
  "x_s020",
  "x_s021",
  "x_s025",
  "x_s027",
  "x_t004",
  "x_t008",
  "x_w003",
  "x_w005",
  "x_w006",
  "x_w007",
  "x_w013",
  "x_w014",
  "x_w022",
  "x_w026",
  "x_w032",
  "x_w034",
  "x_w042",
  "x_w048",
] as const;

/**
 * Left out of the catalog, or a row meant to be new would have a look-alike there: Hay Loft Pale
 * Ale (Hay Loft Pils) and Château Qanafar Rouge (Château Musar Rouge). The other two are wines
 * with no year, which a matched row can't name.
 */
const LEFT_OUT = ["x_b002", "x_w035", "x_w027", "x_w050"] as const;

/** The order of the file's first rows: the board's, by cast key ("" is Tequila Corralejo). */
const FILE_ORDER = [
  "x_w004",
  "s_montenegro",
  "x_b051",
  "b_allagash",
  "x_w025",
  "x_b009",
  "x_w002",
  "x_b035",
  "x_s029",
  "w_billecart",
] as const;

export function importFile(): {
  readonly rows: readonly ImportFileRow[];
  /** What the catalog holds before the import. */
  readonly catalog: readonly DemoItem[];
} {
  const take = takeFrom(manyCast());
  const next = rng("many:price");
  const price = (type: DemoItem["type"]) => {
    const dear = type === "WINE" || type === "SPIRIT" || type === "SAKE";
    const [from, span] = dear ? [14, 50] : [3, 14];
    return `$${from + Math.floor(next() * span)}.${next() < 0.7 ? "99" : "50"}`;
  };
  const row = (group: ImportGroup, i: DemoItem, quantity: number) => ({
    group,
    item: i,
    name: i.name,
    maker: i.brand,
    year:
      group === "NO_YEAR"
        ? ""
        : (vintageOf(i) ?? (i.type === "WINE" ? "NV" : "")),
    style: group === "NO_KIND" ? "" : styleWordOf(i),
    quantity,
    // The board's own example cell.
    price: i.key === "x_w004" ? "$14.99" : price(i.type),
  });
  const named = Object.entries(NAMED).map(
    ([group, list]) =>
      [
        group as ImportGroup,
        list.map(([key, n]) => [take.key(key), n] as const),
      ] as const,
  );
  const fresh = NEW_KEYS.map(take.key);
  for (const k of LEFT_OUT) take.key(k);
  const like = [...new Set(SEVERAL.flatMap((s) => s.like))].map(take.key);
  const rows: ImportFileRow[] = named.flatMap(([group, list]) =>
    list.map(([i, n]) => row(group, i, n)),
  );
  const readyCatalog = IMPORT_COUNTS.ready - IMPORT_COUNTS.readyNew;
  const readyLeft =
    IMPORT_COUNTS.ready - NAMED.NEW.length - NAMED.CATALOG.length;
  const sum = (groups: readonly ImportGroup[]) =>
    rows
      .filter((r) => groups.includes(r.group))
      .reduce((s, r) => s + r.quantity, 0);
  const counts = bottleCounts(
    readyLeft,
    IMPORT_COUNTS.readyBottles - sum(["NEW", "CATALOG"]),
    "many:ready",
  );
  const home = bottleCounts(
    IMPORT_COUNTS.inCellar - NAMED.IN_CELLAR.length,
    IMPORT_COUNTS.haveBottles - sum(["IN_CELLAR", "IN_DRAFT"]),
    "many:have",
  );
  const any = () => true;
  const more: ImportFileRow[] = [
    ...take
      .next(readyCatalog - NAMED.CATALOG.length, any)
      .map((i, n) => row("CATALOG", i, counts[n] ?? 1)),
  ];
  const at = more.length;
  more.push(
    ...take
      .next(IMPORT_COUNTS.inCellar - NAMED.IN_CELLAR.length, any)
      .map((i, n) => row("IN_CELLAR", i, home[n] ?? 1)),
    ...fresh.map((i, n) => row("NEW", i, counts[at + n] ?? 1)),
    ...SEVERAL.map((s) => ({
      group: "SEVERAL_MATCHES" as const,
      name: s.name,
      maker: s.maker,
      year: "",
      style: s.style,
      quantity: s.quantity,
      price: price("BEER"),
    })),
    ...["Kettle House", "Hinterland", "Old Lockworks"].map((maker, n) => ({
      group: "NO_NAME" as const,
      name: "",
      maker,
      year: "",
      style: n === 2 ? "Bourbon" : "Pale ale",
      quantity: n + 1,
      price: price("BEER"),
    })),
  );
  // The board's rows lead; the rest are shuffled, as a file kept over the years is.
  const shuffle = rng("many:order");
  const rank = (r: ImportFileRow): number => {
    const k = (FILE_ORDER as readonly string[]).indexOf(r.item?.key ?? "?");
    return k >= 0 ? k - FILE_ORDER.length : shuffle();
  };
  const all = [...rows, ...more]
    .map((r, n) => [rank(r), n, r] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([, , r]) => r);
  return {
    rows: all,
    catalog: [
      ...all.flatMap((r) =>
        r.item !== undefined && ["CATALOG", "IN_CELLAR"].includes(r.group)
          ? [r.item]
          : [],
      ),
      ...like,
    ],
  };
}

const cell = (text: string): string =>
  /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;

/** The file itself. "Vint." is a header the import has to guess at, as the board draws it. */
export const importCsv = (rows: readonly ImportFileRow[]): string =>
  [
    ["Description", "Winery", "Vint.", "Style", "Qty", "Price"],
    ...rows.map((r) => [
      r.name,
      r.maker,
      r.year,
      r.style,
      String(r.quantity),
      r.price,
    ]),
  ]
    .map((r) => `${r.map(cell).join(",")}\n`)
    .join("");

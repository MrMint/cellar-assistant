/**
 * DSA-56 · Add-desktop `import-map`: each file column is mapped once to
 * Name, Maker, Year, Kind or Bottles, or skipped. The map is guessed from
 * the headers and every header menu can change it.
 */
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { Sheet } from "./parse";

export const FIELDS = [
  "name",
  "maker",
  "year",
  "kind",
  "bottles",
  "skip",
] as const;
export type Field = (typeof FIELDS)[number];

/** The header menu's words (the board's six options). */
export const FIELD_WORDS: Readonly<Record<Field, string>> = {
  name: "Name",
  maker: "Maker",
  year: "Year",
  kind: "Kind",
  bottles: "Bottles",
  skip: "Skip this column",
};

/** One per file column. */
export type ColumnMap = readonly Field[];

const HEADER_WORDS: Readonly<Record<Exclude<Field, "skip">, RegExp>> = {
  name: /^(name|wine|beer|spirit|sake|tea|coffee|item|product|title|label|bottle name)$/,
  maker:
    /^(maker|producer|winery|brewery|distillery|brand|roaster|brewer|estate|house)$/,
  year: /^(year|vintage|yr)$/,
  kind: /^(kind|type|category|style|varietal|variety|class)$/,
  bottles: /^(bottles|qty|quantity|count|number|amount|units|#|on hand)$/,
};

const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/** Each field to the first header that names it; the rest skipped. */
export function guessMap(headers: readonly string[]): Field[] {
  const map: Field[] = headers.map(() => "skip");
  for (const field of Object.keys(HEADER_WORDS) as Exclude<Field, "skip">[]) {
    const column = headers.findIndex(
      (header, index) =>
        map[index] === "skip" && HEADER_WORDS[field].test(norm(header)),
    );
    if (column >= 0) map[column] = field;
  }
  // No header named the name: the first column is the likeliest.
  if (!map.includes("name") && map[0] === "skip") map[0] = "name";
  return map;
}

/** Column `column` is now `field`; a column that had it before is skipped. */
export function assignField(
  map: ColumnMap,
  column: number,
  field: Field,
): Field[] {
  return map.map((current, index) => {
    if (index === column) return field;
    if (field !== "skip" && current === field) return "skip";
    return current;
  });
}

/** Words that say a kind, checked in this order (sake before rice wine). */
const KIND_WORDS: readonly (readonly [ApiItemType, RegExp])[] = [
  ["SAKE", /\b(sake|junmai|ginjo|daiginjo|honjozo|nigori|namazake|koshu)\b/],
  [
    "TEA",
    /\b(tea|oolong|sencha|matcha|gyokuro|puerh|pu-erh|pu'er|darjeeling|assam|earl grey|chai|rooibos|tisane|genmaicha|hojicha|tieguanyin|white tea|green tea|black tea)\b/,
  ],
  [
    "COFFEE",
    /\b(coffee|espresso|arabica|robusta|roast|single origin|decaf|geisha|gesha)\b/,
  ],
  [
    "BEER",
    /\b(beer|ale|lager|ipa|neipa|stout|porter|pils|pilsner|pilsener|helles|hell|bock|doppelbock|dunkel|weiss|weizen|hefeweizen|witbier|wit|saison|sour|gose|geuze|gueuze|lambic|kriek|tripel|dubbel|quadrupel|quad|kolsch|kölsch|bitter|cider|marzen|märzen|rauchbier|barleywine|altbier)\b/,
  ],
  [
    "SPIRIT",
    /\b(spirit|whisky|whiskey|scotch|bourbon|rye|single malt|rum|ron|rhum|gin|vodka|tequila|mezcal|brandy|cognac|armagnac|calvados|grappa|pisco|amaro|liqueur|aperitif|apéritif|vermouth|absinthe|baijiu|shochu|soju|eau de vie|aquavit|akvavit|bitters)\b/,
  ],
  [
    "WINE",
    /\b(wine|red|white|rosé|rose|sparkling|champagne|cava|prosecco|cremant|crémant|port|sherry|madeira|sauternes|riesling|chardonnay|cabernet|merlot|pinot|syrah|shiraz|grenache|malbec|zinfandel|sangiovese|nebbiolo|barolo|barbaresco|chianti|rioja|tempranillo|sauvignon|chenin|gewurztraminer|gewürztraminer|gruner|grüner|viognier|barbera|bordeaux|burgundy|bourgogne|beaujolais|dessert wine|orange wine|blend)\b/,
  ],
];

const EXACT_KINDS: Readonly<Record<string, ApiItemType>> = {
  wine: "WINE",
  beer: "BEER",
  spirit: "SPIRIT",
  spirits: "SPIRIT",
  coffee: "COFFEE",
  sake: "SAKE",
  tea: "TEA",
};

/** The file's kind words ("Oolong", "Scotch") as one of the six, or none. */
export function kindOf(text: string): ApiItemType | null {
  const value = norm(text);
  if (value === "") return null;
  const exact = EXACT_KINDS[value];
  if (exact !== undefined) return exact;
  for (const [type, words] of KIND_WORDS) {
    if (words.test(value)) return type;
  }
  return null;
}

/** Words for a bottle with no year, which are an answer, not a doubt. */
const NO_YEAR =
  /^(|n\.?\s?v\.?|non[-\s]?vintage|n\/?a|none|no|unknown|[-–—?]+)$/i;

/** A row's year, and whether the cell said exactly that. */
export type YearRead = { vintage: number | null; sure: boolean };

/**
 * The first four-digit year. A blank, "NV" or a dash is none, and `sure`; so
 * is one year with words round it. No year in it ("20199", "’98") or several
 * ("2019/2020") is not, so the row says "Check year" (R-84).
 */
export function yearReadOf(text: string): YearRead {
  const years = new Set(text.match(/\b(1[89]\d\d|20\d\d)\b/g) ?? []);
  const [first] = years;
  return first === undefined
    ? { vintage: null, sure: NO_YEAR.test(text.trim()) }
    : { vintage: Number(first), sure: years.size === 1 };
}

/** A four-digit year, else none ("NV", "–", blank). */
export const yearOf = (text: string): number | null => yearReadOf(text).vintage;

/** The most bottles one row holds (MC-import's bound). */
const BOTTLES_MAX = 99;

/** A row's bottles, and whether the cell said exactly that. */
export type BottleCount = { quantity: number; sure: boolean };

/**
 * Bottles, 1 to 99. Blank is one; a cell that holds one whole number in that
 * range ("6", "x6", "6 bottles") is that. Anything else ("lots", "-3",
 * "1.5", "5000") lands as the nearest count and is not `sure`, so the row
 * says "Check bottles" rather than passing as read (CAPTURE-14).
 */
export function bottlesOf(text: string): BottleCount {
  const cell = text.trim();
  if (cell === "") return { quantity: 1, sure: true };
  const whole = /^[^\d.,\-−–]*(\d+)[^\d.,\-−–]*$/.exec(cell);
  const found = whole?.[1] ?? /[-−–]?\d+/.exec(cell)?.[0].replace(/^[−–]/, "-");
  const asked = found === undefined ? 1 : Number(found);
  const quantity = Math.min(BOTTLES_MAX, Math.max(1, asked));
  return { quantity, sure: whole !== null && quantity === asked };
}

/** One row as the import reads it. `rowIndex` is the row's place in the file. */
export type ImportRow = {
  rowIndex: number;
  name: string;
  maker: string;
  itemType: ApiItemType | null;
  vintage: number | null;
  quantity: number;
  /** The Bottles cell didn't say `quantity` in so many words: "Check bottles". */
  checkBottles: boolean;
  /** The Year cell didn't say `vintage` in so many words: "Check year". */
  checkYear?: boolean;
};

/** The sheet's rows through the map; a row with no name is not a row. */
export function rowsOf(sheet: Sheet, map: ColumnMap): ImportRow[] {
  const at = (row: readonly string[], field: Field) => {
    const column = map.indexOf(field);
    return column < 0 ? "" : (row[column] ?? "");
  };
  const out: ImportRow[] = [];
  sheet.rows.forEach((row, rowIndex) => {
    const name = at(row, "name").trim();
    if (name === "") return;
    const bottles = bottlesOf(at(row, "bottles"));
    const year = yearReadOf(at(row, "year"));
    out.push({
      rowIndex,
      name,
      maker: at(row, "maker").trim(),
      itemType: kindOf(at(row, "kind")),
      vintage: year.vintage,
      quantity: bottles.quantity,
      checkBottles: !bottles.sure,
      ...(year.sure ? {} : { checkYear: true }),
    });
  });
  return out;
}

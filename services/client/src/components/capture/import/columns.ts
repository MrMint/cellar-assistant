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

/** A four-digit year, else none ("NV", "–", blank). */
export function yearOf(text: string): number | null {
  const found = /\b(1[89]\d\d|20\d\d)\b/.exec(text);
  return found === null ? null : Number(found[1]);
}

/** Bottles, 1 to 99 (MC-import's bounds); blank or nonsense is one. */
export function bottlesOf(text: string): number {
  const found = /\d+/.exec(text);
  if (found === null) return 1;
  return Math.min(99, Math.max(1, Number(found[0])));
}

/** One row as the import reads it. `rowIndex` is the row's place in the file. */
export type ImportRow = {
  rowIndex: number;
  name: string;
  maker: string;
  itemType: ApiItemType | null;
  vintage: number | null;
  quantity: number;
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
    out.push({
      rowIndex,
      name,
      maker: at(row, "maker").trim(),
      itemType: kindOf(at(row, "kind")),
      vintage: yearOf(at(row, "year")),
      quantity: map.includes("bottles") ? bottlesOf(at(row, "bottles")) : 1,
    });
  });
  return out;
}

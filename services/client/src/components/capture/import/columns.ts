/**
 * DSA-56 · Add-desktop `import-map`: each file column is mapped once to
 * Name, Maker, Year, Kind, Style or Bottles, or skipped. The map is guessed
 * from the headers, then the cells, and every header menu can change it.
 */
import { foldAccents } from "@cellar-assistant/contracts/batches";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { isNonVintageText } from "@/components/item-api/itemFormRules";
import type { Sheet } from "./parse";
import { hasWord, isKindName, KIND_WORDS, TEA_ALONE, WEISS } from "./words";

export const FIELDS = [
  "name",
  "maker",
  "year",
  "kind",
  "style",
  "bottles",
  "skip",
] as const;
export type Field = (typeof FIELDS)[number];

/** The header menu's words. */
export const FIELD_WORDS: Readonly<Record<Field, string>> = {
  name: "Name",
  maker: "Maker",
  year: "Year",
  kind: "Kind",
  style: "Style",
  bottles: "Bottles",
  skip: "Skip this column",
};

/** One per file column. */
export type ColumnMap = readonly Field[];

type Named = Exclude<Field, "skip">;

const headersOf = (words: string): ReadonlySet<string> =>
  new Set(words.split(/\s+/).filter((word) => word !== ""));

/**
 * Headers as `headerKey` leaves them (no case, accents, dots or spaces), in
 * English, German, French, Spanish, Italian and Portuguese (LB35).
 */
const HEADER_WORDS: Readonly<Record<Named, ReadonlySet<string>>> = {
  name: headersOf(`
    name wine beer spirit sake tea coffee item product title label bottlename
    winename beername itemname productname description desc descr
    wein weine bier biere weinname biername bezeichnung artikel produkt titel
    getrank etikett beschreibung
    nom vins nomduvin cuvee produit designation libelle etiquette titre boisson
    vino vinos cerveza nombredelvino producto etiqueta descripcion titulo
    articulo bebida
    nome vini birra nomevino nomedelvino prodotto etichetta descrizione titolo
    vinho vinhos cerveja nomedovinho produto rotulo descricao designacao`),
  maker: headersOf(`
    maker producer prod winery brewery distillery dist brand roaster roastery
    brewer estate house mfr mfg manufacturer
    weingut winzer erzeuger produzent hersteller kellerei brauerei brennerei
    destillerie marke rosterei
    producteur domaine chateau vigneron brasserie brasseur distillerie marque
    maison fabricant torrefacteur
    bodega bodegas productor elaborador viticultor cerveceria destileria marca
    fabricante tostador
    produttore aziendaagricola azienda tenuta birrificio distilleria marchio
    torrefazione
    produtor vinicola quinta herdade cervejaria destilaria`),
  year: headersOf(`
    year vintage vintageyear yr vint vtg vntg
    jahrgang jahr millesime annee anada cosecha ano annata anno vendemmia
    colheita safra`),
  kind: headersOf(`
    kind type category cat varietal variety class
    typ kategorie weinart getrankeart categorie tipo clase categoria tipologia
    classe tipodevino tipodivino tipodevinho typedevin`),
  style: headersOf(`
    style color colour subtype
    stil farbe weinfarbe couleur soustype estilo subtipo stile colore
    sottotipo cor`),
  bottles: headersOf(`
    bottles bottle btls btl bots bot bottlecount #ofbottles qty qnty quant
    quantity count cnt ct number amount amt units unit # onhand
    anzahl menge flaschen flasche flaschenzahl flaschenanzahl stuck stuckzahl
    bestand
    quantite qte bouteilles bouteille nb nbre unites
    cantidad cant botellas botella unidades uds existencias
    quantita qta bottiglie bottiglia numero pezzi unita giacenza
    quantidade qtd qtde garrafas garrafa`),
};

/** "No. of bottles", "Anzahl Flaschen", "Nb de bouteilles", "N° botellas". */
const NUMBER_OF_BOTTLES =
  /^(n|no|nr|nb|nbre|number|nombre|numero|anzahl|quantity|quantite|cantidad|quantita|quantidade)(of|der|de|di)?(bottles|flaschen|bouteilles|botellas|bottiglie|garrafas)$/;

/**
 * Words that mean this only where no plainer header does: "Art" is a kind in
 * German and a picture in English, a grape tells the kind when nothing else
 * says it, and "Cantina" is the winery or the cellar it lies in.
 */
const WEAK_WORDS: Readonly<Partial<Record<Named, ReadonlySet<string>>>> = {
  maker: headersOf("cantina adega casa"),
  kind: headersOf(`
    art sorte genre rebsorte rebsorten cepage cepages variedad variedades
    variedade uva uvas uve vitigno vitigni casta castas`),
};

/** "Vint.", "Qté" and "Sub-type" as `HEADER_WORDS` has them. */
const headerKey = (header: string) =>
  foldAccents(header.normalize("NFKC")).replace(/[^\p{L}\p{N}#]/gu, "");

/** Whether a header says that its column holds the drinks' names. */
export const namesTheName = (header: string): boolean => {
  const key = headerKey(header);
  return HEADER_WORDS.name.has(key) || key === "vin" || key === "nombre";
};

const headerNames = (key: string, field: Named): boolean =>
  HEADER_WORDS[field].has(key) ||
  (field === "bottles" && NUMBER_OF_BOTTLES.test(key));

/**
 * The field a header names, or none. Two words name another in another
 * language, so their cells say which: "Vin" is short for vintage or French
 * for the wine, "Nombre" is Spanish for the name or French for how many.
 */
const saidBy = (header: string, cells: readonly string[]): Named | null => {
  const key = headerKey(header);
  const mostly = (fits: RegExp) =>
    cells.filter((cell) => fits.test(cell)).length * 2 > cells.length;
  if (key === "vin") {
    return cells.length === 0 || mostly(YEAR_CELL) ? "year" : "name";
  }
  if (key === "nombre") return mostly(/^\d{1,3}$/) ? "bottles" : "name";
  return (
    (Object.keys(HEADER_WORDS) as Named[]).find((field) =>
      headerNames(key, field),
    ) ?? null
  );
};

/** A kind must be read in one of its cells at least. */
const weaklySaidBy = (header: string, cells: readonly string[]): Named | null =>
  (Object.keys(WEAK_WORDS) as Named[]).find(
    (field) =>
      WEAK_WORDS[field]?.has(headerKey(header)) &&
      (field !== "kind" ||
        cells.length === 0 ||
        cells.some((cell) => kindOf(cell) !== null)),
  ) ?? null;

const norm = (text: string) =>
  text.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Each field to the first header that names it; the rest skipped. `cellsIn`:
 * what a column holds, for a header that could be either of two.
 */
export function guessMap(
  headers: readonly string[],
  cellsIn: (column: number) => readonly string[] = () => [],
): Field[] {
  const map: Field[] = headers.map(() => "skip");
  const take = (field: Named | null, column: number) => {
    if (field !== null && map[column] === "skip" && !map.includes(field))
      map[column] = field;
  };
  headers.forEach((header, column) => {
    take(saidBy(header, cellsIn(column)), column);
  });
  headers.forEach((header, column) => {
    take(weaklySaidBy(header, cellsIn(column)), column);
  });
  // No header named the name: the first column is the likeliest.
  if (!map.includes("name") && map[0] === "skip") map[0] = "name";
  return map;
}

const cellsOf = (sheet: Sheet, column: number): string[] =>
  sheet.rows.flatMap((row) => {
    const cell = (row[column] ?? "").trim();
    return cell === "" ? [] : [cell];
  });

const YEAR_CELL = /^(1[89]\d\d|20\d\d)$/;

/** What a column under a header nobody knows holds, going by its cells. */
const looksLike: readonly (readonly [Field, (cell: string) => boolean])[] = [
  ["year", (cell) => YEAR_CELL.test(cell) || isNonVintageText(cell)],
  ["kind", (cell) => EXACT_KINDS[norm(cell)] !== undefined],
];

/**
 * The map, and the columns that are a guess: no header said so, the cells did
 * (or nothing did, and the first is taken for the name). Those say "Check
 * this", so a wrong one is seen before anything goes in.
 */
export function readColumns(sheet: Sheet): {
  map: Field[];
  guessed: ReadonlySet<number>;
} {
  const guessed = new Set<number>();
  const cellsIn = (column: number) => cellsOf(sheet, column);
  const map = guessMap(sheet.headers, cellsIn);
  const said = sheet.headers.map(
    (header, column) =>
      (saidBy(header, cellsIn(column)) ??
        weaklySaidBy(header, cellsIn(column))) !== null,
  );
  map.forEach((field, column) => {
    if (field === "name" && !said[column]) guessed.add(column);
  });
  for (const [field, fits] of looksLike) {
    if (map.includes(field)) continue;
    const column = map.findIndex((now, index) => {
      if (now !== "skip" || said[index]) return false;
      const cells = cellsOf(sheet, index);
      return (
        cells.filter(fits).length >= cells.length * 0.8 &&
        // "NV" all the way down names no year.
        (field === "year"
          ? cells.some((cell) => YEAR_CELL.test(cell))
          : cells.length > 0)
      );
    });
    if (column < 0) continue;
    map[column] = field;
    guessed.add(column);
  }
  return { map, guessed };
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

const EXACT_KINDS: Readonly<Record<string, ApiItemType>> = {
  wine: "WINE",
  beer: "BEER",
  spirit: "SPIRIT",
  spirits: "SPIRIT",
  coffee: "COFFEE",
  sake: "SAKE",
  tea: "TEA",
  ...Object.fromEntries(TEA_ALONE.map((word) => [word, "TEA" as const])),
};

/**
 * The file's kind words ("Oolong", "Scotch") as one of the six, or none.
 * `weiss` is what "Weiß" alone means in their column ({@link weissIn}).
 */
export function kindOf(
  text: string,
  weiss: ApiItemType | null = null,
): ApiItemType | null {
  const value = norm(text);
  if (value === "") return null;
  const exact = EXACT_KINDS[value];
  if (exact !== undefined) return exact;
  return (
    KIND_WORDS.find(([, words]) =>
      words.some((word) => hasWord(value, word)),
    )?.[0] ?? (WEISS.some((word) => hasWord(value, word)) ? weiss : null)
  );
}

/**
 * "Weiß" is a white wine or a wheat beer (R-438). Beside "Rot" it is the wine,
 * beside "Pils" the beer; beside both or neither the page asks. "Wein" and
 * "Bier" tell nothing: a list of both has both.
 */
const weissIn = (cells: readonly string[]): ApiItemType | null => {
  const kinds = new Set(
    [...new Set(cells)]
      .filter((cell) => !isKindName(cell))
      .map((cell) => kindOf(cell)),
  );
  const wine = kinds.has("WINE");
  if (wine === kinds.has("BEER")) return null;
  return wine ? "WINE" : "BEER";
};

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
export type BottleCount = {
  quantity: number;
  sure: boolean;
  /** The cell says there are none of it: "0", "-3". */
  none?: true;
};

/**
 * Bottles, 1 to 99. Blank is one; a cell that holds one whole number in that
 * range ("6", "x6", "6 bottles") is that. Anything else ("lots", "-3",
 * "1.5", "5000") lands as the nearest count and is not `sure`, so the row
 * says "Check bottles" rather than passing as read (CAPTURE-14). 0 or fewer
 * is `none`: that row stays out unless somebody adds it (R-393).
 */
export function bottlesOf(text: string): BottleCount {
  const cell = text.trim();
  if (cell === "") return { quantity: 1, sure: true };
  // "1-2" is a range, not minus two; "0.5" is some of one.
  if (/^(?:[-−–]\s*\d+|[^\d.,\-−–]*0+)(?:[.,]0*)?[^\d.,\-−–]*$/.test(cell))
    return { quantity: 1, sure: false, none: true };
  const whole = /^[^\d.,\-−–]*(\d+)[^\d.,\-−–]*$/.exec(cell);
  const found = whole?.[1] ?? /[-−–]?\d+/.exec(cell)?.[0].replace(/^[−–]/, "-");
  const asked = found === undefined ? 1 : Number(found);
  const quantity = Math.min(BOTTLES_MAX, Math.max(1, asked));
  return { quantity, sure: whole !== null && quantity === asked };
}

/** One row as the import reads it. `rowIndex` is the row's place in the file. */
export type ImportRow = {
  rowIndex: number;
  /** "" for a row of a file that has none. */
  name: string;
  maker: string;
  itemType: ApiItemType | null;
  vintage: number | null;
  quantity: number;
  /** The Bottles cell didn't say `quantity` in so many words: "Check bottles". */
  checkBottles: boolean;
  /** The Bottles cell says there are none: left out until it is added. */
  noBottles?: true;
  /** The Year cell didn't say `vintage` in so many words: "Check year". */
  checkYear?: boolean;
  /** The Year cell says it has no vintage ("NV"), which is an answer. */
  nonVintage?: boolean;
  /** The file's own words for the style, the likeliest first. */
  styleWords?: readonly string[];
};

/** The sheet's rows through the map. One with no name is still a row. */
export function rowsOf(sheet: Sheet, map: ColumnMap): ImportRow[] {
  const at = (row: readonly string[], field: Field) => {
    const column = map.indexOf(field);
    return column < 0 ? "" : (row[column] ?? "");
  };
  const weissOf = (field: Field) => {
    const column = map.indexOf(field);
    return column < 0 ? null : weissIn(cellsOf(sheet, column));
  };
  const weiss = { kind: weissOf("kind"), style: weissOf("style") };
  const out: ImportRow[] = [];
  sheet.rows.forEach((row, rowIndex) => {
    const bottles = bottlesOf(at(row, "bottles"));
    const year = yearReadOf(at(row, "year"));
    const kind = at(row, "kind").trim();
    const style = at(row, "style").trim();
    const styleWords = [style, kind].filter((words) => words !== "");
    out.push({
      rowIndex,
      name: at(row, "name").trim(),
      maker: at(row, "maker").trim(),
      itemType: kindOf(kind, weiss.kind) ?? kindOf(style, weiss.style),
      vintage: year.vintage,
      quantity: bottles.quantity,
      checkBottles: !bottles.sure,
      ...(bottles.none ? { noBottles: true } : {}),
      ...(year.sure ? {} : { checkYear: true }),
      ...(isNonVintageText(at(row, "year")) ? { nonVintage: true } : {}),
      ...(styleWords.length > 0 ? { styleWords } : {}),
    });
  });
  return out;
}

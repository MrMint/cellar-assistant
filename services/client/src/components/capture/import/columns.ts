/**
 * DSA-56 · Add-desktop `import-map`: each file column is mapped once to
 * Name, Maker, Year, Kind, Style or Bottles, or skipped. The map is guessed
 * from the headers, then the cells, and every header menu can change it.
 */
import { foldAccents } from "@cellar-assistant/contracts/batches";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { isNonVintageText } from "@/components/item-api/itemFormRules";
import type { Sheet } from "./parse";
import {
  AGAVE,
  hasWord,
  isColour,
  isKindName,
  KIND_WORDS,
  plain,
  TEA_ALONE,
  WEISS,
} from "./words";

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

/** What coffee and tea come in, counted as bottles are (R-624). */
const BAGS = "bags beutel tuten sachets sacs bolsas sacchetti buste sacos";
const BAG = "bag tute sachet sac bolsa sacchetto busta saco";

/** Header words for a number: of bottles, or only of the row. */
const NUMBER_WORDS = headersOf("# number numero");

/**
 * Words that name a field less surely than its others do, so the likelier
 * column gets it wherever it stands (LB37). The bottles' last group is a
 * number, one bottle or a size: `Menge` may hold "75 cl".
 */
const LESS_SURE: Readonly<
  Partial<Record<Named, readonly ReadonlySet<string>[]>>
> = {
  name: [
    headersOf(`
      item product title label description desc descr designation
      bezeichnung artikel produkt titel etikett beschreibung
      produit libelle etiquette titre
      producto etiqueta descripcion titulo articulo
      prodotto etichetta descrizione titolo
      produto rotulo descricao designacao`),
  ],
  bottles: [
    headersOf(`
      bottles btls bots flaschen bouteilles botellas bottiglie garrafas
      ${BAGS}`),
    new Set([
      ...NUMBER_WORDS,
      ...headersOf(`
        bottle btl bot amount amt unit menge flasche bouteille botella
        bottiglia unita garrafa
        ${BAG}`),
    ]),
  ],
};

/**
 * 0 for the surest words. What is left of the bottles is surer than any count
 * and what was bought less so than a plain one (LB45), but surer than a number.
 */
const doubtOf = (header: string, field: Named): number => {
  // Any count of bottles is surer than one of cases, however weak its word
  // (LB54).
  if (field === "bottles" && countsCases(header)) return 2.5;
  const part = field === "bottles" ? partOf(headerKey(header)) : null;
  if (part !== null) return part.of === "left" ? -1 : 1.5;
  return (
    1 +
    (LESS_SURE[field]?.findIndex((words) => words.has(headerKey(header))) ?? -1)
  );
};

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
    winetype typ kategorie weinart getrankeart categorie tipo clase categoria tipologia
    classe tipodevino tipodivino tipodevinho typedevin`),
  style: headersOf(`
    style color colour subtype
    stil farbe weinfarbe couleur soustype estilo subtipo stile colore
    sottotipo cor`),
  bottles: headersOf(`
    bottles bottle btls btl bots bot bottlecount #ofbottles qty qnty quant
    quantity count usercellarcount cnt ct number amount amt units unit # onhand
    anzahl menge flaschen flasche flaschenzahl flaschenanzahl stuck stuckzahl
    bestand
    quantite qte bouteilles bouteille nb nbre unites
    cantidad cant botellas botella unidades uds existencias
    quantita qta bottiglie bottiglia numero pezzi unita giacenza
    quantidade qtd qtde garrafas garrafa
    ${BAG} ${BAGS}`),
};

/** "No. of bottles", "Anzahl Flaschen", "Nb de bouteilles", "N° botellas". */
const NUMBER_OF_BOTTLES =
  /^(n|no|nr|nb|nbre|number|nombre|numero|anzahl|quantity|quantite|cantidad|quantita|quantidade)(of|der|de|di)?(bottles|flaschen|bouteilles|botellas|bottiglie|garrafas|bags|beutel|tuten|sachets|sacs|bolsas|sacchetti|buste|sacos)$/;

const anyOf = (words: string) =>
  [...headersOf(words)].sort((a, b) => b.length - a.length).join("|");

/** What is left of the bottles, and what was bought, in the six languages. */
const PARTS = (
  [
    [
      "left",
      anyOf(`
        remaining remain left leftover incellar inthecellar instock stock onhand
        current currently available
        verbleibend verbleibende ubrig vorhanden imkeller lagerbestand bestand
        restant restants restante restantes encave enstock
        quedan enbodega existencias
        rimanente rimanenti rimaste rimasti incantina giacenza
        naadega emstock emestoque`),
    ],
    [
      "bought",
      anyOf(`
        purchased bought ordered acquired
        gekauft gekaufte bestellt
        achete achetes achetee achetees commandees
        comprado comprada comprados compradas
        acquistato acquistata acquistati acquistate comprate
        adquiridas adquiridos`),
    ],
  ] as const
).map(([of, words]) => ({
  of,
  fits: new RegExp(`^(?:(?:${words})(.*)|(.*?)(?:${words}))$`),
}));

/** "Cases", in the six languages; one alone may be the place it lies in. */
const CASES = anyOf(`
  cases boxes cartons ctns crates packs dozens
  kisten kartons pakete
  caisses caissettes cartons douzaines
  cajas docenas
  casse cassette cartoni scatole dozzine
  caixas duzias`);
const COUNTS_CASES = new RegExp(
  `^(?:#|(?:n|no|nr|nb|nbre|number|nombre|numero|anzahl|qty|quantity|quantite|cantidad|quantita|quantidade)(?:of|der|de|di)?)?(?:${CASES})$`,
);

/**
 * "Bottles remaining", "Qty bought", "Left": which of the bottles a count is
 * of. `bare` says nothing but that, so its cells have to be counts.
 */
const partOf = (
  key: string,
): { of: "left" | "bought"; bare: boolean } | null => {
  for (const { of, fits } of PARTS) {
    const found = fits.exec(key);
    if (found === null) continue;
    const rest = found[1] ?? found[2] ?? "";
    if (rest === "" || headerNames(rest, "bottles") || COUNTS_CASES.test(rest))
      return { of, bare: rest === "" };
  }
  return null;
};

/** Whether a header counts cases: how many bottles is in doubt (LB52). */
const countsCases = (header: string): boolean => {
  const key = headerKey(header);
  return (
    COUNTS_CASES.test(key) ||
    PARTS.some(({ fits }) => {
      const found = fits.exec(key);
      return COUNTS_CASES.test(found?.[1] ?? found?.[2] ?? "");
    })
  );
};

/** "6", "x6", "2 cases": no date, price or year. */
const COUNT_CELL = /^(?:x\s*)?\d{1,3}(?:\s*[\p{L}\s().]+)?$/iu;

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
  const said = (Object.keys(HEADER_WORDS) as Named[]).find((field) =>
    headerNames(key, field),
  );
  if (said !== undefined) return said;
  // "Purchased" may be a day and "In cellar" a place.
  return (partOf(key) !== null || countsCases(header)) &&
    (cells.length === 0 || mostly(COUNT_CELL))
    ? "bottles"
    : null;
};

/** The field a header names by itself, its cells unread. */
export const fieldNamed = (header: string): Field | null =>
  namesTheName(header) ? "name" : saidBy(header, []);

/** How many of the fields a row's cells name, so that it heads the columns. */
export const fieldsNamed = (cells: readonly string[]): number =>
  new Set(cells.map(fieldNamed).filter((field) => field !== null)).size;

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

/** Whether more than half of `cells` are so. */
const most = (cells: readonly string[], are: (cell: string) => boolean) =>
  cells.filter(are).length * 2 > cells.length;

/** "75 cl", "1,5 l", "12 fl. oz": how much is in a bottle, not how many. */
const VOLUME =
  /^\d*[.,]?\d+\s*(?:ml|cl|dl|lt?|ltr|lit(?:er|re|ro)s?|litros?|litri|(?:fl\.?\s*)?oz)\.?$/i;
/** The same with no unit: a part of a litre, or a bottle's millilitres. */
const BARE_VOLUME =
  /^(?:\d?[.,]\d*[1-9]\d*|187|330|355|375|700|720|750|1500|3000)$/;

const isVolume = (cell: string) => VOLUME.test(cell) || BARE_VOLUME.test(cell);

/**
 * Whether a column numbers the file's rows (1, 2, 3 down it) rather than
 * counting bottles. Two counts can be 1 and 2 by chance, so only
 * under a word for a number are two rows enough.
 */
const numbersRows = (header: string, cells: readonly string[]): boolean => {
  const isNumber = NUMBER_WORDS.has(headerKey(header));
  const numbers = cells.map((cell) => /^\D*(\d+)\D*$/.exec(cell)?.[1]);
  if (numbers.length < (isNumber ? 1 : 3)) return false;
  if (numbers[0] === undefined) return false;
  const first = Number(numbers[0]);
  return (
    (first === 1 || cells.length >= (isNumber ? 2 : 5)) &&
    numbers.every((number, at) => Number(number) === first + at)
  );
};

/** What `field` could be, by the cells: no header makes 75 cl a count. */
const couldBe = (
  field: Named,
  header: string,
  cells: readonly string[],
): boolean => {
  if (field !== "bottles" || cells.length === 0) return true;
  if (most(cells, isVolume)) return false;
  // A word that may mean something else must have counts under it, and none
  // that only number the rows: "Qty" may read 1, 2, 3 by chance (LB38).
  const bare =
    partOf(headerKey(header))?.bare === true &&
    !headerNames(headerKey(header), field);
  // "Cases" can only be a count, so it is never skipped in silence (LB52).
  const isSure = doubtOf(header, field) < 2 || countsCases(header);
  return (
    (isSure && !bare) ||
    (!numbersRows(header, cells) &&
      most(cells, (cell) => /\d/.test(cell) && !isPartial(cell)))
  );
};

/** "25.00", "1.5": a price or a size, where a count is asked for. */
const isPartial = (cell: string) => /\d[.,]\d/.test(cell);

/** Whether a column's cells bear out what its header says. */
const isBorneOut = (field: Named, cells: readonly string[]): boolean => {
  if (cells.length === 0) return false;
  if (field === "bottles") return cells.some((cell) => /\d/.test(cell));
  // "Vin: Rouge" and "Item: 1042" name no drink.
  return !(
    field === "name" &&
    most(
      cells,
      (cell) => /^[\d\s.#-]+$/.test(cell) || isKindName(cell) || isColour(cell),
    )
  );
};

/**
 * Each field to the likeliest column whose header names it (LB37), the first
 * among equals; the rest skipped. `cellsIn`: what a column holds. `countInDoubt`:
 * more than one could be the bottle count, or it reads 1, 2, 3 down the file.
 */
function chooseColumns(
  headers: readonly string[],
  cellsIn: (column: number) => readonly string[],
): { map: Field[]; countInDoubt: boolean } {
  const map: Field[] = headers.map(() => "skip");
  const cells = headers.map((_, column) => cellsIn(column));
  const under = (column: number) => cells[column] ?? [];
  let countInDoubt = false;
  for (const fieldOf of [saidBy, weaklySaidBy]) {
    const said = headers.map((header, column) =>
      fieldOf(header, under(column)),
    );
    for (const field of FIELDS) {
      if (field === "skip" || map.includes(field)) continue;
      const could = headers.flatMap((header, column) =>
        said[column] === field &&
        map[column] === "skip" &&
        couldBe(field, header, under(column))
          ? [
              {
                column,
                doubt: doubtOf(header, field),
                fits: isBorneOut(field, under(column)),
              },
            ]
          : [],
      );
      const [best] = could.toSorted(
        (a, b) =>
          Number(b.fits) - Number(a.fits) ||
          a.doubt - b.doubt ||
          a.column - b.column,
      );
      if (best === undefined) continue;
      map[best.column] = field;
      if (field === "bottles")
        countInDoubt =
          could.filter(({ fits }) => fits).length > 1 ||
          countsCases(headers[best.column] ?? "") ||
          // Some of what was bought may be gone.
          partOf(headerKey(headers[best.column] ?? ""))?.of === "bought" ||
          numbersRows(headers[best.column] ?? "", under(best.column));
    }
  }
  // No header named the name: the first column is the likeliest, past one
  // that only numbers the rows.
  const first = headers.findIndex(
    (header, column) => !numbersRows(header, under(column)),
  );
  if (!map.includes("name") && map[first] === "skip") map[first] = "name";
  return { map, countInDoubt };
}

/** The map by the headers, and by `cellsIn` where they leave a doubt. */
export const guessMap = (
  headers: readonly string[],
  cellsIn: (column: number) => readonly string[] = () => [],
): Field[] => chooseColumns(headers, cellsIn).map;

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
 * (or nothing did, and the first is taken for the name), or the bottle
 * count is in doubt. Those say "Check this", so a wrong one is seen before anything goes in.
 */
export function readColumns(sheet: Sheet): {
  map: Field[];
  guessed: ReadonlySet<number>;
} {
  const guessed = new Set<number>();
  const cellsIn = (column: number) => cellsOf(sheet, column);
  const { map, countInDoubt } = chooseColumns(sheet.headers, cellsIn);
  const said = sheet.headers.map(
    (header, column) =>
      (saidBy(header, cellsIn(column)) ??
        weaklySaidBy(header, cellsIn(column))) !== null,
  );
  map.forEach((field, column) => {
    if (field === "name" && !said[column]) guessed.add(column);
    if (field === "bottles" && countInDoubt) guessed.add(column);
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

/** What the words that mean two kinds mean in their column. */
type Unclear = { weiss: ApiItemType | null; blanco: ApiItemType | null };

/**
 * The file's kind words ("Oolong", "Scotch") as one of the six, or none.
 * `unclear` is what "Weiß" and "Blanco" alone mean where they stand
 * ({@link weissIn}, {@link isAgave}).
 */
export function kindOf(
  text: string,
  unclear: Unclear = { weiss: null, blanco: "WINE" },
): ApiItemType | null {
  const value = norm(text);
  if (value === "") return null;
  const exact = EXACT_KINDS[value];
  if (exact !== undefined) return exact;
  const said = KIND_WORDS.find(([, words]) =>
    words.some((word) => hasWord(value, word)),
  )?.[0];
  if (said !== undefined) return said;
  if (WEISS.some((word) => hasWord(value, word))) return unclear.weiss;
  return hasWord(value, "blanco") ? unclear.blanco : null;
}

/**
 * Whether words are a tequila's or a mezcal's: beside them "Blanco" is one
 * too as likely as a white wine, so the page asks (R-472). "Tinto joven" is
 * a wine.
 */
const isAgave = (text: string): boolean =>
  AGAVE.some((word) => hasWord(text, word)) && kindOf(text) !== "WINE";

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

/** A count of cases isn't one of bottles, and nobody knows how many are in one. */
const CASE_WORDS = headersOf(`
  case cases cs box boxes carton cartons ctn ctns crate crates pack packs
  dozen dozens doz dz
  kiste kisten karton kartons kasten paket pakete dutzend
  caisse caisses caissette caissettes douzaine douzaines
  caja cajas docena docenas
  cassa casse cassetta cassette cartone cartoni scatola scatole dozzina dozzine
  caixa caixas duzia duzias`);
const inCases = (cell: string): boolean =>
  plain(cell.replace(/(\d)(?=\p{L})/gu, "$1 "))
    .split(" ")
    .some((word) => CASE_WORDS.has(word));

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
 * "1.5", "5000", "2 cases") lands as the nearest count and is not `sure`, so the row
 * says "Check bottles" rather than passing as read (CAPTURE-14). 0 or fewer
 * is `none`: that row stays out unless somebody adds it (R-393).
 */
export function bottlesOf(text: string): BottleCount {
  const cell = text.trim();
  if (cell === "") return { quantity: 1, sure: true };
  if (VOLUME.test(cell)) return { quantity: 1, sure: false };
  // "1-2" is a range, not minus two; "0.5" is some of one.
  if (/^(?:[-−–]\s*\d+|[^\d.,\-−–]*0+)(?:[.,]0*)?[^\d.,\-−–]*$/.test(cell))
    return { quantity: 1, sure: false, none: true };
  const whole = /^[^\d.,\-−–]*(\d+)[^\d.,\-−–]*$/.exec(cell);
  const found = whole?.[1] ?? /[-−–]?\d+/.exec(cell)?.[0].replace(/^[−–]/, "-");
  const asked = found === undefined ? 1 : Number(found);
  const quantity = Math.min(BOTTLES_MAX, Math.max(1, asked));
  return {
    quantity,
    sure: whole !== null && quantity === asked && !inCases(cell),
  };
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
  const unclearIn = (field: Field) => {
    const column = map.indexOf(field);
    const cells = column < 0 ? [] : cellsOf(sheet, column);
    return { weiss: weissIn(cells), agave: cells.some(isAgave) };
  };
  const inKind = unclearIn("kind");
  const inStyle = unclearIn("style");
  const out: ImportRow[] = [];
  sheet.rows.forEach((row, rowIndex) => {
    const bottles = bottlesOf(at(row, "bottles"));
    const year = yearReadOf(at(row, "year"));
    const kind = at(row, "kind").trim();
    const style = at(row, "style").trim();
    const named = isAgave(at(row, "name")) || isAgave(at(row, "maker"));
    const here = ({ weiss, agave }: typeof inKind): Unclear => ({
      weiss,
      blanco: agave || named ? null : "WINE",
    });
    const styleWords = [style, kind].filter((words) => words !== "");
    out.push({
      rowIndex,
      name: at(row, "name").trim(),
      maker: at(row, "maker").trim(),
      itemType: kindOf(kind, here(inKind)) ?? kindOf(style, here(inStyle)),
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

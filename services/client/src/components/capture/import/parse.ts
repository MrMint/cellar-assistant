/**
 * J-44 · L7: a spreadsheet is parsed in the browser. CSV and TSV only: no
 * XLSX parser is in the workspace, and adding one is a dependency change
 * this stream does not own (the PR says so).
 */
import { fieldNamed, fieldsNamed, guessMap, namesTheName } from "./columns";
import { plain } from "./words";

/** At most this many rows per file (L7, MC-import's cap). */
export const MAX_IMPORT_ROWS = 500;

/** What the file chooser and the drop zone accept. */
export const SHEET_ACCEPT = [
  ".csv",
  ".tsv",
  ".txt",
  "text/csv",
  "text/tab-separated-values",
] as const;

/**
 * What the drop zone and the chooser take: the files this reads, and the
 * ones it can only name, so a workbook is answered in words rather than
 * ignored (CAPTURE-19).
 */
export const SHEET_OFFERED = [
  ...SHEET_ACCEPT,
  ".xlsx",
  ".xls",
  ".numbers",
  ".ods",
  ".pdf",
] as const;

export type Sheet = {
  /** The row that names the columns, one per column ("Wine", "Producer"). */
  headers: string[];
  /** Every drink's row under it, cut or padded to the header's width; blank rows dropped. */
  rows: string[][];
  /** Each of `rows`' number in the file, as a spreadsheet app counts it. */
  numbers: number[];
  /** The number of the row that names them; none when it is a drink's too. */
  headerNumber?: number;
  /** Rows the file had past {@link MAX_IMPORT_ROWS}, which are not read. */
  over: number;
};

export type ParseOutcome =
  | { ok: true; sheet: Sheet }
  | { ok: false; reason: "empty" | "format" | "table" }
  /** Not text: what it is, and what to do about it (CAPTURE-19). */
  | { ok: false; reason: "kind"; is: string; fix: string };

const SAVE_AS_CSV = "Save it as CSV first.";

/** Files people pick that hold a sheet, or look like one, but aren't text. */
const OTHER_KINDS: readonly {
  extension: RegExp;
  /** How the file starts, for one with a wrong or missing extension. */
  start?: string;
  is: string;
  fix: string;
}[] = [
  { extension: /\.numbers$/, is: "a Numbers file", fix: SAVE_AS_CSV },
  { extension: /\.ods$/, is: "an OpenDocument file", fix: SAVE_AS_CSV },
  {
    extension: /\.pdf$/,
    start: "%PDF",
    is: "a PDF",
    fix: "Open the spreadsheet it came from and save that as CSV first.",
  },
  {
    extension: /\.xls[xmb]?$/,
    // A workbook is a zip; the older .xls is told by its name alone.
    start: "PK\u0003\u0004",
    is: "an Excel file",
    fix: SAVE_AS_CSV,
  },
];

const otherKindOf = (text: string, fileName: string) => {
  const name = fileName.toLowerCase();
  return (
    OTHER_KINDS.find((kind) => kind.extension.test(name)) ??
    OTHER_KINDS.find(
      (kind) => kind.start !== undefined && text.startsWith(kind.start),
    )
  );
};

/**
 * The separator the header row uses most, outside quotes: a comma, a
 * semicolon (a spreadsheet saved where the comma is the decimal mark) or a
 * tab. A header with none is one column; a `.tsv` is then still tabs.
 */
export const delimiterFor = (
  text: string,
  fileName: string,
): "," | ";" | "\t" => {
  const header = (text.split(/\r?\n|\r/, 1)[0] ?? "").replace(/"[^"]*"/g, "");
  const uses = (mark: string) => header.split(mark).length - 1;
  const [best] = ([",", ";", "\t"] as const)
    .map((mark) => ({ mark, count: uses(mark) }))
    .sort((a, b) => b.count - a.count);
  if (best !== undefined && best.count > 0) return best.mark;
  return fileName.toLowerCase().endsWith(".tsv") ? "\t" : ",";
};

/**
 * RFC 4180 records: quoted fields may hold the delimiter, line breaks and
 * doubled quotes. A byte-order mark is dropped.
 */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const source = text.startsWith("﻿") ? text.slice(1) : text;
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 2;
          continue;
        }
        quoted = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }
    if (char === '"' && field === "") {
      quoted = true;
    } else if (char === delimiter) {
      record.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
      if (char === "\r" && source[index + 1] === "\n") index += 1;
    } else {
      field += char;
    }
    index += 1;
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}

const blank = (row: readonly string[]) =>
  row.every((cell) => cell.trim() === "");

/**
 * The file's text (VI-4). A spreadsheet's plain "CSV" is often Windows-1252,
 * and read as UTF-8 its accents are lost; bytes that aren't UTF-8 say so. A
 * byte-order mark names UTF-16, and is dropped.
 */
export const textOf = (bytes: Uint8Array): string => {
  const [first, second] = bytes;
  if (first === 0xff && second === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes);
  if (first === 0xfe && second === 0xff)
    return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
};

/** A line of writing: it ends as one does, or runs longer than a name. */
const endsAsWriting = (cells: readonly string[]): boolean =>
  /[.!?:;,]["”’)]?$/.test(cells.join(",").trim());
const isSentence = (cells: readonly string[]): boolean =>
  endsAsWriting(cells) || cells.join(",").length > 100;

const GREETING = /^(dear|hi|hello|hey|to)\b/i;
/** "My wines:" stands over a list; "Dear Anna:" does not. */
const isListTitle = ([title = "", ...more]: readonly string[]): boolean =>
  more.length === 0 &&
  /:$/.test(title.trim()) &&
  title.length <= 100 &&
  !GREETING.test(title.trim());

/** Every cell as short as a column's name, whatever it ends in ("Cant."). */
const isShort = (cells: readonly string[]): boolean =>
  cells.every((cell) => cell.trim().split(/\s+/).length <= 3);

/**
 * Whether the first line heads a table, however uneven the rows under it
 * (R-432): it names the drink's column, or has several and most rows do too.
 */
const headsTable = (
  head: readonly string[],
  body: readonly (readonly string[])[],
): boolean => {
  if (head.some(namesTheName)) return true;
  if (head.length < 2) return false;
  const most = (fits: (row: readonly string[]) => boolean) =>
    body.filter(fits).length * 2 > body.length;
  // A spare comma at the end is no part of what it says.
  const said = head.filter((cell) => cell.trim() !== "");
  return (
    most(({ length }) => length === head.length) ||
    ((isShort(said) || !endsAsWriting(said)) &&
      most(({ length }) => length > 1))
  );
};

/**
 * A letter or a page of notes saved as text, where each line would become a
 * drink (R-396): its first line heads no table, and that line or half of the
 * others are sentences. A list of names under one word stays a list.
 */
const isProse = (
  head: readonly string[],
  body: readonly (readonly string[])[],
): boolean => {
  if (headsTable(head, body)) return false;
  return (
    (head.length > 1
      ? endsAsWriting(head)
      : isSentence(head) && !isListTitle(head)) ||
    body.filter(isSentence).length * 2 > body.length
  );
};

type Line = { readonly cells: string[]; readonly number: number };

/** Excel's own first line, which only names the separator. */
const SEPARATOR = /^\uFEFF?"?sep=([^"\r\n])"?[,;\t]*(?:\r\n|\n|\r|$)/i;

/** The header is one of these, under a title or two. */
const TOP_ROWS = 10;

const filled = (cells: readonly string[]) =>
  cells.filter((cell) => cell.trim() !== "");

/**
 * Whether the row reads as a header and not as a drink: no cell is a number or
 * holds another separator, most rows under it are as much of a table, and no
 * word that names a field comes back in its column, as a kind or maker does.
 */
const readsAsHeader = (
  lines: readonly Line[],
  at: number,
  mark: string,
): boolean => {
  const head = lines[at]?.cells ?? [];
  const under = lines.slice(at + 1);
  return (
    !filled(head).some(
      (cell) =>
        !/\p{L}|#/u.test(cell) ||
        [",", ";", "\t"].some(
          (other) => other !== mark && cell.includes(other),
        ),
    ) &&
    under.filter(({ cells }) => cells.length > 1).length * 2 > under.length &&
    !head.some(
      (cell, column) =>
        fieldNamed(cell) !== null &&
        under.some(({ cells }) => plain(cells[column] ?? "") === plain(cell)),
    )
  );
};

/**
 * The first of the top rows that names known columns (LB45), -1 when none
 * does. What stands over it has to be a title: narrower than the columns, or
 * else dated or naming none of them (R-549).
 */
const headerAt = (lines: readonly Line[], mark: string): number => {
  const top = lines.slice(0, TOP_ROWS).map(({ cells }) => filled(cells));
  const at = top.findIndex((cells, row) => {
    const known = fieldsNamed(cells);
    const over = top.slice(0, row);
    const narrower = (title: readonly string[]) => title.length < cells.length;
    const dated = (title: readonly string[]) => /\d/.test(title.join(" "));
    if (known > 1 && over.every(narrower)) return true;
    if (known === 0 || row === 0 || !readsAsHeader(lines, row, mark))
      return false;
    return over.every((title) => {
      const bare = fieldsNamed(title) === 0;
      if (known > 1) return narrower(title) || dated(title) || bare;
      // One known column only: "Vins" over "Vin, Région, Prix" is a title
      // still, "Wine" over "Barolo, Estate" the header.
      return (
        (narrower(title) || dated(title)) &&
        (bare || (title.length === 1 && cells.some(namesTheName)))
      );
    });
  });
  if (at >= 0) return at;
  // One column: "My wines in Spain", then "Wine".
  const [title, head] = top;
  return top.every(({ length }) => length === 1) &&
    /\S\s+\S/.test(title?.[0]?.trim() ?? "") &&
    head?.some(namesTheName) === true
    ? 1
    : -1;
};

const linesOf = (text: string, delimiter: string, before: number): Line[] =>
  parseDelimited(text, delimiter)
    .map((cells, at) => ({ cells, number: at + 1 + before }))
    .filter(({ cells }) => !blank(cells));

/**
 * The file's rows from its header on. A title above it may hold no separator,
 * or another one, so where the first line's finds no header the others are
 * tried; with none the first row is the header.
 */
const tableOf = (text: string, fileName: string): Line[] => {
  const named = SEPARATOR.exec(text);
  const source = named === null ? text : text.slice(named[0].length);
  const before = named === null ? 0 : 1;
  const first = named?.[1] ?? delimiterFor(source, fileName);
  const lines = linesOf(source, first, before);
  const at = headerAt(lines, first);
  if (at >= 0) return lines.slice(at);
  for (const mark of [",", ";", "\t"]) {
    if (mark === first || !source.includes(mark)) continue;
    const other = linesOf(source, mark, before);
    const found = headerAt(other, mark);
    if (found > 0) return other.slice(found);
  }
  return lines;
};

const wordsOf = (text: string): string[] =>
  text.split(/\s+/).filter((word) => word !== "");

/** What a row that adds the others up is called, in the six languages. */
const TOTAL_WORDS = new Set(
  wordsOf(`
    total totals subtotal totale totali totaux totales totais summe gesamt
    gesamtsumme gesamtwert gesamtzahl gesamtpreis gesamtkosten gesamtbestand
    zwischensumme insgesamt suma somme soma sum`),
);
/** What the bottles are called, and money. */
const UNIT_WORDS = wordsOf(`
  bottle bottles btl btls wine wines beers spirits drinks cases
  flaschen weine bouteilles vins botellas vinos bottiglie vini garrafas vinhos
  eur usd gbp chf cad aud`);
/** What may stand beside a total's word and still say no drink (R-550). */
const BESIDE_TOTAL = new Set([
  ...UNIT_WORDS,
  ...wordsOf(`
    grand sub general generale geral overall of in all my the and
    de des du di dei del da do dos der
    value cost costs price amount paid spent quantity qty count number stock
    inventory cellar collection items rows entries
    wert preis kosten anzahl menge bestand keller
    valeur prix cout quantite nombre cave stock
    valor precio coste costo cantidad numero bodega
    valore prezzo quantita cantina
    preco custo quantidade adega`),
]);
/** A number, with the word for what it counts at most. */
const SUM_CELL = new RegExp(
  `^[^\\p{L}]*(?:(?:${UNIT_WORDS.join("|")})[^\\p{L}]*)?$`,
  "iu",
);

const isTotalLabel = (cell: string): boolean => {
  const words = plain(cell).split(" ");
  return (
    words.some((word) => TOTAL_WORDS.has(word)) &&
    words.every(
      (word) =>
        TOTAL_WORDS.has(word) || BESIDE_TOTAL.has(word) || /^\d+$/.test(word),
    )
  );
};

/** "Total, , , 45": it says nothing but that, and numbers. */
const readsAsTotal = ({ cells }: Line): boolean => {
  const said = filled(cells).filter((cell) => !SUM_CELL.test(cell.trim()));
  return said.length > 0 && said.every(isTotalLabel);
};

const YEAR = /^(?:1[89]|20)\d\d$/;

/**
 * The rows but those that add the others up, which are no drinks (LB45). A
 * drink called "Total" has a maker, a name that says more, or a year. Its
 * price tells nothing: a section's sum is less than another's bottle (R-558).
 */
const withoutTotals = (
  head: readonly string[],
  rows: readonly Line[],
): readonly Line[] => {
  const years = head.flatMap((header, column) =>
    fieldNamed(header) === "year" ? [column] : [],
  );
  const hasYear = ({ cells }: Line): boolean =>
    years.some((column) => YEAR.test(cells[column]?.trim() ?? ""));
  // A last row with a number and no name is a sum with no word (LB52).
  const name = guessMap(head, (column) =>
    rows.flatMap(({ cells }) => filled([cells[column] ?? ""])),
  ).indexOf("name");
  const isSum = ({ cells }: Line): boolean =>
    (cells[name] ?? "").trim() === "" &&
    filled(cells).every((cell) => SUM_CELL.test(cell.trim()));
  return rows.filter(
    (row, at) =>
      hasYear(row) ||
      !(readsAsTotal(row) || (at === rows.length - 1 && isSum(row))),
  );
};

/** The file's header and its rows, at most {@link MAX_IMPORT_ROWS}. */
export function parseSheet(text: string, fileName: string): ParseOutcome {
  const other = otherKindOf(text, fileName);
  if (other !== undefined) {
    return { ok: false, reason: "kind", is: other.is, fix: other.fix };
  }
  // A null byte is never in a text file.
  if (text.includes("\u0000")) return { ok: false, reason: "format" };
  const [first, ...under] = tableOf(text, fileName);
  const head = first?.cells;
  const body = withoutTotals(head ?? [], under);
  if (head === undefined || body.length === 0) {
    return { ok: false, reason: "empty" };
  }
  if (head.length < 1 || head.every((cell) => cell.trim() === "")) {
    return { ok: false, reason: "format" };
  }
  if (
    isProse(
      head,
      body.map(({ cells }) => cells),
    )
  ) {
    return { ok: false, reason: "table" };
  }
  const width = head.length;
  const read = body.slice(0, MAX_IMPORT_ROWS);
  const rows = read.map(({ cells }) =>
    Array.from({ length: width }, (_, column) => (cells[column] ?? "").trim()),
  );
  return {
    ok: true,
    sheet: {
      headers: head.map((cell) => cell.trim()),
      rows,
      numbers: read.map(({ number }) => number),
      headerNumber: first?.number,
      over: Math.max(0, body.length - MAX_IMPORT_ROWS),
    },
  };
}

/** Whether the row over the drinks names no column, so it may be one (LB52). */
export const firstRowMayBeDrink = ({ headers, headerNumber }: Sheet): boolean =>
  headerNumber !== undefined && fieldsNamed(headers) === 0;

/** The sheet with the row that was read as its header as its first drink. */
export function withFirstRow(sheet: Sheet): Sheet {
  const { headers, headerNumber, rows, numbers, over } = sheet;
  if (headerNumber === undefined) return sheet;
  const all = [headers, ...rows];
  return {
    headers: headers.map(() => ""),
    rows: all.slice(0, MAX_IMPORT_ROWS),
    numbers: [headerNumber, ...numbers].slice(0, MAX_IMPORT_ROWS),
    over: over + Math.max(0, all.length - MAX_IMPORT_ROWS),
  };
}

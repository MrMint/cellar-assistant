/**
 * J-44 · L7: a spreadsheet is parsed in the browser. CSV and TSV only: no
 * XLSX parser is in the workspace, and adding one is a dependency change
 * this stream does not own (the PR says so).
 */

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

export type Sheet = {
  /** The file's first row, one per column ("Wine", "Producer"). */
  headers: string[];
  /** Every other row, cut or padded to the header's width; blank rows dropped. */
  rows: string[][];
  /** Rows the file had past {@link MAX_IMPORT_ROWS}, which are not read. */
  over: number;
};

export type ParseOutcome =
  | { ok: true; sheet: Sheet }
  | { ok: false; reason: "empty" | "format" };

/** Tab when the name says so, or when the first line has more tabs than commas. */
export const delimiterFor = (text: string, fileName: string): "," | "\t" => {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".tsv")) return "\t";
  if (lower.endsWith(".csv")) return ",";
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const tabs = first.split("\t").length;
  const commas = first.split(",").length;
  return tabs > commas ? "\t" : ",";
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

/** The file's header and its rows, at most {@link MAX_IMPORT_ROWS}. */
export function parseSheet(text: string, fileName: string): ParseOutcome {
  const records = parseDelimited(text, delimiterFor(text, fileName)).filter(
    (row) => !blank(row),
  );
  const [head, ...body] = records;
  if (head === undefined || body.length === 0) {
    return { ok: false, reason: "empty" };
  }
  if (head.length < 1 || head.every((cell) => cell.trim() === "")) {
    return { ok: false, reason: "format" };
  }
  const width = head.length;
  const rows = body
    .slice(0, MAX_IMPORT_ROWS)
    .map((row) =>
      Array.from({ length: width }, (_, column) => (row[column] ?? "").trim()),
    );
  return {
    ok: true,
    sheet: {
      headers: head.map((cell) => cell.trim()),
      rows,
      over: Math.max(0, body.length - MAX_IMPORT_ROWS),
    },
  };
}

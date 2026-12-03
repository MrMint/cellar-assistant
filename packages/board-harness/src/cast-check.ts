// Ported from node-red-config tools/review-harness/cast-check.mjs (Fettle).
//
// cast-check: does each board step draw the data its fixture produces? One cast: every board is
// drawn with a fixture's people, items, values and day, so a value the board draws and the app does
// not is a defect, of the board or of the seed.
//
//   node cast-check.ts <board-shot report.json> [--out DIR] [--exempt FILE] [--retired FILE]
//                      [--baseline FILE] [--manifest FILE] [--src DIR]
//   node cast-check.ts coverage <boards dir> --manifest FILE [--retired FILE] [--out DIR]
//
// STEPS. Reads a board-shot run's report (MC-shot-out): each step's board text (the state's
// innerText) and route text (the page's, light theme, after the step's fixture and setup). For
// each step it lists:
//   no-fixture   the step names no fixture, so nothing can say what it should draw
//   no-text      the board or the route has no text file (a frame that did not render, a shot that
//                failed): the step was not checked
//   retired      a name from `cast-retired.txt`: a name the boards were drawn with that no fixture
//                has any more. Always a defect
//   figure       a time, a date, or a number (with its unit where it has one) the board draws and
//                no route of the same fixture shows
//   name         a capitalised word the board draws that no route of the same fixture shows and the
//                app's own source (`services/client/src`, the lexicon) never says
// The routes of one fixture are read together: a value the board draws in a sheet that another step
// of the same fixture opens is a value the fixture produces.
//
// EXEMPT. A value the board means to draw though no route shows it goes in `cast-exempt.txt`, one
// per line: `<Board> | <step, or *> | <value> | <reason>`. An entry with no reason is refused.
//
// RETIRED AND EXEMPT FILES hold names from the owner's boards, so they live outside the repo
// (ruling L18): `--retired` / `--exempt`, else beside `$CELLAR_PRIVATE_DENYLIST` when it is set.
// Never beside the manifest: that is `docs/design/boards/`, inside the repo (FR-3). With neither,
// the check runs without the list and says so in one line; cast.json's `lists` names what was
// read. One name per line in `cast-retired.txt`; blank lines and `#` lines are skipped in both.
//
// BOARD-ONLY STEPS (`route: null`, listed in the report's `boardOnly`) are shot but have no route,
// so no row is written for them (FR-2).
//
// BASELINE (the seed's direction). With `--baseline <earlier cast.json>`, the rows the baseline did
// not have are printed apart as DRIFT: the boards a seed change moved.
//
// COVERAGE. `coverage <boards dir>` reads every `.dc.html` board under the folder (recursively) and
// the manifest, and lists each state with no manifest step or whose step names no fixture
// (`unmapped`), and each `retired` name in any board's source outside the boards' state names. A
// board's states are the options of its state prop (`stateProp`, board-rules.ts).
//
// Writes `cast.json` and `cast.md` (or `cast-coverage.*`) to --out (default: the report's folder,
// or the boards dir). Exits 1 on a no-fixture, retired or no-text row, a refused exempt line, or
// (with --baseline) a drift row; coverage exits 1 on any row; 2 on bad input. Figures and names are
// a list, not a fail. The rows quote board and route text, which can hold real data: they stay
// under .review/, and the pre-PR summary carries counts only.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type BoardProps, isEnum, stateProp } from "./board-rules.ts";

export type CastKind = "no-fixture" | "no-text" | "retired" | "figure" | "name";

export interface CastRow {
  board: string;
  step: string;
  kind: CastKind | "unmapped";
  value: string;
  detail: string;
}

/** Row kinds that fail the cast check; figures and names are a list. */
export const FAILING: readonly CastRow["kind"][] = [
  "no-fixture",
  "retired",
  "no-text",
];

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MONTH = `(${MONTHS.join("|")})[a-z]*\\.?`;
/** Units a number keeps when it is compared. Any other word after a number is not a unit. */
const UNITS = new Set([
  "mg",
  "g",
  "kg",
  "lb",
  "lbs",
  "ml",
  "cl",
  "l",
  "oz",
  "floz",
  "h",
  "hr",
  "hrs",
  "m",
  "min",
  "mins",
  "s",
  "sec",
  "km",
  "mi",
  "%",
  "abv",
  "ibu",
  "proof",
  "pts",
  "x",
  "×",
  "d",
  "wk",
  "wks",
  "y",
  "yr",
  "yrs",
]);

/** Text as compared: whitespace runs to one space, typographic dashes, quotes and narrow spaces to plain ones. */
export function normaliseCast(text: string): string {
  return String(text)
    .replace(/[   ]/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‒–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

const canonNumber = (n: string): string => {
  const v = Number(n.replace(/,/g, ""));
  return Number.isFinite(v) ? String(v) : n;
};

export interface Figure {
  kind: "time" | "date" | "figure";
  key: string;
  text: string;
}

/**
 * The data values in a text: times (`08:30`), dates (`1 Aug`, `Aug 1`, `1 Aug 2027`), and numbers
 * with their unit where the next word is one (`750 ml`, `13.5%`, `$92`). `key` is what is compared.
 */
export function figuresOf(text: string): Figure[] {
  const out: Figure[] = [];
  let rest = normaliseCast(text);
  const take = (
    re: RegExp,
    kind: Figure["kind"],
    keyOf: (m: string[]) => string,
  ) => {
    rest = rest.replace(re, (...m: string[]) => {
      out.push({ kind, key: keyOf(m), text: (m[0] ?? "").trim() });
      return " ";
    });
  };
  take(
    /\b([01]?\d|2[0-3]):([0-5]\d)\b/g,
    "time",
    (m) => `${Number(m[1])}:${m[2]}`,
  );
  take(
    new RegExp(`\\b(\\d{1,2})\\s${MONTH}(?:\\s(\\d{4}))?`, "g"),
    "date",
    (m) => `${Number(m[1])} ${m[2]}${m[3] ? ` ${m[3]}` : ""}`,
  );
  take(
    new RegExp(`\\b${MONTH}\\s(\\d{1,2})\\b(?:,?\\s(\\d{4}))?`, "g"),
    "date",
    (m) => `${Number(m[2])} ${m[1]}${m[3] ? ` ${m[3]}` : ""}`,
  );
  take(
    /([$£€])\s?(\d[\d,]*(?:\.\d+)?)/g,
    "figure",
    (m) => `${m[1]}${canonNumber(m[2] ?? "")}`,
  );
  rest.replace(
    /(?<![\w.])(\d[\d,]*(?:\.\d+)?)(?:\s?(%|[A-Za-zµ×]+(?:\/[A-Za-z]+)?))?/g,
    (...m: string[]) => {
      const u = (m[2] ?? "").toLowerCase();
      const unit = UNITS.has(u) ? u : "";
      out.push({
        kind: "figure",
        key: `${canonNumber(m[1] ?? "")}${unit ? ` ${unit}` : ""}`,
        text: (m[0] ?? "").trim(),
      });
      return " ";
    },
  );
  return out;
}

/** Month and weekday names, whole and short: calendar words, read as dates, never as names. */
const CALENDAR = new Set([
  ...MONTHS,
  "January",
  "February",
  "March",
  "April",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
  "Mon",
  "Tue",
  "Tues",
  "Wed",
  "Thu",
  "Thur",
  "Thurs",
  "Fri",
  "Sat",
  "Sun",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
  "Sept",
]);

/** Capitalised words of three letters or more, not all capitals or calendar words, each once. */
export function namesOf(text: string): string[] {
  const seen = new Set<string>();
  for (const m of normaliseCast(text).matchAll(
    /(?<![\p{L}'])(\p{Lu}[\p{Ll}][\p{L}'-]{1,})/gu,
  )) {
    const w = (m[1] ?? "").replace(/['-]+$/, "").replace(/'s$/, "");
    if (w.length >= 3 && !CALENDAR.has(w)) seen.add(w);
  }
  return [...seen];
}

export interface Vocabulary {
  words: Set<string>;
  keys: Set<string>;
  numbers: Set<string>;
}

/** Every word a route of the fixture shows, lowercased, and every value key. */
export function vocabularyOf(texts: readonly string[]): Vocabulary {
  const words = new Set<string>();
  const keys = new Set<string>();
  const numbers = new Set<string>();
  for (const t of texts) {
    for (const w of normaliseCast(t)
      .toLowerCase()
      .match(/\p{L}[\p{L}'-]*/gu) ?? [])
      words.add(w.replace(/['-]+$/, "").replace(/'s$/, ""));
    for (const f of figuresOf(t)) {
      keys.add(f.key);
      if (f.kind === "figure")
        numbers.add(f.key.replace(/^[$£€]/, "").split(" ")[0] ?? "");
    }
  }
  return { words, keys, numbers };
}

/** A figure the vocabulary holds: the same key, or for a unitless number, the number in any form. */
export function holds(vocab: Vocabulary, f: Figure): boolean {
  if (vocab.keys.has(f.key)) return true;
  if (f.kind === "figure" && !f.key.includes(" ") && !/^[$£€]/.test(f.key))
    return vocab.numbers.has(f.key);
  return false;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const saysName = (text: string, name: string) =>
  new RegExp(`(?<![\\p{L}])${escapeRe(name)}(?![\\p{Ll}])`, "u").test(text);

/** `cast-retired.txt`: one name per line; blank and `#` lines skipped. */
export function parseRetired(text: string): string[] {
  return [
    ...new Set(
      text
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l !== "" && !l.startsWith("#")),
    ),
  ];
}

export interface StepInput {
  board: string;
  step: string;
  fixture: string | null;
  boardText: string;
  vocab: Vocabulary;
  lexicon: Set<string>;
  retired: readonly string[];
}

/** The rows of one step: what its board draws that no route of its fixture shows. */
export function stepRows(s: StepInput): CastRow[] {
  const rows: CastRow[] = [];
  const at = { board: s.board, step: s.step };
  if (s.fixture == null)
    return [
      {
        ...at,
        kind: "no-fixture",
        value: "",
        detail: "the step names no fixture",
      },
    ];
  const text = normaliseCast(s.boardText);
  for (const name of s.retired) {
    if (saysName(text, name))
      rows.push({
        ...at,
        kind: "retired",
        value: name,
        detail: "a retired name (cast-retired.txt)",
      });
  }
  const seen = new Set<string>();
  for (const f of figuresOf(text)) {
    if (seen.has(f.key) || holds(s.vocab, f)) continue;
    seen.add(f.key);
    rows.push({
      ...at,
      kind: "figure",
      value: f.text,
      detail: `no route of fixture ${s.fixture} shows ${f.key}`,
    });
  }
  for (const n of namesOf(text)) {
    const w = n.toLowerCase();
    if (s.retired.includes(n) || s.vocab.words.has(w) || s.lexicon.has(w))
      continue;
    rows.push({
      ...at,
      kind: "name",
      value: n,
      detail: `no route of fixture ${s.fixture} shows it, and the app's source never says it`,
    });
  }
  return rows;
}

export interface ExemptEntry {
  board: string;
  step: string;
  value: string;
  reason: string;
}

/** `<Board> | <step or *> | <value> | <reason>` lines; a line with no reason is refused. */
export function parseExempt(text: string): {
  entries: ExemptEntry[];
  refused: string[];
} {
  const entries: ExemptEntry[] = [];
  const refused: string[] = [];
  for (const [i, raw] of String(text).split("\n").entries()) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const parts = line.split("|").map((p) => p.trim());
    if (parts.length < 4 || parts[3] === "") {
      refused.push(
        `line ${i + 1}: needs <Board> | <step or *> | <value> | <reason>`,
      );
      continue;
    }
    entries.push({
      board: parts[0] ?? "",
      step: parts[1] ?? "",
      value: normaliseCast(parts[2] ?? ""),
      reason: parts.slice(3).join(" | "),
    });
  }
  return { entries, refused };
}

export function exempted(
  row: CastRow,
  entries: readonly ExemptEntry[],
): boolean {
  return entries.some(
    (e) =>
      e.board === row.board &&
      (e.step === "*" || e.step === String(row.step)) &&
      e.value === normaliseCast(row.value),
  );
}

const rowId = (r: CastRow) =>
  `${r.board}\u0000${r.step}\u0000${r.kind}\u0000${normaliseCast(r.value)}`;

/** Rows the baseline did not have: what a seed change moved. */
export function driftOf(
  rows: readonly CastRow[],
  baselineRows: readonly CastRow[],
): CastRow[] {
  const before = new Set(baselineRows.map(rowId));
  return rows.filter((r) => !before.has(rowId(r)));
}

/** Source files the lexicon and the outline gate read: code, data and docs, tests left out. */
export const SOURCE_FILE = /\.(ts|tsx|json|md)$/;
export const TEST_FILE = /\.test\.tsx?$/;

/** Every source file under a dir (node_modules and dot-dirs skipped), sorted. */
export function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (SOURCE_FILE.test(e.name) && !TEST_FILE.test(e.name)) out.push(p);
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

/** Words of the app's own source, lowercased: copy a board may say that is not data. */
export function lexiconOf(srcDir: string): Set<string> {
  const words = new Set<string>();
  for (const p of sourceFiles(srcDir))
    for (const w of readFileSync(p, "utf8")
      .toLowerCase()
      .match(/\p{L}[\p{L}'-]*/gu) ?? [])
      words.add(w.replace(/['-]+$/, ""));
  return words;
}

/** The parts of a board-shot report.json read here and by the outline gate. */
export interface ShotReport {
  manifest?: string;
  boardOnly?: string[];
  steps: {
    label: string;
    route?: string | null;
    fixture?: string | null;
    text?: { board: string | null; route: string | null };
  }[];
}

export interface ReportStep {
  board: string;
  step: string;
  label: string;
  fixture: string | null;
  boardText: string | null;
  routeText: string | null;
}

const readIf = (p: string | null | undefined): string | null =>
  p && existsSync(p) ? readFileSync(p, "utf8") : null;

/** A label `<code> "<step>"` split into board code and step. */
export function splitLabel(label: string): { board: string; step: string } {
  const [board, ...rest] = label.split(" ");
  return { board: board ?? "", step: rest.join(" ").replace(/^"|"$/g, "") };
}

/** A board-only step (FR-2): `route: null`, or listed in the report's `boardOnly`. */
export function isBoardOnly(
  report: ShotReport,
  s: ShotReport["steps"][number],
): boolean {
  return s.route === null || (report.boardOnly ?? []).includes(s.label);
}

/** The report's steps that have a route, with their board and route text read. */
export function stepsOfReport(
  report: ShotReport,
  read: (p: string | null | undefined) => string | null = readIf,
): ReportStep[] {
  return report.steps
    .filter((s) => !isBoardOnly(report, s))
    .map((s) => ({
      ...splitLabel(s.label),
      label: s.label,
      fixture: s.fixture ?? null,
      boardText: read(s.text?.board),
      routeText: read(s.text?.route),
    }));
}

/** Every row of a report's steps, the routes of one fixture read together. */
export function castRows(
  steps: readonly ReportStep[],
  lexicon: Set<string>,
  retired: readonly string[] = [],
): CastRow[] {
  const byFixture = new Map<string, string[]>();
  for (const s of steps) {
    if (s.fixture == null || s.routeText == null) continue;
    byFixture.set(s.fixture, [
      ...(byFixture.get(s.fixture) ?? []),
      s.routeText,
    ]);
  }
  const vocabs = new Map(
    [...byFixture].map(([f, texts]) => [f, vocabularyOf(texts)] as const),
  );
  const rows: CastRow[] = [];
  for (const s of steps) {
    if (s.fixture != null && (s.boardText == null || s.routeText == null)) {
      rows.push({
        board: s.board,
        step: s.step,
        kind: "no-text",
        value: "",
        detail:
          s.boardText == null
            ? "the board's frame has no text file"
            : "the route's shot has no text file",
      });
      continue;
    }
    rows.push(
      ...stepRows({
        board: s.board,
        step: s.step,
        fixture: s.fixture,
        boardText: s.boardText ?? "",
        vocab:
          (s.fixture != null ? vocabs.get(s.fixture) : undefined) ??
          vocabularyOf([]),
        lexicon,
        retired,
      }),
    );
  }
  return rows;
}

/** The board's props, from its `data-props` attribute, or null. */
export function propsOfBoard(text: string): BoardProps | null {
  const m =
    /data-props='([^']*)'/.exec(text) ?? /data-props="([^"]*)"/.exec(text);
  if (!m) return null;
  try {
    const props: unknown = JSON.parse(
      (m[1] ?? "")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&"),
    );
    return typeof props === "object" && props !== null
      ? (props as BoardProps)
      : null;
  } catch {
    return null;
  }
}

/** A manifest step, the parts coverage reads. */
export interface ManifestStep {
  board: string;
  step: string | number;
  fixture?: string | null;
  prop?: string;
}

/** The board's states: the options of its state prop, read with the manifest entry's `prop`. */
export function statesOfBoard(
  text: string,
  entry: { prop?: string } = {},
): string[] {
  const props = propsOfBoard(text);
  if (props === null) return [];
  const prop = stateProp(props, entry);
  const e = prop === null ? null : props[prop];
  return isEnum(e) ? e.options.map(String) : [];
}

export const boardStem = (file: string): string =>
  (file.split("/").pop() ?? file).replace(/\.dc\.html$/, "");

/** Coverage: each state with no manifest step or no fixture, and each retired name in a board's source. */
export function coverageRows(
  boards: readonly { file: string; text: string }[],
  manifestSteps: readonly ManifestStep[],
  retired: readonly string[] = [],
): CastRow[] {
  const rows: CastRow[] = [];
  const statesOf = (b: { file: string; text: string }) => {
    const stem = boardStem(b.file);
    const prop = manifestSteps.find(
      (m) => boardStem(m.board) === stem && m.prop !== undefined,
    )?.prop;
    return statesOfBoard(b.text, prop === undefined ? {} : { prop });
  };
  // A state's name keeps its spelling (the manifest addresses it), so it may say a retired name. A
  // family of boards shares one script that says every sibling's state names, so every board's
  // state names are blanked, not only its own.
  // Each name is blanked as written and as data-props encodes it (`&#39;`, `&apos;`, `&quot;`).
  const encodings = (s: string) => [
    s,
    s.replace(/&/g, "&amp;").replace(/'/g, "&#39;").replace(/"/g, "&quot;"),
    s.replace(/&/g, "&amp;").replace(/'/g, "&apos;").replace(/"/g, "&quot;"),
  ];
  const stateNames = [
    ...new Set(boards.flatMap(statesOf).flatMap(encodings)),
  ].sort((x, y) => y.length - x.length);
  for (const b of boards) {
    const board = boardStem(b.file);
    const scrubbed = stateNames.reduce(
      (t, state) => t.split(state).join(" "),
      b.text,
    );
    for (const name of retired) {
      if (saysName(scrubbed, name))
        rows.push({
          board,
          step: "*",
          kind: "retired",
          value: name,
          detail: "the board's source still says it",
        });
    }
    for (const state of statesOf(b)) {
      const entry = manifestSteps.find(
        (m) => boardStem(m.board) === board && String(m.step) === state,
      );
      if (entry === undefined)
        rows.push({
          board,
          step: state,
          kind: "unmapped",
          value: "",
          detail: "no manifest step",
        });
      else if (entry.fixture == null)
        rows.push({
          board,
          step: state,
          kind: "unmapped",
          value: "",
          detail: "its manifest step names no fixture",
        });
    }
  }
  return rows;
}

/** Every `.dc.html` board under a dir, recursively, as paths relative to it, sorted. */
export function boardFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".dc.html")) out.push(p);
    }
  };
  walk("");
  return out.sort();
}

export function markdownOf(
  rows: readonly CastRow[],
  {
    drift = null,
    exemptCount = 0,
    refused = [],
  }: {
    drift?: readonly CastRow[] | null;
    exemptCount?: number;
    refused?: readonly string[];
  } = {},
): string {
  const kinds: Record<string, number> = {};
  for (const r of rows) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
  const tally =
    Object.entries(kinds)
      .map(([k, n]) => `${n} ${k}`)
      .join(", ") || "none";
  const lines = [
    "# Cast check",
    "",
    `${rows.length} rows left (${tally}), ${exemptCount} exempted.`,
    ...(refused.length > 0
      ? ["", "Exempt lines refused:", ...refused.map((r) => `- ${r}`)]
      : []),
  ];
  if (drift !== null) {
    lines.push(
      "",
      `## Drift: ${drift.length} rows the baseline did not have`,
      "",
    );
    for (const r of drift)
      lines.push(
        `- ${r.board} "${r.step}" ${r.kind}: ${r.value} (${r.detail})`,
      );
  }
  const byBoard = new Map<string, CastRow[]>();
  for (const r of rows)
    byBoard.set(r.board, [...(byBoard.get(r.board) ?? []), r]);
  for (const [board, rs] of byBoard) {
    lines.push("", `## ${board}`, "");
    for (const r of rs)
      lines.push(
        `- "${r.step}" ${r.kind}${r.value ? `: ${r.value}` : ""} (${r.detail})`,
      );
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Where a private list lives (L18): the flag, else beside $CELLAR_PRIVATE_DENYLIST, else nowhere.
 * Never beside the manifest, which sits inside the repo (FR-3).
 */
export function privateFile(
  name: "cast-retired.txt" | "cast-exempt.txt",
  flag: string | undefined,
  env: string | undefined,
): string | null {
  if (flag) return flag;
  return env ? join(dirname(env), name) : null;
}

/** The one line saying a private list was not read, or null when every list was. */
export function unreadNote(lists: {
  retired: string | null;
  exempt?: string | null;
}): string | null {
  const unread = [
    lists.retired === null ? "cast-retired.txt" : null,
    lists.exempt === null ? "cast-exempt.txt" : null,
  ].filter((n) => n !== null);
  return unread.length === 0
    ? null
    : `cast-check: no ${unread.join(" or ")} read (no --retired/--exempt and no CELLAR_PRIVATE_DENYLIST): checked without ${unread.length > 1 ? "them" : "it"}`;
}

/* ── main ─────────────────────────────────────────────────────────────────────────────── */

export function argsOf(argv: readonly string[]): {
  flags: Record<string, string | undefined>;
  positional: string[];
} {
  const flags: Record<string, string | undefined> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? "";
    if (a.startsWith("--")) flags[a.slice(2)] = argv[++i];
    else positional.push(a);
  }
  return { flags, positional };
}

const USAGE = [
  "usage: node cast-check.ts <board-shot report.json> [--out DIR] [--exempt FILE] [--retired FILE] [--baseline FILE] [--manifest FILE] [--src DIR]",
  "       node cast-check.ts coverage <boards dir> --manifest FILE [--retired FILE] [--out DIR]",
].join("\n");

const DEFAULT_SRC = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../services/client/src",
);

function main(): number {
  const { flags, positional } = argsOf(process.argv.slice(2));
  const env = process.env.CELLAR_PRIVATE_DENYLIST || undefined;
  // The file a private list was read from, or null: no flag, no env, or no file there.
  const found = (
    name: "cast-retired.txt" | "cast-exempt.txt",
    flag?: string,
  ) => {
    const file = privateFile(name, flag, env);
    return file && existsSync(file) ? file : null;
  };
  const readList = (file: string | null) =>
    file ? readFileSync(file, "utf8") : "";
  if (positional[0] === "coverage") {
    const dir = positional[1];
    if (!dir || !existsSync(dir) || !statSync(dir).isDirectory()) {
      console.error(USAGE);
      return 2;
    }
    const manifest = flags.manifest ?? join(dir, "manifest.json");
    if (!existsSync(manifest)) {
      console.error(`cast-check coverage: no manifest at ${manifest}`);
      return 2;
    }
    const steps = (
      JSON.parse(readFileSync(manifest, "utf8")) as { steps?: ManifestStep[] }
    ).steps;
    if (!Array.isArray(steps)) {
      console.error(`cast-check coverage: ${manifest} has no steps array`);
      return 2;
    }
    const lists = { retired: found("cast-retired.txt", flags.retired) };
    const retired = parseRetired(readList(lists.retired));
    const note = unreadNote(lists);
    if (note) console.log(note);
    const boards = boardFiles(dir).map((file) => ({
      file,
      text: readFileSync(join(dir, file), "utf8"),
    }));
    const rows = coverageRows(boards, steps, retired);
    const out = flags.out ?? dir;
    mkdirSync(out, { recursive: true });
    writeFileSync(
      join(out, "cast-coverage.json"),
      JSON.stringify({ lists, rows }, null, 1),
    );
    writeFileSync(join(out, "cast-coverage.md"), markdownOf(rows));
    const n = (k: CastRow["kind"]) => rows.filter((r) => r.kind === k).length;
    console.log(
      `cast-check coverage: ${boards.length} boards, ${n("unmapped")} states unmapped, ${n("retired")} retired names → ${join(out, "cast-coverage.md")}`,
    );
    return rows.length === 0 ? 0 : 1;
  }
  const reportFile = positional[0];
  if (
    !reportFile ||
    !existsSync(reportFile) ||
    !statSync(reportFile).isFile()
  ) {
    console.error(USAGE);
    return 2;
  }
  const report = JSON.parse(readFileSync(reportFile, "utf8")) as ShotReport;
  if (!Array.isArray(report.steps)) {
    console.error(`cast-check: ${reportFile} has no steps array`);
    return 2;
  }
  const lists = {
    retired: found("cast-retired.txt", flags.retired),
    exempt: found("cast-exempt.txt", flags.exempt),
  };
  const { entries, refused } = parseExempt(readList(lists.exempt));
  const retired = parseRetired(readList(lists.retired));
  const all = castRows(
    stepsOfReport(report),
    lexiconOf(flags.src ?? DEFAULT_SRC),
    retired,
  );
  const rows = all.filter((r) => !exempted(r, entries));
  const baseline =
    flags.baseline !== undefined
      ? (
          JSON.parse(readFileSync(flags.baseline, "utf8")) as {
            rows: CastRow[];
          }
        ).rows
      : null;
  const drift = baseline === null ? null : driftOf(rows, baseline);
  const out = flags.out ?? dirname(reportFile);
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "cast.json"),
    JSON.stringify(
      {
        report: resolve(reportFile),
        lists,
        rows,
        ...(drift ? { drift } : {}),
      },
      null,
      1,
    ),
  );
  writeFileSync(
    join(out, "cast.md"),
    markdownOf(rows, { drift, exemptCount: all.length - rows.length, refused }),
  );
  const failing = rows.filter((r) => FAILING.includes(r.kind));
  const boards = new Set(rows.map((r) => r.board));
  const boardOnly = report.steps.filter((s) => isBoardOnly(report, s)).length;
  console.log(
    `cast-check: ${report.steps.length} steps${boardOnly > 0 ? ` (${boardOnly} board only, not checked)` : ""}, ${rows.length} rows on ${boards.size} boards (${failing.length} failing, ${all.length - rows.length} exempted)${drift ? `, ${drift.length} drift rows` : ""} → ${join(out, "cast.md")}`,
  );
  for (const r of refused) console.error(`   exempt refused: ${r}`);
  const note = unreadNote(lists);
  if (note) console.log(note);
  const bad =
    failing.length > 0 ||
    refused.length > 0 ||
    (drift !== null && drift.length > 0);
  return bad ? 1 : 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  process.exitCode = main();

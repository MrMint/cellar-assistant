"use client";

import {
  type CSSProperties,
  type ReactNode,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { DropZone } from "@/components/app/DropZone";
import { ChevronDown, Document, ListView } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { formatCount } from "@/components/cellar/list/model";
import { itemTypeLabel } from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { SIGNED_OUT_MESSAGE } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { AddableCellar } from "../CellarPicker";
import { useImportMatches, useStyleLists } from "./api";
import {
  assignField,
  FIELD_WORDS,
  FIELDS,
  type Field,
  readColumns,
  rowsOf,
} from "./columns";
import { IntoCellar } from "./IntoCellar";
import type { LoadedFile } from "./kept-file";
import { type Asking, PickSheet } from "./PickSheet";
import {
  firstRowMayBeDrink,
  MAX_IMPORT_ROWS,
  parseSheet,
  SHEET_OFFERED,
  textOf,
  withFirstRow,
} from "./parse";
import {
  goesToFinish,
  IMPORT_NAME_MAX,
  nameTooLong,
  type RowMatch,
  rowsWords,
} from "./plan";
import { RowLine, rowFacts } from "./RowLine";
import { SignInAgain } from "./SignInAgain";
import {
  FILE_BOTTLES_MAX,
  NEED_WORDS,
  NEEDS,
  NO_PICKS,
  type Picks,
  type RowNeed,
  rowsNeeding,
  type Sending,
  type SortedFile,
  type SortedRow,
  sendingOf,
  sortFile,
  sortRow,
} from "./sort";
import { styleWord } from "./style";

/**
 * A column's width in the map, by what it holds (the board's grid). Name,
 * maker and Status are the table's own (`PINNED_WIDTHS`).
 */
const WIDTH: Readonly<Record<Field, string>> = {
  name: "var(--w-name)",
  maker: "var(--w-maker)",
  year: "6.5rem",
  kind: "8.5rem",
  style: "8.5rem",
  bottles: "7.5rem",
  skip: "6rem",
};
const STATUS_WIDTH = "var(--w-status)";
/** Narrow enough at `md` for a column to scroll between them. */
const PINNED_WIDTHS =
  "[--w-maker:9rem] [--w-name:13rem] [--w-status:11.5rem] lg:[--w-maker:10rem] lg:[--w-name:16.5rem] lg:[--w-status:12.5rem]";
/** A cell that stays in view while the others scroll under it. */
const PINNED = "sticky z-1 bg-surface-1";

/**
 * R-598 (LB55): name, maker and Status stay in view, in the file's own order;
 * the other columns scroll. A pinned column keeps clear of the ones pinned
 * before it and after it, and so does a button the keyboard brings into view.
 */
const layoutOf = (map: readonly Field[]) => {
  const widths = map.map((field) => WIDTH[field]);
  const isPinned = (column: number) =>
    map[column] === "name" || map[column] === "maker";
  const sum = (parts: readonly string[]) => `calc(${parts.join(" + ")})`;
  return {
    widths,
    // The last column takes what is left over.
    minWidth: sum([...widths, STATUS_WIDTH]),
    cells: map.map((_, column) => {
      const start = sum([
        "0rem",
        ...widths.filter((_, at) => at < column && isPinned(at)),
      ]);
      const end = sum([
        STATUS_WIDTH,
        ...widths.filter((_, at) => at > column && isPinned(at)),
      ]);
      return isPinned(column)
        ? { className: PINNED, style: { left: start, right: end } }
        : {
            className:
              "[&_button]:scroll-mr-(--pinned-end) [&_button]:scroll-ml-(--pinned-start)",
            style: {
              "--pinned-start": start,
              "--pinned-end": end,
            } as CSSProperties,
          };
    }),
  };
};

/** A phone's side gutter, and the desktop dialog's. */
const GUTTER = "px-6 max-md:px-4";

type ChooseProps = {
  cellars: readonly AddableCellar[];
  cellarId: string | null;
  onCellarChange: (cellarId: string) => void;
  onFile: (file: LoadedFile) => void;
};

/** Reads a chosen file; what is wrong with it comes back in words. */
function useFileChooser(onFile: (file: LoadedFile) => void) {
  const chooser = useRef<HTMLInputElement | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const take = async (files: readonly File[]) => {
    const file = files[0];
    if (file === undefined) return;
    const text = textOf(new Uint8Array(await file.arrayBuffer()));
    const outcome = parseSheet(text, file.name);
    if (!outcome.ok) {
      setProblem(
        outcome.reason === "empty"
          ? `${file.name} has no rows under its header.`
          : outcome.reason === "kind"
            ? `${file.name} is ${outcome.is}. ${outcome.fix}`
            : outcome.reason === "table"
              ? `${file.name} isn’t a table. Its first row should name the columns, with one drink on each row below.`
              : `${file.name} isn’t a CSV or TSV file this can read.`,
      );
      return;
    }
    setProblem(null);
    const { map, guessed } = readColumns(outcome.sheet);
    onFile({
      fileName: file.name,
      sheet: outcome.sheet,
      map,
      guessed: [...guessed],
      picks: NO_PICKS,
      addHave: false,
    });
  };
  const picker = (
    <input
      ref={chooser}
      type="file"
      accept={SHEET_OFFERED.join(",")}
      hidden
      onChange={(event) => {
        const files = Array.from(event.target.files ?? []);
        event.target.value = "";
        void take(files);
      }}
    />
  );
  return { take, picker, problem, choose: () => chooser.current?.click() };
}

/** No file yet: drop one, or choose it. */
export function ChooseSheet({
  cellars,
  cellarId,
  onCellarChange,
  onFile,
}: ChooseProps) {
  const { take, picker, problem, choose } = useFileChooser(onFile);
  // Nothing is dropped where a finger is the only pointer (R-396).
  const drops = useMediaQuery("(hover: hover)");
  return (
    <div className={cn("flex flex-col gap-3 pt-4 pb-6", GUTTER)}>
      {picker}
      <DropZone
        accept={SHEET_OFFERED}
        onFiles={(files) => void take(files)}
        label="Drop the spreadsheet"
        name={drops ? "Drop a spreadsheet here" : "Choose a spreadsheet"}
      >
        <ListView aria-hidden className="size-12 text-ink-2" />
        <p className="t-quote text-ink">
          {drops ? "Drop a spreadsheet" : "Choose a spreadsheet"}
        </p>
        <p className="t-cap text-ink-2">
          CSV or TSV, up to {MAX_IMPORT_ROWS} rows. The first row names the
          columns.
        </p>
        <Button variant="outline" className="mt-2" onClick={choose}>
          Choose a file
        </Button>
      </DropZone>
      {problem !== null && (
        <p role="alert" className="t-cap text-ink">
          {problem}
        </p>
      )}
      <div className="flex justify-end *:min-h-11">
        <IntoCellar
          cellars={cellars}
          value={cellarId}
          onValueChange={onCellarChange}
        />
      </div>
    </div>
  );
}

/** The file, its size, and where it goes. */
export function FileChip({
  file,
  into,
  children,
}: {
  file: Pick<LoadedFile, "fileName" | "sheet">;
  /** Once it runs: "To Home Cellar". */
  into?: string;
  children?: ReactNode;
}) {
  const rows = file.sheet.rows.length;
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-raised py-2 pr-2 pl-3.5">
      <Document aria-hidden className="size-6 shrink-0 text-ink-2" />
      <span className="flex min-w-24 flex-1 flex-col">
        <span className="t-head line-clamp-2 wrap-anywhere text-ink">
          {file.fileName}
        </span>
        <span className="t-cap tabular text-ink-2">
          {into ?? `${formatCount(rows)} ${rows === 1 ? "row" : "rows"}`}
          {into === undefined &&
            file.sheet.over > 0 &&
            ` · the first ${MAX_IMPORT_ROWS}; ${file.sheet.over} more not read`}
        </span>
      </span>
      {children}
    </div>
  );
}

/** The needs the pick sheet answers. */
const PICKS: Partial<Record<RowNeed, { what: Asking["what"]; word: string }>> =
  {
    NO_KIND: { what: "kind", word: "Kind" },
    NO_STYLE: { what: "style", word: "Style" },
    NO_YEAR: { what: "year", word: "Year" },
  };

type Tab = "all" | "ready" | "have" | "not-ready";

/** What a doubtful cell comes to, so it never passes as read (CAPTURE-14). */
const doubtsOf = (
  { row, need, place, vintage, like, lostStyle }: SortedRow,
  file: LoadedFile,
): string[] => {
  // What you have is only read once it goes in too (R-396).
  if (place === "have" && !file.addHave) return [];
  const cell = (field: Field) =>
    (file.sheet.rows[row.rowIndex]?.[file.map.indexOf(field)] ?? "").trim();
  if (need === "NO_BOTTLES") return [`The file says “${cell("bottles")}”`];
  return [
    ...(row.checkBottles
      ? [`“${cell("bottles")}” reads as ${row.quantity}`]
      : []),
    ...(row.checkYear === true && row.vintage !== null
      ? [`“${cell("year")}” reads as ${row.vintage}`]
      : row.checkYear === true && vintage === null
        ? [`“${cell("year")}” isn’t a year`]
        : []),
    ...(need === "NO_YEAR" && vintage !== null
      ? [`No drink is from ${vintage}`]
      : []),
    ...(like === null ? [] : [`Looks like ${like}`]),
    ...(lostStyle === null ? [] : [`Style “${lostStyle}” left out`]),
  ];
};

const haveWords = (
  { inCellar, draftWaiting }: SortedRow,
  cellarName: string,
): string[] => [
  ...(inCellar > 0 ? [`${formatCount(inCellar)} in ${cellarName}`] : []),
  ...(draftWaiting ? ["In To finish"] : []),
];

export type SheetImportProps = {
  cellars: readonly AddableCellar[];
  cellarId: string | null;
  onCellarChange: (cellarId: string) => void;
  file: LoadedFile;
  onFile: (file: LoadedFile) => void;
  /** It is being sent: nothing changes under it. */
  busy: boolean;
  /** Why the last press put nothing in. */
  failed: string | null;
  onAdd: (
    sending: Sending,
    more: { tooLong: number[]; why: (row: SortedRow) => string },
  ) => void;
  /** Above it all: an import that was just undone. */
  before?: ReactNode;
};

/**
 * Finish-many `import`, `import-have`, `import-not-ready`, `import-columns`
 * and `desk-import`: a file's rows, sorted into what goes in, what you have
 * already and what isn't ready, and one press that adds it. A phone maps the
 * columns in a fold and stacks each row; from `md` up it is one table under
 * its column menus. Matches are asked again when the map or the cellar
 * changes; nothing goes until they have answered.
 */
export function SheetImport({
  cellars,
  cellarId,
  onCellarChange,
  file,
  onFile,
  busy,
  failed,
  onAdd,
  before,
}: SheetImportProps) {
  const desktop = useMediaQuery(breakpointUp("md"));
  const { picker, problem, choose } = useFileChooser(onFile);
  const [tab, setTab] = useState<Tab | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const boxId = useId();
  const { sheet, map, picks } = file;

  const hasName = map.includes("name");
  const named = useMemo(() => rowsOf(sheet, map), [sheet, map]);
  // One the catalogue can't look up: a name too long for it would refuse its
  // whole page (R-244). One with no name may still wait in To finish (R-394).
  const lookedUp = useMemo(
    // With no name column there is nothing to sort: it is asked for (R-433).
    () => (hasName ? named.filter(({ name }) => !nameTooLong(name)) : []),
    [named, hasName],
  );
  const asked = useImportMatches(cellarId, lookedUp, map.includes("maker"));
  const styles = useStyleLists();
  const problemRead =
    asked.state === "error"
      ? asked
      : styles.state === "error"
        ? {
            message: "Couldn’t check these against the catalog.",
            askAgain: styles.askAgain,
          }
        : null;
  const matches = useMemo(
    () =>
      asked.state === "done"
        ? asked.matches
        : // Not one row can be looked up.
          lookedUp.length === 0 && hasName && cellarId !== null
          ? new Map<number, RowMatch>()
          : null,
    [asked, lookedUp.length, hasName, cellarId],
  );
  const lists = styles.state === "done" ? styles.lists : null;
  const sorted = useMemo(
    (): SortedFile | null =>
      matches === null || lists === null || problemRead !== null
        ? null
        : sortFile(
            named.map((row) =>
              sortRow(row, matches.get(row.rowIndex), picks, lists),
            ),
          ),
    [matches, lists, problemRead, named, picks],
  );

  const cellar = cellars.find((each) => each.id === cellarId);
  const cellarName = cellar?.name ?? "this cellar";
  const numberOf = (rowIndex: number) =>
    sheet.numbers[rowIndex] ?? rowIndex + 1;
  const nameOf = ({ row }: SortedRow) =>
    row.name || `Row ${numberOf(row.rowIndex)}`;
  const sending = sorted === null ? null : sendingOf(sorted, file.addHave);
  const tooLong = (sorted === null ? [] : rowsNeeding(sorted, "LONG_NAME")).map(
    ({ row }) => numberOf(row.rowIndex),
  );

  // Opens on what goes in; a file with none of that, on what stops it.
  const first: Tab = desktop
    ? "all"
    : sorted === null || sorted.ready.length > 0
      ? "ready"
      : sorted.notReady.length > 0
        ? "not-ready"
        : "have";
  const shownTab = tab === "all" && !desktop ? first : (tab ?? first);

  const pickField = (column: number, field: Field) => {
    const next = field === map[column] ? map : assignField(map, column, field);
    onFile({
      ...file,
      map: next,
      // Looked at, or given up for this one: it is no guess any more.
      guessed: file.guessed.filter(
        (each) => each !== column && next[each] !== "skip",
      ),
    });
  };
  const setPicks = (next: Picks) => onFile({ ...file, picks: next });
  /** LB52. The picks name rows by their place, so they start again. */
  const firstRowIsDrink = () => {
    const next = withFirstRow(sheet);
    const { map: nextMap, guessed } = readColumns(next);
    onFile({
      ...file,
      sheet: next,
      map: nextMap,
      guessed: [...guessed],
      picks: NO_PICKS,
    });
    notify("The first row is a drink now", { undo: () => onFile(file) });
  };
  /** The rows leave the tab they were on, so the way back is on the toast. */
  const tellPick = (what: string, count: number, was: Picks) => {
    setAsking(null);
    if (count === 0) return;
    notify(`${what} set for ${count} ${count === 1 ? "drink" : "drinks"}`, {
      undo: () => latest.current(was),
    });
  };
  const latest = useRef(setPicks);
  latest.current = setPicks;
  /** Puts a row in, or leaves it out. */
  const setRow = (row: SortedRow, going: boolean) => {
    const rows = new Map(picks.rows);
    // The file says it has none: that leaves it out already.
    if (!going && row.row.noBottles === true) rows.delete(row.row.rowIndex);
    else rows.set(row.row.rowIndex, going ? "in" : "out");
    setPicks({ ...picks, rows });
    notify(`${nameOf(row)} ${going ? "will be added" : "left out"}`, {
      undo: () => latest.current(picks),
    });
  };
  /** The way out of a count nobody can read, and back in (R-393). */
  const rowButton = (row: SortedRow) => {
    const out = row.need === "NO_BOTTLES" || row.need === "LEFT_OUT";
    if (!out && !row.row.checkBottles) return null;
    if (row.place === "have") return null;
    return (
      <Button
        variant="outline"
        aria-label={`${out ? "Add" : "Leave out"} ${nameOf(row)}`}
        onClick={() => setRow(row, out)}
      >
        {out ? "Add it" : "Leave out"}
      </Button>
    );
  };

  const columnMenu = (field: Field, column: number) => (
    <ColumnMenu
      column={column}
      header={sheet.headers[column] ?? ""}
      field={field}
      guessed={file.guessed.includes(column)}
      onPick={(next) => pickField(column, next)}
    />
  );

  const pickButton = (rows: readonly SortedRow[], need: RowNeed) => {
    const pick = PICKS[need];
    const [only] = rows;
    if (pick === undefined || only === undefined) return null;
    const { what, word } = pick;
    return (
      <Button
        variant="outline"
        aria-haspopup="dialog"
        aria-label={`${word} for ${nameOf(only)}`}
        onClick={() => setAsking({ what, rows })}
      >
        {word}
        {!desktop && <ChevronDown aria-hidden />}
      </Button>
    );
  };
  const forAll = (need: RowNeed) => {
    const pick = PICKS[need];
    if (sorted === null || pick === undefined) return null;
    const rows = rowsNeeding(sorted, need);
    const { what, word } = pick;
    return (
      <Button
        variant="outline"
        aria-haspopup="dialog"
        onClick={() => setAsking({ what, rows })}
      >
        {word} for all
        <ChevronDown aria-hidden />
      </Button>
    );
  };

  const into = (
    <IntoCellar
      cellars={cellars}
      value={cellarId}
      onValueChange={onCellarChange}
    />
  );

  const list = (tabRows: readonly SortedRow[], place: Tab) => {
    if (tabRows.length === 0)
      return (
        <p className="t-body py-6 text-ink-2">
          {place === "ready"
            ? "Nothing here is ready to go in yet."
            : place === "have"
              ? "You have none of these yet."
              : "Every row is ready."}
        </p>
      );
    const sideOf = (row: SortedRow): ReactNode => {
      const pick =
        place === "not-ready" && row.need !== null
          ? pickButton([row], row.need)
          : null;
      const out = rowButton(row);
      if (pick === null && out === null)
        return place === "ready" && row.itemId === null ? "New" : undefined;
      return (
        <span className="flex flex-col gap-2">
          {pick}
          {out}
        </span>
      );
    };
    const line = (row: SortedRow) => (
      <li key={row.row.rowIndex} className="border-hair border-b last:border-0">
        <RowLine
          itemType={row.itemType}
          name={nameOf(row)}
          strong={[
            ...(place === "have" ? haveWords(row, cellarName) : []),
            ...doubtsOf(row, file),
          ]}
          facts={rowFacts({
            itemType: row.itemType,
            quantity: row.row.quantity,
            vintage: row.vintage,
            noVintage: row.yearKnown,
            // A style this app has no word for is still said as written.
            style: row.style,
            maker: row.row.maker,
          })
            // None in the file: "1 bottle" beside "0" would say both.
            .slice(row.need === "NO_BOTTLES" ? 1 : 0)
            .concat(row.unread === null ? [] : [`“${row.unread}”`])}
          side={sideOf(row)}
        />
      </li>
    );
    if (place === "not-ready") {
      return NEEDS.map((need) => {
        const rows = tabRows.filter((row) => row.need === need);
        if (rows.length === 0) return null;
        return (
          <section key={need} aria-label={NEED_WORDS[need]}>
            <div className="flex min-h-13 items-center justify-between gap-3 pt-2">
              <h3 className="t-head tabular text-ink">
                {NEED_WORDS[need]} · {rows.length}
              </h3>
              {forAll(need)}
            </div>
            <ul>{rows.map(line)}</ul>
          </section>
        );
      });
    }
    if (place === "have") return <ul>{tabRows.map(line)}</ul>;
    // CAPTURE-17: the ones to look at first.
    const doubtful = tabRows.filter((row) => doubtsOf(row, file).length > 0);
    const sure = tabRows.filter((row) => !doubtful.includes(row));
    return (
      <>
        {doubtful.length > 0 && (
          <section aria-label="Check these">
            <h3 className="t-head tabular pt-3 text-ink">
              Check these · {doubtful.length}
            </h3>
            <ul>{doubtful.map(line)}</ul>
          </section>
        )}
        {sure.length > 0 && doubtful.length > 0 ? (
          <section aria-label="Nothing to check">
            <h3 className="t-head tabular pt-4 text-ink">
              Nothing to check · {sure.length}
            </h3>
            <ul>{sure.map(line)}</ul>
          </section>
        ) : (
          sure.length > 0 && <ul>{sure.map(line)}</ul>
        )}
      </>
    );
  };

  const rowsOn = (place: Tab): readonly SortedRow[] =>
    sorted === null
      ? []
      : place === "all"
        ? sorted.rows
        : place === "ready"
          ? sorted.ready
          : place === "have"
            ? sorted.have
            : sorted.notReady;

  const tabs = sorted !== null && (
    <SegmentedControl<Tab>
      aria-label="Which rows"
      className="h-14 shrink-0 md:max-w-140 *:data-[slot=segment]:h-auto *:data-[slot=segment]:px-1"
      value={shownTab}
      onValueChange={setTab}
      options={[
        ...(desktop
          ? [{ value: "all" as const, label: "All", count: sorted.rows.length }]
          : []),
        { value: "ready", label: "Ready", count: sorted.ready.length },
        { value: "have", label: "You have", count: sorted.have.length },
        {
          value: "not-ready",
          label: "Not ready",
          count: sorted.notReady.length,
        },
      ]}
    />
  );

  /** What stands in for the tabs until there is something to sort. */
  const standing = !hasName
    ? "Pick which column is the name."
    : cellar === undefined
      ? "Pick a cellar to check these against."
      : problemRead !== null
        ? problemRead.message
        : `Checking ${formatCount(named.length)} ${named.length === 1 ? "row" : "rows"}…`;

  return (
    <>
      <div
        inert={busy}
        className={cn(
          "flex min-h-0 flex-col gap-3 pt-2 pb-3 max-md:grow max-md:overflow-y-auto",
          GUTTER,
        )}
      >
        {picker}
        {before}
        <div className="flex shrink-0 items-center gap-3 max-md:flex-col max-md:items-stretch">
          <FileChip file={file}>
            <Button variant="outline" className="shrink-0" onClick={choose}>
              Change file
            </Button>
          </FileChip>
          {/* The words wrap; the cellar they go to keeps its name. */}
          <span className="flex min-w-0 shrink-0 max-md:*:min-h-11 max-md:*:w-full max-md:*:justify-between md:max-w-1/3 md:*:min-h-11">
            {into}
          </span>
        </div>
        {problem !== null && (
          <p role="alert" className="t-cap text-ink">
            {problem}
          </p>
        )}
        {!desktop && (
          <Columns
            map={map}
            sheet={sheet}
            guessed={file.guessed}
            open={!hasName}
            menu={columnMenu}
          />
        )}
        {firstRowMayBeDrink(sheet) && (
          <div className="flex shrink-0 items-center justify-between gap-3 md:justify-start">
            <p className="t-cap line-clamp-2 min-w-0 wrap-anywhere text-ink">
              “{sheet.headers.filter((cell) => cell !== "").join(", ")}” is read
              as the column names
            </p>
            <Button
              variant="outline"
              className="shrink-0"
              onClick={firstRowIsDrink}
            >
              The first row is a drink
            </Button>
          </div>
        )}
        {!map.includes("bottles") && (
          <NoCount
            map={map}
            headers={sheet.headers}
            onPick={(column) => pickField(column, "bottles")}
          />
        )}
        {tabs}
        <div className="flex flex-wrap items-center gap-3 empty:hidden">
          {sorted === null && (
            <p role="status" className="t-cap tabular text-ink">
              {standing}
            </p>
          )}
          {problemRead === null ? null : problemRead.message ===
            SIGNED_OUT_MESSAGE ? (
            <SignInAgain mode="import" cellarId={cellarId} />
          ) : (
            <Button variant="outline" onClick={problemRead.askAgain}>
              Try again
            </Button>
          )}
        </div>
        {tooLong.length > 0 && (
          <p className="t-cap tabular text-ink">
            {tooLong.length === 1
              ? `The name in ${rowsWords(tooLong)} is over ${IMPORT_NAME_MAX} characters, so that row is left out. Shorten it in the file to add it.`
              : `The names in ${rowsWords(tooLong)} are over ${IMPORT_NAME_MAX} characters, so those rows are left out. Shorten them in the file to add them.`}
          </p>
        )}
        {desktop ? (
          <>
            {shownTab === "not-ready" && sorted !== null && (
              <div className="flex flex-wrap gap-x-6 gap-y-2 empty:hidden">
                {(["NO_KIND", "NO_STYLE", "NO_YEAR"] as const).map((need) => {
                  const rows = rowsNeeding(sorted, need).length;
                  return rows === 0 ? null : (
                    <span key={need} className="flex items-center gap-3">
                      <span className="t-head tabular text-ink">
                        {NEED_WORDS[need]} · {rows}
                      </span>
                      {forAll(need)}
                    </span>
                  );
                })}
              </div>
            )}
            <SheetTable
              file={file}
              menu={columnMenu}
              rows={sorted === null ? null : rowsOn(shownTab)}
              statusOf={(row) => ({
                strong: [
                  ...(row.need === null ? [] : [NEED_WORDS[row.need]]),
                  ...haveWords(row, cellarName),
                  ...doubtsOf(row, file),
                ],
                plain:
                  row.itemId === null
                    ? row.need === null && row.place === "ready"
                      ? "New"
                      : null
                    : "In the catalog",
              })}
              pickFor={(row) =>
                row.need === null || row.place !== "not-ready"
                  ? null
                  : pickButton([row], row.need)
              }
              actFor={rowButton}
            />
          </>
        ) : (
          sorted !== null && <div>{list(rowsOn(shownTab), shownTab)}</div>
        )}
      </div>
      <Foot
        boxId={boxId}
        sorted={sorted}
        sending={sending}
        addHave={file.addHave}
        onAddHave={(addHave) => onFile({ ...file, addHave })}
        cellarName={cellar?.name ?? null}
        tab={shownTab}
        busy={busy}
        failed={failed}
        cellarId={cellarId}
        onAdd={(what) =>
          onAdd(what, {
            tooLong,
            why: (row) => haveWords(row, cellarName).join(" · "),
          })
        }
      />
      {lists !== null && (
        <PickSheet
          asking={asking}
          lists={lists}
          onClose={() => setAsking(null)}
          onKind={(type, style) => {
            // A row that has a kind keeps it (F3).
            const rows = (asking?.rows ?? []).filter(
              ({ itemType }) => itemType === null || itemType === type,
            );
            setPicks({
              ...picks,
              kinds: new Map([
                ...picks.kinds,
                ...rows.map(
                  ({ row }) => [row.rowIndex, { type, style }] as const,
                ),
              ]),
            });
            tellPick(
              asking?.what === "style" ? "Style" : "Kind",
              rows.length,
              picks,
            );
          }}
          onYear={(vintage) => {
            const rows = asking?.rows ?? [];
            setPicks({
              ...picks,
              years: new Map([
                ...picks.years,
                ...rows.map(({ row }) => [row.rowIndex, { vintage }] as const),
              ]),
            });
            tellPick("Year", rows.length, picks);
          }}
        />
      )}
    </>
  );
}

/** The box, what goes where, and the one button. */
function Foot({
  boxId,
  sorted,
  sending,
  addHave,
  onAddHave,
  cellarName,
  tab,
  busy,
  failed,
  cellarId,
  onAdd,
}: {
  boxId: string;
  sorted: SortedFile | null;
  sending: Sending | null;
  addHave: boolean;
  onAddHave: (addHave: boolean) => void;
  cellarName: string | null;
  tab: Tab;
  busy: boolean;
  failed: string | null;
  cellarId: string | null;
  onAdd: (sending: Sending) => void;
}) {
  const have = sorted?.have ?? [];
  const inCellar = have.filter((row) => row.inCellar > 0).length;
  const waiting = have.length - inCellar;
  const bottles = sending?.bottles ?? 0;
  const over = bottles > FILE_BOTTLES_MAX;
  const { container = "bottle", containers = "bottles" } =
    sending?.containers ?? {};
  const said =
    failed ??
    (over
      ? `That is ${formatCount(bottles)} ${containers}. One import holds ${formatCount(FILE_BOTTLES_MAX)}, so split the file.`
      : null);
  const off =
    sending === null ||
    cellarName === null ||
    sending.rows.length === 0 ||
    over;
  const words =
    bottles > 0
      ? tab === "not-ready"
        ? `Add the ${formatCount(bottles)} ready`
        : `Add ${formatCount(bottles)} to ${cellarName}`
      : (sending?.toFinish ?? 0) > 0
        ? `Send ${sending?.toFinish} to To finish`
        : `Add to ${cellarName ?? "a cellar"}`;
  return (
    <footer
      className={cn(
        "flex shrink-0 items-center gap-x-6 gap-y-2 border-edge border-t bg-card pt-2 pb-4 max-md:flex-col max-md:items-stretch",
        GUTTER,
      )}
    >
      {have.length > 0 && (
        <label
          htmlFor={boxId}
          className="flex min-h-11 cursor-pointer items-center gap-3 max-md:flex-row-reverse max-md:justify-between"
        >
          <Checkbox
            id={boxId}
            className="size-6"
            checked={addHave}
            disabled={busy}
            onCheckedChange={(next) => {
              feedback("toggle");
              onAddHave(next === true);
            }}
          />
          <span className="flex min-w-0 flex-col">
            <span className="t-body tabular text-ink">
              {have.length === 1
                ? "Add the one you have too"
                : `Add the ${formatCount(have.length)} you have too`}
            </span>
            <span className="t-cap tabular text-ink-2">
              {[
                ...(inCellar > 0 ? [`${inCellar} in ${cellarName}`] : []),
                ...(waiting > 0 ? [`${waiting} in To finish`] : []),
              ].join(" · ")}
            </span>
          </span>
        </label>
      )}
      <span className="grow max-md:hidden" />
      {sending !== null && sending.newDrinks + sending.toFinish > 0 && (
        <p className="t-cap tabular text-ink-2 md:flex md:flex-col md:text-right">
          {sending.newDrinks > 0 && (
            <span>
              {formatCount(sending.newDrinks)} new to the shared catalog
            </span>
          )}
          {sending.newDrinks > 0 && sending.toFinish > 0 && (
            <span className="md:hidden"> · </span>
          )}
          {sending.toFinish > 0 && (
            <span>{goesToFinish(sending.toFinish)}</span>
          )}
        </p>
      )}
      {said !== null && (
        <p role="alert" className="t-cap tabular text-ink">
          {said}
        </p>
      )}
      {said === SIGNED_OUT_MESSAGE && (
        <SignInAgain mode="import" cellarId={cellarId} />
      )}
      <Button
        // A long cellar's name wraps.
        className="h-auto min-h-12 max-w-full shrink whitespace-normal py-2 md:min-h-11"
        aria-disabled={off || busy}
        aria-busy={busy || undefined}
        aria-label={
          bottles > 0 && !busy
            ? `Add ${formatCount(bottles)} ${bottles === 1 ? container : containers} to ${cellarName}`
            : undefined
        }
        onClick={() => {
          if (sending !== null && !off && !busy) onAdd(sending);
        }}
      >
        {busy ? "Adding…" : words}
      </Button>
    </footer>
  );
}

/** A phone's columns: one line that opens, by itself when one is a guess. */
function Columns({
  map,
  sheet,
  guessed,
  open: mustOpen,
  menu,
}: {
  map: readonly Field[];
  sheet: LoadedFile["sheet"];
  guessed: readonly number[];
  /** The name's column isn't known. */
  open: boolean;
  menu: (field: Field, column: number) => ReactNode;
}) {
  const id = useId();
  const opens = mustOpen || guessed.length > 0;
  const [open, setOpen] = useState(opens);
  // R-515: another file is asked about anew.
  const [of, setOf] = useState(sheet);
  if (of !== sheet) {
    setOf(sheet);
    setOpen(opens);
  }
  const used = FIELDS.filter(
    (field) => field !== "skip" && map.includes(field),
  );
  const example = (column: number) =>
    sheet.rows.find((row) => (row[column] ?? "").trim() !== "")?.[column] ?? "";
  return (
    <div className="shrink-0 rounded-md border border-edge-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          feedback("toggle");
          setOpen(!open);
        }}
        className="flex min-h-14 w-full items-center gap-3 rounded-md px-3.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-raised"
      >
        <span className="flex min-w-0 grow flex-col">
          <span className="t-cap text-ink-2">Columns</span>
          <span className="t-body text-ink">
            {used.map((field) => FIELD_WORDS[field]).join(", ") || "None yet"}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn("size-5 shrink-0 text-ink-2", open && "rotate-180")}
        />
      </button>
      <ul id={id} hidden={!open} aria-label="Columns" className="px-3.5 pb-2">
        {map.map((field, column) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
            key={column}
            className="flex min-h-14 items-center gap-3 border-hair border-t py-1.5"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="t-body line-clamp-2 wrap-break-word text-ink">
                {sheet.headers[column] || `Column ${column + 1}`}
              </span>
              <span className="t-cap line-clamp-1 wrap-anywhere text-ink-2">
                {guessed.includes(column) && (
                  <b className="font-semibold text-ink">Check this · </b>
                )}
                {example(column)}
              </span>
            </span>
            <span className="w-32 max-w-3/5 shrink-0">
              {menu(field, column)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** LB35: no column was read as the bottle count, and how to say which is. */
function NoCount({
  map,
  headers,
  onPick,
}: {
  map: readonly Field[];
  headers: readonly string[];
  onPick: (column: number) => void;
}) {
  // The name's own column can't be it: nothing could go in.
  const columns = map.flatMap((field, column) =>
    field === "name" ? [] : [column],
  );
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 md:justify-start">
      <p className="t-cap min-w-0 text-ink">No bottle count: 1 for each row</p>
      {columns.length > 0 && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="shrink-0">
              Pick a column
              <ChevronDown aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            aria-label="Which column is the bottle count"
            className="w-70"
          >
            {columns.map((column) => (
              <DropdownMenuItem
                key={column}
                className="min-h-11 wrap-anywhere"
                onSelect={() => {
                  feedback("detent");
                  onPick(column);
                }}
              >
                {headers[column] || `Column ${column + 1}`}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** From `md` up: the file as it is, under what each column was taken for. */
function SheetTable({
  file: { fileName, sheet, map, guessed },
  menu,
  rows,
  statusOf,
  pickFor,
  actFor,
}: {
  file: LoadedFile;
  menu: (field: Field, column: number) => ReactNode;
  /** Null until they are sorted: the file's own order, with no status. */
  rows: readonly SortedRow[] | null;
  statusOf: (row: SortedRow) => {
    strong: readonly string[];
    plain: string | null;
  };
  pickFor: (row: SortedRow) => ReactNode;
  /** Leaves the row out, or puts it back; it stands with the status. */
  actFor: (row: SortedRow) => ReactNode;
}) {
  const shown =
    rows ??
    sheet.rows.map((_, rowIndex) => ({ row: { rowIndex } }) as SortedRow);
  /** The cell a pick belongs in; none, and it stands with the status. */
  const pickColumn = ({ need }: SortedRow) => {
    if (need === "NO_YEAR") return map.indexOf("year");
    const [own, other] =
      need === "NO_STYLE"
        ? (["style", "kind"] as const)
        : (["kind", "style"] as const);
    return map.indexOf(map.includes(own) ? own : other);
  };
  const { widths, minWidth, cells } = useMemo(() => layoutOf(map), [map]);
  const isPinned = (column: number) => cells[column]?.className === PINNED;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only scrolls to the button that took the focus.
    <div
      className="min-h-0 overflow-auto"
      // The browser's own scroll to the focus ignores scroll-margin, and so
      // leaves a button under the pinned columns.
      onFocus={({ target }) => {
        if (target.matches(":focus-visible")) {
          target.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      }}
    >
      <table
        aria-label={`Preview of ${fileName}`}
        className={cn(
          "w-full table-fixed border-separate border-spacing-0",
          PINNED_WIDTHS,
        )}
        style={{ minWidth }}
      >
        <colgroup>
          {widths.map((width, column) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
            <col key={column} style={{ width }} />
          ))}
          <col />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-surface-1">
          <tr>
            {map.map((field, column) => (
              <th
                // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
                key={column}
                scope="col"
                className={cn(
                  "p-0 pr-1.5 font-normal",
                  cells[column]?.className,
                )}
                style={cells[column]?.style}
              >
                {menu(field, column)}
              </th>
            ))}
            <th
              scope="col"
              className={cn(
                "t-head right-0 h-10 pl-2.5 text-left font-medium text-ink-2",
                PINNED,
              )}
            >
              Status
            </th>
          </tr>
          <tr>
            {sheet.headers.map((header, column) => (
              <td
                // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
                key={column}
                className={cn(
                  "t-cap py-2 pr-1.5 pl-2.5 align-top text-ink-2",
                  cells[column]?.className,
                )}
                style={cells[column]?.style}
              >
                {guessed.includes(column) && (
                  <b className="block font-semibold text-ink">Check this</b>
                )}
                <span title={header} className="line-clamp-2 wrap-break-word">
                  {header}
                </span>
              </td>
            ))}
            <td className={cn("right-0", PINNED)} />
          </tr>
        </thead>
        <tbody>
          {shown.map((sorted) => {
            const { rowIndex } = sorted.row;
            const pick = rows === null ? null : pickFor(sorted);
            const at = pickColumn(sorted);
            const said = rows === null ? null : statusOf(sorted);
            return (
              <tr key={rowIndex}>
                {(sheet.rows[rowIndex] ?? []).map((cell, column) => (
                  <td
                    // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
                    key={column}
                    className={cn(
                      "t-body h-11 truncate border-edge border-t pr-1.5 pl-2.5 text-ink",
                      cells[column]?.className,
                      (map[column] === "year" || map[column] === "bottles") &&
                        "tabular",
                      map[column] === "skip" && "text-ink-3",
                    )}
                    style={cells[column]?.style}
                  >
                    {pick !== null && at === column ? (
                      <span className="flex items-center gap-2">
                        {pick}
                        <span className="truncate">{cell}</span>
                      </span>
                    ) : isPinned(column) ? (
                      <span
                        title={cell}
                        className="line-clamp-2 wrap-break-word whitespace-normal"
                      >
                        {cell === "" ? "–" : cell}
                      </span>
                    ) : (
                      ((rows === null
                        ? null
                        : pickedWords(sorted, map[column] ?? "skip")) ??
                      (cell === "" ? "–" : cell))
                    )}
                  </td>
                ))}
                <td
                  className={cn(
                    "right-0 h-11 border-edge border-t py-1.5 pl-2.5",
                    PINNED,
                  )}
                >
                  {said !== null && (
                    <span className="t-cap tabular flex flex-col wrap-break-word">
                      {said.strong.map((word) => (
                        <b key={word} className="font-semibold text-ink">
                          {word}
                        </b>
                      ))}
                      {said.plain !== null && (
                        <span className="text-ink-2">{said.plain}</span>
                      )}
                    </span>
                  )}
                  {at < 0 && pick}
                  {rows !== null && actFor(sorted)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A picked kind, style or year, in the cell the file left without one. */
const pickedWords = (
  { row, itemId, itemType, style, stylePicked, vintage, yearKnown }: SortedRow,
  field: Field,
): string | null => {
  if (field === "style" && row.itemType !== null && itemType !== null)
    return stylePicked && style !== null ? styleWord(itemType, style) : null;
  if (
    (field === "kind" || (field === "style" && row.styleWords === undefined)) &&
    row.itemType === null &&
    itemId === null
  )
    return itemType === null
      ? null
      : [
          itemTypeLabel(itemType),
          ...(style === null ? [] : [styleWord(itemType, style)]),
        ].join(", ");
  if (field === "year" && row.vintage === null && row.nonVintage !== true)
    return vintage !== null ? String(vintage) : yearKnown ? "No vintage" : null;
  return null;
};

/** A header's menu: what this column is (the board's six options). */
function ColumnMenu({
  column,
  header,
  field,
  guessed = false,
  onPick,
}: {
  column: number;
  header: string;
  field: Field;
  /** Nothing in the file said so. */
  guessed?: boolean;
  onPick: (field: Field) => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Column ${column + 1}, ${header}, is ${FIELD_WORDS[field]}${guessed ? ", check this" : ""}`}
          className={cn(
            "t-head flex h-11 w-full items-center justify-between gap-1 rounded-md border border-edge-2 pr-2 pl-2.5 font-semibold text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-ink data-[state=open]:ring-1 data-[state=open]:ring-ink data-[state=open]:ring-inset",
            field === "skip" && "font-normal text-ink-2",
          )}
        >
          <span className="line-clamp-1">
            {field === "skip" ? "Skip" : FIELD_WORDS[field]}
          </span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-70">
        <DropdownMenuRadioGroup
          value={field}
          onValueChange={(next) => {
            feedback("detent");
            onPick(next as Field);
          }}
        >
          {FIELDS.map((option) => (
            <DropdownMenuRadioItem key={option} value={option}>
              {FIELD_WORDS[option]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

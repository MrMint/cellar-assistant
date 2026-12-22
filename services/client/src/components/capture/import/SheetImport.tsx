"use client";

import { type ReactNode, useMemo, useRef, useState } from "react";
import { DropZone } from "@/components/app/DropZone";
import { Check, ChevronDown, Document, ListView } from "@/components/app/icons";
import {
  type ApiItemType,
  ITEM_TYPES,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import {
  containerCountLabel,
  typeWords,
} from "@/components/drink-log/type-words";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { SIGNED_OUT_MESSAGE } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { AddableCellar } from "../CellarPicker";
import { useImportMatches } from "./api";
import {
  assignField,
  FIELD_WORDS,
  FIELDS,
  type Field,
  guessMap,
  rowsOf,
} from "./columns";
import type { Commit } from "./ImportScreen";
import { IntoCellar } from "./IntoCellar";
import {
  MAX_IMPORT_ROWS,
  parseSheet,
  SHEET_OFFERED,
  type Sheet,
  textOf,
} from "./parse";
import {
  goesToFinish,
  IMPORT_NAME_MAX,
  nameTooLong,
  planOf,
  type RowMatch,
  rowsWords,
} from "./plan";
import { SignInAgain } from "./SignInAgain";

/** A column's width in the map, by what it holds (the board's grid). */
const WIDTH: Readonly<Record<Field, string>> = {
  name: "w-[30%]",
  maker: "w-[18%]",
  year: "w-22",
  kind: "w-[13%]",
  bottles: "w-24",
  skip: "w-[13%]",
};

type Loaded = { fileName: string; sheet: Sheet };

/** What a row is counted as: what its own words say (R-84). */
type Counted = "match" | "new" | "check" | "noKind";

/** The kinds given to rows whose own the app doesn't know (VF-1). */
type Kinds = {
  all: ApiItemType | null;
  rows: ReadonlyMap<number, ApiItemType | null>;
};
const NO_KINDS: Kinds = { all: null, rows: new Map() };

/** "34 match · 5 new · 3 to check · 2 with no kind". */
export const tallyWords = (tally: Record<Counted, number>) =>
  `${tally.match} match · ${tally.new} new · ${tally.check} to check${
    tally.noKind > 0 ? ` · ${tally.noKind} with no kind` : ""
  }`;

/**
 * DSA-56 · Add-desktop `import-map`: a CSV or TSV (dropped or chosen), its
 * file chip, the counts, "Into <cellar>", a column map with a menu on each
 * header, every row with its status, the ones to check first (CAPTURE-17),
 * and "Add N to <cellar>". A phone maps the columns in a list and stacks each
 * row (CAPTURE-20). Matches are re-asked when the map or the cellar changes.
 */
export function SheetImport({
  cellars,
  cellarId,
  onCellarChange,
  onNewImport,
  renderFooter,
}: {
  cellars: readonly AddableCellar[];
  cellarId: string | null;
  onCellarChange: (cellarId: string) => void;
  /** A new file: a new import (F-28). */
  onNewImport: () => void;
  renderFooter: (commit: Commit, lead: ReactNode) => ReactNode;
}) {
  const desktop = useMediaQuery(breakpointUp("md"));
  const chooser = useRef<HTMLInputElement | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [map, setMap] = useState<Field[]>([]);
  const [kinds, setKinds] = useState<Kinds>(NO_KINDS);

  const named = useMemo(
    () => (loaded === null ? [] : rowsOf(loaded.sheet, map)),
    [loaded, map],
  );
  // R-244: one name the catalogue can't take would refuse its whole page.
  const rows = useMemo(
    () => named.filter((row) => !nameTooLong(row.name)),
    [named],
  );
  const asked = useImportMatches(cellarId, rows);
  const matches = asked.state === "done" ? asked.matches : null;
  const unread = asked.state === "error" ? asked : null;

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
            : `${file.name} isn’t a CSV or TSV file this can read.`,
      );
      return;
    }
    setProblem(null);
    onNewImport();
    setLoaded({ fileName: file.name, sheet: outcome.sheet });
    setMap(guessMap(outcome.sheet.headers));
    setKinds(NO_KINDS);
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

  if (loaded === null) {
    return (
      <div className="flex flex-col gap-3 px-6 pt-4 pb-6 max-md:px-4">
        {picker}
        <DropZone
          accept={SHEET_OFFERED}
          onFiles={(files) => void take(files)}
          label="Drop the spreadsheet"
          name="Drop a spreadsheet here"
        >
          <ListView aria-hidden className="size-12 text-ink-2" />
          <p className="t-quote text-ink">Drop a spreadsheet</p>
          <p className="t-cap text-ink-2">
            CSV or TSV, up to {MAX_IMPORT_ROWS} rows. The first row names the
            columns.
          </p>
          <Button
            variant="outline"
            className="mt-2"
            onClick={() => chooser.current?.click()}
          >
            Choose a file
          </Button>
        </DropZone>
        {problem !== null && (
          <p role="alert" className="t-cap text-ink">
            {problem}
          </p>
        )}
        <div className="flex justify-end">
          <IntoCellar
            cellars={cellars}
            value={cellarId}
            onValueChange={onCellarChange}
          />
        </div>
      </div>
    );
  }

  const answered = matches ?? new Map<number, RowMatch>();
  // VF-1: new to the catalogue and no kind it could be filed under. A kind
  // picked here goes on the plan only: the catalogue looked in all six.
  const kindless = rows.filter(
    (row) =>
      row.itemType === null && answered.get(row.rowIndex)?.status === "NEW",
  );
  const kindFor = (rowIndex: number): ApiItemType | null =>
    kinds.rows.has(rowIndex) ? (kinds.rows.get(rowIndex) ?? null) : kinds.all;
  const picked = new Map(
    kindless.map(({ rowIndex }) => [rowIndex, kindFor(rowIndex)] as const),
  );
  const plan = planOf(
    rows.map((row) => ({
      ...row,
      itemType: row.itemType ?? picked.get(row.rowIndex) ?? null,
    })),
    answered,
  );
  const skipped = loaded.sheet.rows.length - named.length;
  /** The row's number in the file, not in what was read of it. */
  const numberOf = (rowIndex: number) =>
    loaded.sheet.numbers[rowIndex] ?? rowIndex + 1;
  const tooLong = new Set(
    named.flatMap((row) => (nameTooLong(row.name) ? [row.rowIndex] : [])),
  );
  const byRow = new Map(rows.map((row) => [row.rowIndex, row]));
  const statusOf = (rowIndex: number): Status => {
    const row = byRow.get(rowIndex);
    if (tooLong.has(rowIndex))
      return { words: ["Name too long"], ok: false, rank: 0 };
    if (row === undefined) return { words: ["No name"], ok: false, rank: 0 };
    const match = answered.get(rowIndex);
    if (match === undefined) {
      return {
        words: [
          unread !== null ? "Not checked" : matches === null ? "Checking" : "–",
        ],
        ok: false,
        rank: 2,
      };
    }
    // VF-5: said, never stopped: a second case is a real import too.
    const already = [
      ...((match.inCellar ?? 0) > 0
        ? [`${match.inCellar} in this cellar`]
        : []),
      ...(match.draftWaiting === true ? ["In To finish already"] : []),
    ];
    const needsKind = picked.has(rowIndex);
    if (needsKind && picked.get(rowIndex) === null) {
      return {
        words: ["No kind", ...already],
        ok: false,
        rank: 0,
        counts: "noKind",
      };
    }
    const doubts = [
      ...(match.status === "CHECK" ? ["Which one?"] : []),
      // CAPTURE-14: a count this couldn't read never passes as "Matches".
      ...(row.checkBottles ? ["Check bottles"] : []),
      ...(row.checkYear === true ? ["Check year"] : []),
    ];
    // A row given a kind stays where it was: it doesn't move under the hand.
    const rank = needsKind ? 0 : doubts.length > 0 ? 1 : undefined;
    if (doubts.length > 0) {
      return {
        words: [...doubts, ...already],
        ok: false,
        rank: rank ?? 1,
        counts: "check",
      };
    }
    return match.status === "MATCH"
      ? { words: ["Matches", ...already], ok: true, rank: 3, counts: "match" }
      : {
          words: ["New", ...already],
          ok: false,
          rank: rank ?? 2,
          counts: "new",
        };
  };
  // CAPTURE-17: every row, the ones to look at first, else the file's order.
  const shown = loaded.sheet.rows
    .map((cells, rowIndex) => ({ cells, rowIndex, said: statusOf(rowIndex) }))
    .sort((a, b) => a.said.rank - b.said.rank || a.rowIndex - b.rowIndex);
  const tally = { match: 0, new: 0, check: 0, noKind: 0 };
  for (const { said } of shown) {
    if (said.counts !== undefined) tally[said.counts] += 1;
  }
  const rowsWhere = (test: (match: RowMatch) => boolean) =>
    rows.filter((row) => {
      const match = answered.get(row.rowIndex);
      return match !== undefined && test(match);
    }).length;
  const inCellar = rowsWhere((match) => (match.inCellar ?? 0) > 0);
  const inFinish = rowsWhere((match) => match.draftWaiting === true);
  const cellarName =
    cellars.find((cellar) => cellar.id === cellarId)?.name ?? "this cellar";
  /** What a doubtful Year cell comes to. */
  const yearAs = (rowIndex: number): string | null => {
    const row = byRow.get(rowIndex);
    if (row?.checkYear !== true) return null;
    return row.vintage === null ? "Year left out" : `Reads as ${row.vintage}`;
  };
  /** VH-8: the kind a row lands as, for its container's word. */
  const kindOf = (rowIndex: number): string => {
    const match = answered.get(rowIndex);
    return (
      (match?.status === "MATCH" ? match.candidates[0]?.itemType : undefined) ??
      byRow.get(rowIndex)?.itemType ??
      picked.get(rowIndex) ??
      ""
    );
  };
  /** The number a doubtful Bottles cell lands as. */
  const landsAs = (rowIndex: number): string | null => {
    const row = byRow.get(rowIndex);
    return row?.checkBottles ? `Adds ${row.quantity}` : null;
  };
  const pickField = (column: number, next: Field) => {
    if (next === map[column]) return;
    setMap((current) => assignField(current, column, next));
  };

  /** The kind a row the app couldn't place is given, or the row left out. */
  const kindPick = (rowIndex: number) => {
    if (!picked.has(rowIndex)) return null;
    const name = byRow.get(rowIndex)?.name ?? "";
    return (
      <KindPick
        label={`Kind for ${name}, row ${numberOf(rowIndex)}`}
        value={picked.get(rowIndex) ?? null}
        onPick={(kind) =>
          setKinds((was) => ({
            ...was,
            rows: new Map(was.rows).set(rowIndex, kind),
          }))
        }
      />
    );
  };

  return (
    <>
      <div className="flex min-h-0 flex-col gap-3 px-6 pt-4 pb-5 max-md:grow max-md:overflow-y-auto max-md:px-4">
        {picker}
        <div className="flex items-center gap-3 rounded-lg bg-raised py-2.5 pr-2 pl-3.5">
          <Document aria-hidden className="size-6 shrink-0 text-ink-2" />
          <span className="flex min-w-0 grow flex-col">
            <span className="t-head line-clamp-1 text-ink">
              {loaded.fileName}
            </span>
            <span className="t-cap tabular text-ink-2">
              {loaded.sheet.rows.length}{" "}
              {loaded.sheet.rows.length === 1 ? "row" : "rows"}
              {loaded.sheet.over > 0 &&
                ` · the first ${MAX_IMPORT_ROWS}; ${loaded.sheet.over} more not read`}
            </span>
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => chooser.current?.click()}
          >
            Change file
          </Button>
        </div>
        {problem !== null && (
          <p role="alert" className="t-cap text-ink">
            {problem}
          </p>
        )}
        <div className="t-cap tabular flex items-center justify-between gap-3 text-ink-2 max-md:flex-col max-md:items-start">
          <span aria-live="polite">
            {unread !== null
              ? unread.message
              : map.includes("name") && rows.length === 0
                ? "No rows to add"
                : matches === null
                  ? `Checking ${rows.length} rows…`
                  : tallyWords(tally)}
            {inCellar > 0 && ` · ${inCellar} already in ${cellarName}`}
            {inFinish > 0 && ` · ${inFinish} already in To finish`}
            {skipped > 0 && ` · ${skipped} with no name left out`}
          </span>
          {unread?.message === SIGNED_OUT_MESSAGE ? (
            <SignInAgain mode="import" cellarId={cellarId} />
          ) : (
            unread !== null && (
              <Button
                variant="outline"
                className="shrink-0"
                onClick={unread.askAgain}
              >
                Try again
              </Button>
            )
          )}
          {/* The words wrap; the cellar they go to keeps its name. */}
          <span className="flex max-w-1/2 min-w-0 shrink-0 max-md:max-w-full">
            <IntoCellar
              cellars={cellars}
              value={cellarId}
              onValueChange={onCellarChange}
            />
          </span>
        </div>
        {tooLong.size > 0 && (
          <p className="t-cap tabular text-ink">
            {tooLong.size === 1
              ? `The name in ${rowsWords([...tooLong].map(numberOf))} is over ${IMPORT_NAME_MAX} characters, so that row is left out. Shorten it in the file to add it.`
              : `The names in ${rowsWords([...tooLong].map(numberOf))} are over ${IMPORT_NAME_MAX} characters, so those rows are left out. Shorten them in the file to add them.`}
          </p>
        )}
        {kindless.length > 0 && (
          <div className="flex items-center justify-between gap-3">
            <span className="t-cap tabular text-ink">
              {tally.noKind === 0
                ? "Every row has a kind now."
                : tally.noKind === 1
                  ? "1 row has no kind this app knows, so it is left out until you pick one."
                  : `${tally.noKind} rows have no kind this app knows, so they are left out until you pick one.`}
            </span>
            <span className="w-40 shrink-0">
              <KindPick
                label="Kind for every row without one"
                none="Kind for all"
                value={kinds.all}
                onPick={(all) => setKinds((was) => ({ ...was, all }))}
              />
            </span>
          </div>
        )}
        {desktop ? (
          <div className="min-h-0 overflow-auto">
            <table
              aria-label={`Preview of ${loaded.fileName}`}
              className="w-full table-fixed border-separate border-spacing-x-1.5 border-spacing-y-0"
            >
              <colgroup>
                {map.map((field, column) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
                  <col key={column} className={WIDTH[field]} />
                ))}
                <col className={kindless.length > 0 ? "w-38" : "w-30"} />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-surface-1">
                <tr>
                  {map.map((field, column) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
                    <th key={column} scope="col" className="p-0 font-normal">
                      <ColumnMenu
                        column={column}
                        header={loaded.sheet.headers[column] ?? ""}
                        field={field}
                        onPick={(next) => pickField(column, next)}
                      />
                    </th>
                  ))}
                  <th
                    scope="col"
                    className="t-head h-10 pl-2.5 text-left font-medium text-ink-2"
                  >
                    Status
                  </th>
                </tr>
                <tr>
                  {loaded.sheet.headers.map((header, column) => (
                    <td
                      // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
                      key={column}
                      className="t-cap truncate py-2 pl-2.5 text-ink-3"
                    >
                      {header}
                    </td>
                  ))}
                  <td />
                </tr>
              </thead>
              <tbody>
                {shown.map(({ cells, rowIndex, said }) => (
                  <tr key={rowIndex}>
                    {cells.map((cell, column) => {
                      const lands =
                        map[column] === "bottles"
                          ? landsAs(rowIndex)
                          : map[column] === "year"
                            ? yearAs(rowIndex)
                            : null;
                      return (
                        <td
                          // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
                          key={column}
                          className={cn(
                            "t-body h-11 truncate border-edge border-t pl-2.5 text-ink",
                            (map[column] === "year" ||
                              map[column] === "bottles") &&
                              "tabular",
                            map[column] === "skip" && "text-ink-3",
                          )}
                        >
                          {cell === "" ? "–" : cell}
                          {lands !== null && (
                            <span className="t-cap block whitespace-normal text-ink-2">
                              {lands}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="h-11 border-edge border-t py-1.5 pl-2.5">
                      <StatusWords said={said} />
                      {kindPick(rowIndex)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <>
            <ul aria-label="Columns" className="flex flex-col gap-2">
              {map.map((field, column) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
                <li key={column} className="flex items-center gap-3">
                  <span className="t-body line-clamp-2 min-w-0 flex-1 text-ink-2">
                    {loaded.sheet.headers[column] || `Column ${column + 1}`}
                  </span>
                  <span className="min-w-0 flex-1">
                    <ColumnMenu
                      column={column}
                      header={loaded.sheet.headers[column] ?? ""}
                      field={field}
                      onPick={(next) => pickField(column, next)}
                    />
                  </span>
                </li>
              ))}
            </ul>
            <ul aria-label={`Preview of ${loaded.fileName}`}>
              {shown.map(({ cells, rowIndex, said }) => {
                const cellOf = (field: Field) =>
                  cells[map.indexOf(field)]?.trim() ?? "";
                const bottles = cellOf("bottles");
                const lands = landsAs(rowIndex);
                const count = byRow.get(rowIndex)?.quantity ?? 1;
                const facts = [
                  cellOf("maker"),
                  yearAs(rowIndex) === null
                    ? cellOf("year")
                    : `“${cellOf("year")}” year`,
                  yearAs(rowIndex),
                  cellOf("kind"),
                  lands !== null
                    ? `“${bottles}” ${typeWords(kindOf(rowIndex)).containers}`
                    : containerCountLabel(kindOf(rowIndex), count),
                  lands,
                ].filter((fact) => fact !== null && fact !== "");
                return (
                  <li
                    key={rowIndex}
                    className="flex min-h-14 items-center gap-3 border-edge border-t py-2"
                  >
                    <span className="flex min-w-0 grow flex-col">
                      <span
                        className={cn(
                          "t-body wrap-break-word text-ink",
                          tooLong.has(rowIndex) && "line-clamp-2",
                        )}
                      >
                        {cellOf("name") || `Row ${numberOf(rowIndex)}`}
                      </span>
                      <span className="t-cap tabular wrap-break-word text-ink-2">
                        {facts.join(" · ")}
                      </span>
                    </span>
                    <span className="flex max-w-40 shrink-0 flex-col gap-1">
                      <StatusWords said={said} />
                      {kindPick(rowIndex)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      {renderFooter(
        {
          plan,
          waiting: matches === null,
          why: !map.includes("name")
            ? "Pick which column is the name"
            : plan.rows.length === 0 && plan.noKind > 0
              ? "Pick a kind for these rows"
              : null,
          noName: skipped,
          tooLong: [...tooLong].map(numberOf),
          signedOut: unread?.message === SIGNED_OUT_MESSAGE,
        },
        plan.drafts === 0 ? null : (
          <span className="t-cap tabular text-ink-2">
            {goesToFinish(plan.drafts)}
          </span>
        ),
      )}
    </>
  );
}

/** A row's status; the lowest rank is listed first. */
type Status = {
  words: readonly string[];
  ok: boolean;
  rank: number;
  /** Absent for a row that isn't counted: no name, or no answer yet. */
  counts?: Counted;
};

/** A native select of the six kinds; "" leaves the row out. */
function KindPick({
  label,
  none = "Pick a kind",
  value,
  onPick,
}: {
  label: string;
  none?: string;
  value: ApiItemType | null;
  onPick: (kind: ApiItemType | null) => void;
}) {
  return (
    <span className="relative block">
      <select
        aria-label={label}
        value={value ?? ""}
        onChange={(event) => {
          const { value: next } = event.target;
          onPick(ITEM_TYPES.find((type) => type === next) ?? null);
        }}
        className="t-body h-11 w-full min-w-0 appearance-none rounded-md border border-edge-2 bg-transparent pr-8 pl-2.5 text-ink outline-none focus:border-act-ink focus:ring-1 focus:ring-act-ink"
      >
        <option value="">{none}</option>
        {ITEM_TYPES.map((type) => (
          <option key={type} value={type}>
            {itemTypeLabel(type)}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-3.5 right-2.5 size-4 text-ink-3"
      />
    </span>
  );
}

function StatusWords({
  said,
  className,
}: {
  said: Status;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "t-cap flex items-center gap-1",
        said.ok ? "text-ink-2" : "font-semibold text-ink",
        className,
      )}
    >
      {said.ok && <Check aria-hidden className="size-3.5" />}
      <span className="flex flex-col">
        {said.words.map((word) => (
          <span key={word}>{word}</span>
        ))}
      </span>
    </span>
  );
}

/** A header's menu: what this column is (the board's six options). */
function ColumnMenu({
  column,
  header,
  field,
  onPick,
}: {
  column: number;
  header: string;
  field: Field;
  onPick: (field: Field) => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Column ${column + 1}, ${header}, is ${FIELD_WORDS[field]}`}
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

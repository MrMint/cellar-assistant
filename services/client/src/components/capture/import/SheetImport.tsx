"use client";

import { type ReactNode, useMemo, useRef, useState } from "react";
import { DropZone } from "@/components/app/DropZone";
import { Check, ChevronDown, Document, ListView } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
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
} from "./parse";
import { goesToFinish, planOf, type RowMatch, tallyOf } from "./plan";

/** A column's width in the map, by what it holds (the board's grid). */
const WIDTH: Readonly<Record<Field, string>> = {
  name: "w-[30%]",
  maker: "w-[18%]",
  year: "w-18",
  kind: "w-[13%]",
  bottles: "w-24",
  skip: "w-[13%]",
};

type Loaded = { fileName: string; sheet: Sheet };

/** "34 match · 5 new · 3 to check". */
export const tallyWords = (tally: Record<"MATCH" | "NEW" | "CHECK", number>) =>
  `${tally.MATCH} match · ${tally.NEW} new · ${tally.CHECK} to check`;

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
  /** A new file or column map: a new import (F-28). */
  onNewImport: () => void;
  renderFooter: (commit: Commit, lead: ReactNode) => ReactNode;
}) {
  const desktop = useMediaQuery(breakpointUp("md"));
  const chooser = useRef<HTMLInputElement | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [map, setMap] = useState<Field[]>([]);

  const rows = useMemo(
    () => (loaded === null ? [] : rowsOf(loaded.sheet, map)),
    [loaded, map],
  );
  const asked = useImportMatches(cellarId, rows);
  const matches = asked.state === "done" ? asked.matches : null;
  const matchError = asked.state === "error" ? asked.message : null;

  const take = async (files: readonly File[]) => {
    const file = files[0];
    if (file === undefined) return;
    const text = await file.text();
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
  const plan = planOf(rows, answered);
  const tally = tallyOf(rows, answered);
  const skipped = loaded.sheet.rows.length - rows.length;
  const byRow = new Map(rows.map((row) => [row.rowIndex, row]));
  const statusOf = (rowIndex: number): Status => {
    const row = byRow.get(rowIndex);
    if (row === undefined) return { words: ["No name"], ok: false, rank: 0 };
    const match = answered.get(rowIndex);
    const said: Status =
      match === undefined
        ? { words: [matches === null ? "Checking" : "–"], ok: false, rank: 2 }
        : match.status === "MATCH"
          ? { words: ["Matches"], ok: true, rank: 3 }
          : match.status === "NEW"
            ? { words: ["New"], ok: false, rank: 2 }
            : { words: ["Which one?"], ok: false, rank: 1 };
    if (!row.checkBottles) return said;
    // CAPTURE-14: a count this couldn't read never passes as "Matches".
    return {
      words: [...(said.rank === 1 ? said.words : []), "Check bottles"],
      ok: false,
      rank: 1,
    };
  };
  // CAPTURE-17: every row, the ones to look at first, else the file's order.
  const shown = loaded.sheet.rows
    .map((cells, rowIndex) => ({ cells, rowIndex, said: statusOf(rowIndex) }))
    .sort((a, b) => a.said.rank - b.said.rank || a.rowIndex - b.rowIndex);
  /** The number a doubtful Bottles cell lands as. */
  const landsAs = (rowIndex: number): string | null => {
    const row = byRow.get(rowIndex);
    return row?.checkBottles ? `Adds ${row.quantity}` : null;
  };
  const pickField = (column: number, next: Field) => {
    if (next === map[column]) return;
    // F-28: a new reading of the file is a new import.
    onNewImport();
    setMap((current) => assignField(current, column, next));
  };

  const notes = [
    plan.drafts > 0 ? goesToFinish(plan.drafts) : null,
    plan.held > 0 && matches !== null
      ? `${plan.held} ${plan.held === 1 ? "needs" : "need"} a Kind column`
      : null,
  ].filter((note) => note !== null);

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
        <div className="t-cap tabular flex items-center justify-between gap-3 text-ink-2">
          <span aria-live="polite">
            {matchError !== null
              ? matchError
              : matches === null
                ? `Checking ${rows.length} rows…`
                : tallyWords(tally)}
            {skipped > 0 && ` · ${skipped} with no name left out`}
          </span>
          <IntoCellar
            cellars={cellars}
            value={cellarId}
            onValueChange={onCellarChange}
          />
        </div>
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
                <col className="w-26" />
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
                        map[column] === "bottles" ? landsAs(rowIndex) : null;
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
                            <span className="t-cap block text-ink-2">
                              {lands}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="h-11 border-edge border-t pl-2.5">
                      <StatusWords said={said} />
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
                  cellOf("year"),
                  cellOf("kind"),
                  lands !== null
                    ? `“${bottles}” bottles`
                    : `${count} ${count === 1 ? "bottle" : "bottles"}`,
                  lands,
                ].filter((fact) => fact !== null && fact !== "");
                return (
                  <li
                    key={rowIndex}
                    className="flex min-h-14 items-center gap-3 border-edge border-t py-2"
                  >
                    <span className="flex min-w-0 grow flex-col">
                      <span className="t-body wrap-break-word text-ink">
                        {cellOf("name") || `Row ${rowIndex + 1}`}
                      </span>
                      <span className="t-cap tabular wrap-break-word text-ink-2">
                        {facts.join(" · ")}
                      </span>
                    </span>
                    <StatusWords said={said} className="shrink-0" />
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
          why: map.includes("name") ? null : "Pick which column is the name",
        },
        notes.length === 0 ? null : (
          <span className="t-cap tabular text-ink-2">{notes.join(" · ")}</span>
        ),
      )}
    </>
  );
}

/** A row's status; the lowest rank is listed first. */
type Status = { words: readonly string[]; ok: boolean; rank: number };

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

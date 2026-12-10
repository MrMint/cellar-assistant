"use client";

import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useClient } from "urql";
import { DropZone } from "@/components/app/DropZone";
import { Check, ChevronDown, ListView } from "@/components/app/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { AddableCellar } from "../CellarPicker";
import { fetchMatches } from "./api";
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
import { MAX_IMPORT_ROWS, parseSheet, SHEET_ACCEPT, type Sheet } from "./parse";
import { planOf, type RowMatch, tallyOf } from "./plan";

/** The board's preview is eight rows. */
export const PREVIEW_ROWS = 8;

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
 * header, an eight-row preview with each row's status, and "Add N to
 * <cellar>". Matches are re-asked when the map or the cellar changes.
 */
export function SheetImport({
  cellars,
  cellarId,
  onCellarChange,
  onNewFile,
  renderFooter,
}: {
  cellars: readonly AddableCellar[];
  cellarId: string | null;
  onCellarChange: (cellarId: string) => void;
  onNewFile: () => void;
  renderFooter: (commit: Commit, lead: ReactNode) => ReactNode;
}) {
  const client = useClient();
  const chooser = useRef<HTMLInputElement | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [map, setMap] = useState<Field[]>([]);
  const [matches, setMatches] = useState<Map<number, RowMatch> | null>(null);
  const [matchError, setMatchError] = useState<string | null>(null);

  const rows = useMemo(
    () => (loaded === null ? [] : rowsOf(loaded.sheet, map)),
    [loaded, map],
  );

  useEffect(() => {
    setMatches(null);
    setMatchError(null);
    if (cellarId === null || rows.length === 0) return;
    let live = true;
    void fetchMatches(client, cellarId, rows).then((outcome) => {
      if (!live) return;
      if (outcome.ok) setMatches(outcome.matches);
      else setMatchError(outcome.message);
    });
    return () => {
      live = false;
    };
  }, [client, cellarId, rows]);

  const take = async (files: readonly File[]) => {
    const file = files[0];
    if (file === undefined) return;
    const text = await file.text();
    const outcome = parseSheet(text, file.name);
    if (!outcome.ok) {
      setProblem(
        outcome.reason === "empty"
          ? `${file.name} has no rows under its header.`
          : `${file.name} isn’t a CSV or TSV file this can read.`,
      );
      return;
    }
    setProblem(null);
    onNewFile();
    setLoaded({ fileName: file.name, sheet: outcome.sheet });
    setMap(guessMap(outcome.sheet.headers));
  };

  const picker = (
    <input
      ref={chooser}
      type="file"
      accept={SHEET_ACCEPT.join(",")}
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
      <div className="flex flex-col gap-3 px-6 pt-4 pb-6">
        {picker}
        <DropZone
          accept={SHEET_ACCEPT}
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
  const preview = loaded.sheet.rows.slice(0, PREVIEW_ROWS);
  const status = (rowIndex: number): { word: string; ok: boolean } => {
    if (!map.includes("name")) return { word: "No name", ok: false };
    const match = answered.get(rowIndex);
    if (match === undefined) {
      return {
        word: rows.some((row) => row.rowIndex === rowIndex)
          ? matches === null
            ? "Checking"
            : "–"
          : "No name",
        ok: false,
      };
    }
    if (match.status === "MATCH") return { word: "Matches", ok: true };
    return { word: match.status === "NEW" ? "New" : "Which one?", ok: false };
  };

  const notes = [
    plan.drafts > 0 ? `${plan.drafts} go to To finish` : null,
    plan.held > 0 && matches !== null
      ? `${plan.held} need a Kind column`
      : null,
  ].filter((note) => note !== null);

  return (
    <>
      <div className="flex min-h-0 flex-col gap-3 px-6 pt-4 pb-5">
        {picker}
        <div className="flex items-center gap-3 rounded-lg bg-raised py-2.5 pr-2 pl-3.5">
          <ListView aria-hidden className="size-6 shrink-0 text-ink-2" />
          <span className="flex min-w-0 grow flex-col">
            <span className="t-head line-clamp-1 text-ink">
              {loaded.fileName}
            </span>
            <span className="t-cap tabular text-ink-2">
              {loaded.sheet.rows.length} rows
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
            <thead>
              <tr>
                {map.map((field, column) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a column's place is its identity.
                  <th key={column} scope="col" className="p-0 font-normal">
                    <ColumnMenu
                      column={column}
                      header={loaded.sheet.headers[column] ?? ""}
                      field={field}
                      onPick={(next) =>
                        setMap((current) => assignField(current, column, next))
                      }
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
              {preview.map((cells, rowIndex) => {
                const said = status(rowIndex);
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a preview row's place in the file is its identity.
                  <tr key={rowIndex}>
                    {cells.map((cell, column) => (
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
                      </td>
                    ))}
                    <td
                      className={cn(
                        "t-cap h-11 border-edge border-t pl-2.5",
                        said.ok ? "text-ink-2" : "font-semibold text-ink",
                      )}
                    >
                      <span className="flex items-center gap-1">
                        {said.ok && <Check aria-hidden className="size-3.5" />}
                        {said.word}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
            "t-head flex h-10 w-full items-center justify-between gap-1 rounded-md border border-edge-2 pr-2 pl-2.5 font-semibold text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:border-ink data-[state=open]:ring-1 data-[state=open]:ring-ink data-[state=open]:ring-inset",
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

"use client";

import { useSearchParams } from "next/navigation";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Add, Check, ChevronDown } from "@/components/app/icons";
import { Kbd } from "@/components/app/overlays/Kbd";
import { TypeGlyph } from "@/components/app/TypeChip";
import {
  type ApiItemType,
  ITEM_TYPES,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useImportMatches } from "./api";
import { bottlesOf, type ImportRow, yearOf } from "./columns";
import type { Commit } from "./ImportScreen";
import {
  type Candidate,
  outcomeOf,
  planOf,
  type RowChoice,
  type RowMatch,
} from "./plan";

/** One typed row, as the cells hold it. */
export type TypedRow = {
  key: number;
  name: string;
  kind: ApiItemType | null;
  year: string;
  qty: string;
  choice?: RowChoice;
  /** The match picked for `choice`, for its line under the name. */
  picked?: Candidate;
};

const blankRow = (key: number): TypedRow => ({
  key,
  name: "",
  kind: null,
  year: "",
  qty: "1",
});

/** The table always ends on one empty row to type into. */
export const withTrailingBlank = (
  rows: readonly TypedRow[],
  nextKey: () => number,
): TypedRow[] => {
  const last = rows[rows.length - 1];
  return last === undefined || last.name.trim() !== ""
    ? [...rows, blankRow(nextKey())]
    : [...rows];
};

/** The typed rows as the import reads them; a row with no name is not one. */
export const importRowsOf = (rows: readonly TypedRow[]): ImportRow[] =>
  rows.flatMap((row, rowIndex) =>
    row.name.trim() === ""
      ? []
      : [
          {
            rowIndex,
            name: row.name.trim(),
            maker: "",
            itemType: row.kind,
            vintage: yearOf(row.year),
            quantity: bottlesOf(row.qty),
          },
        ],
  );

/** A candidate's meta line: "2023 · White wine". */
const candidateMeta = (candidate: Candidate) =>
  [
    candidate.vintage === null ? null : String(candidate.vintage),
    itemTypeLabel(candidate.itemType),
  ]
    .filter((part) => part !== null)
    .join(" · ");

const DEBOUNCE_MS = 250;

/** What a row asked the catalogue: an answer is only its row's while this holds. */
const askKey = (row: ImportRow) => `${row.name}|${row.itemType}|${row.vintage}`;

const cellClass =
  "h-11 w-full min-w-0 rounded-md border border-edge-2 bg-transparent px-2.5 text-ink outline-none placeholder:text-ink-3 focus:border-act-ink focus:ring-1 focus:ring-act-ink";

/**
 * DSA-55 · Add-desktop's type table state: Name, Kind, Year, Bottles. Each name is
 * matched against the catalogue as it is typed (a combobox of at most three
 * matches and "Add as new"); Tab moves across cells and Return to the next
 * row. A matched row adds straight away; an unmatched one goes to To finish.
 */
export function TypeTable({
  cellarId,
  renderFooter,
  name,
}: {
  cellarId: string | null;
  renderFooter: (commit: Commit, lead: ReactNode) => ReactNode;
  /** The carried name, when the screen is a dialog over a page (F-205). */
  name?: string;
}) {
  const keys = useRef(1);
  const nextKey = () => {
    keys.current += 1;
    return keys.current;
  };
  // F-131: search's "Add it" carries the name it looked for (`?name=`).
  const param = useSearchParams()?.get("name");
  const carriedName = (name ?? param ?? "").trim();
  const [rows, setRows] = useState<TypedRow[]>(() =>
    carriedName === ""
      ? [blankRow(0)]
      : [{ ...blankRow(0), name: carriedName }, blankRow(1)],
  );
  const [matches, setMatches] = useState<Map<number, RowMatch>>(new Map());
  const [asked, setAsked] = useState<Map<number, string>>(new Map());
  const [sent, setSent] = useState<ImportRow[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  // The highlighted option; -1 is none, so Return takes only a match the
  // person moved to (F-23).
  const [hi, setHi] = useState(-1);
  // One Escape with typed rows only warns; the next one leaves (F-24).
  const [armed, setArmed] = useState(false);
  const names = useRef<(HTMLInputElement | null)[]>([]);
  const focusRow = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const importRows = useMemo(() => importRowsOf(rows), [rows]);

  // Ask the catalogue once typing pauses. The bottle count is not part of
  // the question, so changing it asks nothing.
  useEffect(() => {
    const timer = setTimeout(
      () => setSent(importRows.map((row) => ({ ...row, quantity: 1 }))),
      DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [importRows]);
  const answer = useImportMatches(cellarId, sent);
  // Keep the last answers while a new question is out, so match lines
  // don't blink as the next row is typed.
  useEffect(() => {
    if (answer.state !== "done") return;
    setMatches(answer.matches);
    setAsked(new Map(sent.map((row) => [row.rowIndex, askKey(row)])));
  }, [answer, sent]);

  useEffect(() => {
    if (focusRow.current === null) return;
    names.current[focusRow.current]?.focus();
    focusRow.current = null;
  });

  const answered = (row: ImportRow) =>
    asked.get(row.rowIndex) === askKey(row)
      ? matches.get(row.rowIndex)
      : undefined;
  const current = new Map(
    importRows.flatMap((row) => {
      const match = answered(row);
      return match === undefined ? [] : [[row.rowIndex, match] as const];
    }),
  );
  const choices = new Map(
    rows.flatMap((row, index) =>
      row.choice === undefined ? [] : [[index, row.choice] as const],
    ),
  );
  const plan = planOf(importRows, current, choices);
  const needsKind = importRows.find(
    (row) =>
      outcomeOf(row, current.get(row.rowIndex), choices.get(row.rowIndex))
        .kind === "hold" &&
      (current.has(row.rowIndex) || choices.has(row.rowIndex)),
  );
  const waiting = importRows.some(
    (row) => !current.has(row.rowIndex) && !choices.has(row.rowIndex),
  );

  const edit = (index: number, patch: Partial<TypedRow>) =>
    setRows((list) =>
      withTrailingBlank(
        list.map((row, i) => (i === index ? { ...row, ...patch } : row)),
        nextKey,
      ),
    );

  const nextRow = (index: number) => {
    focusRow.current = index + 1;
    setOpen(null);
    setHi(-1);
    setRows((list) => withTrailingBlank(list, nextKey));
  };

  // Only the answer to the name as it is typed now: an older answer is
  // another name's matches (F-23).
  const optionsFor = (index: number): Option[] => {
    const row = rows[index];
    const match = current.get(index);
    if (row === undefined || row.name.trim() === "" || match === undefined)
      return [];
    const picks: Option[] = (match?.candidates ?? []).map((candidate) => ({
      kind: "item",
      candidate,
    }));
    return [...picks, { kind: "new", name: row.name.trim() }];
  };

  const pick = (index: number, option: Option) => {
    if (option.kind === "item") {
      edit(index, {
        choice: {
          kind: "item",
          itemId: option.candidate.itemId,
          itemType: option.candidate.itemType,
        },
        kind: option.candidate.itemType,
        picked: option.candidate,
      });
    } else {
      edit(index, { choice: { kind: "new" } });
    }
    setOpen(null);
    setHi(-1);
  };

  const onNameKey = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    const options = open === index ? optionsFor(index) : [];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (open !== index) {
        const all = optionsFor(index);
        setOpen(index);
        setHi(step === 1 ? 0 : all.length - 1);
        return;
      }
      const count = Math.max(1, options.length);
      setHi((at) =>
        at < 0 ? (step === 1 ? 0 : count - 1) : (at + step + count) % count,
      );
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = hi < 0 ? undefined : options[hi];
      // Return takes the match the person highlighted, if any, then goes on
      // to the next row. An unhighlighted row keeps what the catalogue said.
      if (open === index && option !== undefined) pick(index, option);
      nextRow(index);
    } else if (event.key === "Escape" && open === index) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(null);
    }
  };

  const onCellKey = (index: number, event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      nextRow(index);
    }
  };

  // F-26: rows the import holds back for want of a kind are counted too.
  const kindless = importRows.filter(
    (row) =>
      (current.has(row.rowIndex) || choices.has(row.rowIndex)) &&
      outcomeOf(row, current.get(row.rowIndex), choices.get(row.rowIndex))
        .kind === "hold",
  ).length;

  // F-24: the dialog leaves on Escape, and leaving drops every typed row.
  // With rows typed, the first Escape only says so; the next one leaves.
  // The dialog listens on the document's capture phase and stands down for
  // an Escape already prevented, so this listens on the window's, ahead of it.
  const listOpen =
    open !== null && rows[open] !== undefined && optionsFor(open).length > 0;
  const escapeState = useRef({ typed: 0, listOpen: false, armed: false });
  escapeState.current = { typed: importRows.length, listOpen, armed };
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const state = escapeState.current;
      if (event.key !== "Escape") {
        if (state.armed) setArmed(false);
        return;
      }
      const scope =
        rootRef.current?.closest('[role="dialog"]') ?? rootRef.current;
      if (!(event.target instanceof Node) || !scope?.contains(event.target))
        return;
      if (state.listOpen || state.typed === 0 || state.armed) return;
      event.preventDefault();
      setArmed(true);
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () =>
      window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  const typedCount = importRows.length;
  const lead = (
    <span className="t-cap flex items-center gap-2 text-ink-2">
      <span role="status" className={cn(!armed && "sr-only")}>
        {armed
          ? `Escape again discards ${typedCount} ${typedCount === 1 ? "row" : "rows"}`
          : ""}
      </span>
      {/* F-237: a phone has no Tab or Return keys to hint at, and the hints
          crushed the footer at 390. */}
      {!armed && (
        <span
          data-slot="type-keys"
          className="flex items-center gap-2 max-sm:hidden"
        >
          <Kbd keys="Tab" />
          next cell
          <Kbd keys="↵" className="ml-2" />
          next row
        </span>
      )}
      {plan.drafts > 0 && (
        <span className="tabular whitespace-nowrap sm:ml-3">
          {plan.drafts} go to To finish
        </span>
      )}
      {kindless > 0 && (
        <span className="tabular whitespace-nowrap sm:ml-3">
          {kindless} {kindless === 1 ? "needs" : "need"} a kind
        </span>
      )}
    </span>
  );

  return (
    <>
      <div
        ref={rootRef}
        className="flex min-h-0 flex-col overflow-y-auto px-6 pt-4 pb-5 max-sm:px-4"
      >
        {/* F-237: from sm a fixed table; on a phone each entry stacks, its
            Name (and the line under it) across the row, then Kind, Year
            and Bottles side by side, so nothing crushes at 390. */}
        <table
          aria-label="Type it"
          className="w-full table-fixed border-separate border-spacing-x-2 border-spacing-y-1 max-sm:block"
        >
          <colgroup className="max-sm:hidden">
            <col className="w-7" />
            <col />
            <col className="w-32" />
            <col className="w-22" />
            <col className="w-22" />
          </colgroup>
          <thead className="max-sm:sr-only">
            <tr>
              <th scope="col">
                <span className="sr-only">Row</span>
              </th>
              {["Name", "Kind", "Year", "Bottles"].map((word) => (
                <th
                  key={word}
                  scope="col"
                  className="t-cap px-0.5 text-left font-semibold text-ink-2"
                >
                  {word}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-3">
            {rows.map((row, index) => {
              const match = answered(
                importRows.find((r) => r.rowIndex === index) ?? {
                  rowIndex: -1,
                  name: "",
                  maker: "",
                  itemType: null,
                  vintage: null,
                  quantity: 1,
                },
              );
              const options = open === index ? optionsFor(index) : [];
              const chosen =
                row.choice?.kind === "item" ? (row.picked ?? null) : null;
              const auto =
                row.choice === undefined && match?.status === "MATCH"
                  ? (match.candidates[0] ?? null)
                  : null;
              const line = chosen ?? auto;
              const listId = `typed-matches-${row.key}`;
              const lineId = `${listId}-line`;
              // F-26: a row the catalogue answered but nobody chose for
              // says what happens to it.
              const typed = importRows.find((r) => r.rowIndex === index);
              const unsure =
                row.choice === undefined &&
                typed !== undefined &&
                match !== undefined &&
                match.status !== "MATCH"
                  ? match.status === "NEW"
                    ? "No match"
                    : "Not sure"
                  : null;
              const says =
                row.choice?.kind === "new"
                  ? "New · goes to To finish"
                  : unsure !== null && typed !== undefined
                    ? outcomeOf(typed, match).kind === "draft"
                      ? `${unsure} · goes to To finish`
                      : unsure
                    : null;
              const described = line !== null || says !== null;
              const n = index + 1;
              const rowNeedsKind = needsKind?.rowIndex === index;
              return (
                <tr
                  key={row.key}
                  className="align-top max-sm:grid max-sm:grid-cols-[1.75rem_minmax(0,1fr)_4.5rem_4.5rem] max-sm:gap-x-2 max-sm:gap-y-1"
                >
                  <th
                    scope="row"
                    className="t-cap tabular h-11 text-right font-normal text-ink-3 max-sm:row-span-2 max-sm:pt-3.5 max-sm:leading-none"
                  >
                    {n}
                  </th>
                  <td className="relative max-sm:col-span-3">
                    <Popover
                      open={open === index && options.length > 0}
                      onOpenChange={(next) => {
                        if (!next) setOpen((at) => (at === index ? null : at));
                      }}
                    >
                      <PopoverAnchor asChild>
                        <input
                          ref={(el) => {
                            names.current[index] = el;
                          }}
                          role="combobox"
                          // F-253: Type it opens on the first Name cell, so
                          // typing straight away fills it (desktop only: a
                          // phone sheet never focuses a text field).
                          data-opening-focus={index === 0 ? "" : undefined}
                          aria-label={`Name, row ${n}`}
                          aria-expanded={open === index && options.length > 0}
                          aria-controls={listId}
                          aria-autocomplete="list"
                          aria-describedby={described ? lineId : undefined}
                          aria-activedescendant={
                            open === index && options.length > 0 && hi >= 0
                              ? `${listId}-${hi}`
                              : undefined
                          }
                          placeholder={
                            index === rows.length - 1 ? "Name" : undefined
                          }
                          value={row.name}
                          onChange={(event) => {
                            edit(index, {
                              name: event.target.value,
                              choice: undefined,
                            });
                            setOpen(index);
                            setHi(-1);
                          }}
                          onFocus={() => {
                            if (row.name.trim() !== "" && line === null) {
                              setOpen(index);
                              setHi(-1);
                            }
                          }}
                          onBlur={() =>
                            setOpen((at) => (at === index ? null : at))
                          }
                          onKeyDown={(event) => onNameKey(index, event)}
                          className={cellClass}
                        />
                      </PopoverAnchor>
                      {/* F-25: the line hugs its own cell and keeps clear of
                          the next row, so it never reads as that row's label. */}
                      {line !== null && (
                        <span
                          id={lineId}
                          className="t-cap mt-0.5 mb-2 flex items-center gap-1 text-ink-2"
                        >
                          <Check aria-hidden className="size-3.5 shrink-0" />
                          <span className="line-clamp-1">
                            {line.name} · {candidateMeta(line)}
                          </span>
                        </span>
                      )}
                      {line === null && says !== null && (
                        <span
                          id={lineId}
                          className="t-cap mt-0.5 mb-2 block text-ink-2"
                        >
                          {says}
                        </span>
                      )}
                      <PopoverContent
                        align="start"
                        className="w-105 p-1.5 max-sm:w-(--radix-popover-trigger-width)"
                        // Focus stays in the name cell: the list follows it.
                        onOpenAutoFocus={(event) => event.preventDefault()}
                        onCloseAutoFocus={(event) => event.preventDefault()}
                        onInteractOutside={(event) => {
                          if (event.target === names.current[index])
                            event.preventDefault();
                        }}
                      >
                        <div
                          id={listId}
                          role="listbox"
                          aria-label={`Matches for ${row.name.trim()}`}
                          className="flex flex-col"
                        >
                          {options.map((option, at) => (
                            <div
                              key={
                                option.kind === "item"
                                  ? option.candidate.itemId
                                  : "new"
                              }
                              id={`${listId}-${at}`}
                              role="option"
                              aria-selected={at === hi}
                              tabIndex={-1}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => pick(index, option)}
                              onKeyDown={() => {}}
                              className={cn(
                                "flex min-h-13 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5",
                                at === hi && "bg-raised",
                              )}
                            >
                              <span className="flex size-10 shrink-0 items-center justify-center">
                                {option.kind === "item" ? (
                                  <TypeGlyph
                                    type={option.candidate.itemType}
                                    className="size-5"
                                  />
                                ) : (
                                  <Add
                                    aria-hidden
                                    className="size-5 text-ink-2"
                                  />
                                )}
                              </span>
                              <span className="flex min-w-0 flex-col">
                                <span className="t-body line-clamp-1 text-ink">
                                  {option.kind === "item"
                                    ? option.candidate.name
                                    : `Add “${option.name}” as new`}
                                </span>
                                <span className="t-cap line-clamp-1 text-ink-2">
                                  {option.kind === "item"
                                    ? candidateMeta(option.candidate)
                                    : "You pick the kind"}
                                </span>
                              </span>
                            </div>
                          ))}
                        </div>
                      </PopoverContent>
                    </Popover>
                  </td>
                  <td className="relative max-sm:col-start-2">
                    <select
                      aria-label={`Kind, row ${n}`}
                      aria-invalid={rowNeedsKind || undefined}
                      value={row.kind ?? ""}
                      onChange={(event) =>
                        edit(index, {
                          kind:
                            event.target.value === ""
                              ? null
                              : (event.target.value as ApiItemType),
                        })
                      }
                      onKeyDown={(event) => onCellKey(index, event)}
                      className={cn(
                        cellClass,
                        "appearance-none pr-8",
                        row.kind === null && "text-ink-3",
                      )}
                    >
                      <option value="">Kind</option>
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
                    {rowNeedsKind && (
                      <span className="t-cap mt-0.5 mb-2 block text-ink">
                        Pick a kind
                      </span>
                    )}
                  </td>
                  <td>
                    <input
                      aria-label={`Year, row ${n}`}
                      inputMode="numeric"
                      maxLength={4}
                      placeholder={index === rows.length - 1 ? "Year" : "–"}
                      value={row.year}
                      onChange={(event) =>
                        edit(index, { year: event.target.value })
                      }
                      onKeyDown={(event) => onCellKey(index, event)}
                      className={cn(cellClass, "tabular")}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Bottles, row ${n}`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={99}
                      value={row.qty}
                      onChange={(event) =>
                        edit(index, { qty: event.target.value })
                      }
                      onKeyDown={(event) => onCellKey(index, event)}
                      className={cn(cellClass, "tabular")}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {renderFooter(
        {
          plan,
          waiting,
          why:
            needsKind === undefined
              ? null
              : `Pick a kind for row ${needsKind.rowIndex + 1}`,
        },
        lead,
      )}
    </>
  );
}

type Option =
  | { kind: "item"; candidate: Candidate }
  | { kind: "new"; name: string };

"use client";

import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useClient } from "urql";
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
import { fetchMatches } from "./api";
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

const cellClass =
  "h-11 w-full min-w-0 rounded-md border border-edge-2 bg-transparent px-2.5 text-ink outline-none placeholder:text-ink-3 focus:border-act-ink focus:ring-1 focus:ring-act-ink";

/**
 * DSA-55 · Add-desktop `type-table`: Name, Kind, Year, Bottles. Each name is
 * matched against the catalogue as it is typed (a combobox of at most three
 * matches and "Add as new"); Tab moves across cells and Return to the next
 * row. A matched row adds straight away; an unmatched one goes to To finish.
 */
export function TypeTable({
  cellarId,
  renderFooter,
}: {
  cellarId: string | null;
  renderFooter: (commit: Commit, lead: ReactNode) => ReactNode;
}) {
  const client = useClient();
  const keys = useRef(0);
  const nextKey = () => {
    keys.current += 1;
    return keys.current;
  };
  const [rows, setRows] = useState<TypedRow[]>(() => [blankRow(0)]);
  const [matches, setMatches] = useState<Map<number, RowMatch>>(new Map());
  const [asked, setAsked] = useState<Map<number, string>>(new Map());
  const [open, setOpen] = useState<number | null>(null);
  const [hi, setHi] = useState(0);
  const names = useRef<(HTMLInputElement | null)[]>([]);
  const focusRow = useRef<number | null>(null);

  const importRows = useMemo(() => importRowsOf(rows), [rows]);

  // Ask the catalogue about each row whose name, kind or year changed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: asked is read, not a trigger.
  useEffect(() => {
    if (cellarId === null) return;
    const stale = importRows.filter(
      (row) =>
        asked.get(row.rowIndex) !==
        `${row.name}|${row.itemType}|${row.vintage}`,
    );
    if (stale.length === 0) return;
    let live = true;
    const timer = setTimeout(() => {
      void fetchMatches(client, cellarId, stale).then((outcome) => {
        if (!live || !outcome.ok) return;
        setMatches((current) => {
          const next = new Map(current);
          outcome.matches.forEach((match, rowIndex) => {
            next.set(rowIndex, match);
          });
          return next;
        });
        setAsked((current) => {
          const next = new Map(current);
          for (const row of stale)
            next.set(
              row.rowIndex,
              `${row.name}|${row.itemType}|${row.vintage}`,
            );
          return next;
        });
      });
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [importRows, cellarId, client]);

  useEffect(() => {
    if (focusRow.current === null) return;
    names.current[focusRow.current]?.focus();
    focusRow.current = null;
  });

  const answered = (row: ImportRow) =>
    asked.get(row.rowIndex) === `${row.name}|${row.itemType}|${row.vintage}`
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
    setRows((list) => withTrailingBlank(list, nextKey));
  };

  const optionsFor = (index: number): Option[] => {
    const row = rows[index];
    const match = matches.get(index);
    if (row === undefined || row.name.trim() === "") return [];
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
  };

  const onNameKey = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    const options = open === index ? optionsFor(index) : [];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (open !== index) {
        setOpen(index);
        setHi(0);
        return;
      }
      const step = event.key === "ArrowDown" ? 1 : -1;
      setHi((at) => (at + step + options.length) % Math.max(1, options.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = options[hi];
      // Return takes the highlighted match, then goes on to the next row.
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

  const lead = (
    <span className="t-cap flex items-center gap-2 text-ink-2">
      <Kbd keys="Tab" />
      next cell
      <Kbd keys="↵" className="ml-2" />
      next row
      {plan.drafts > 0 && (
        <span className="ml-3 tabular">{plan.drafts} go to To finish</span>
      )}
    </span>
  );

  return (
    <>
      <div className="flex min-h-0 flex-col overflow-y-auto px-6 pt-4 pb-5">
        <table
          aria-label="Type it"
          className="w-full table-fixed border-separate border-spacing-x-2 border-spacing-y-1"
        >
          <colgroup>
            <col className="w-7" />
            <col />
            <col className="w-32" />
            <col className="w-22" />
            <col className="w-22" />
          </colgroup>
          <thead>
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
          <tbody>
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
              const listId = `type-table-matches-${row.key}`;
              const n = index + 1;
              const rowNeedsKind = needsKind?.rowIndex === index;
              return (
                <tr key={row.key} className="align-top">
                  <th
                    scope="row"
                    className="t-cap tabular h-11 text-right font-normal text-ink-3"
                  >
                    {n}
                  </th>
                  <td className="relative">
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
                          aria-label={`Name, row ${n}`}
                          aria-expanded={open === index && options.length > 0}
                          aria-controls={listId}
                          aria-autocomplete="list"
                          aria-activedescendant={
                            open === index && options.length > 0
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
                            setHi(0);
                          }}
                          onFocus={() => {
                            if (row.name.trim() !== "" && line === null) {
                              setOpen(index);
                              setHi(0);
                            }
                          }}
                          onBlur={() =>
                            setOpen((at) => (at === index ? null : at))
                          }
                          onKeyDown={(event) => onNameKey(index, event)}
                          className={cellClass}
                        />
                      </PopoverAnchor>
                      {line !== null && (
                        <span className="t-cap mt-1 flex items-center gap-1 text-ink-2">
                          <Check aria-hidden className="size-3.5 shrink-0" />
                          <span className="line-clamp-1">
                            {line.name} · {candidateMeta(line)}
                          </span>
                        </span>
                      )}
                      {row.choice?.kind === "new" && (
                        <span className="t-cap mt-1 block text-ink-2">
                          New · goes to To finish
                        </span>
                      )}
                      <PopoverContent
                        align="start"
                        className="w-105 p-1.5"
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
                  <td className="relative">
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
                      <span className="t-cap mt-1 block text-ink">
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

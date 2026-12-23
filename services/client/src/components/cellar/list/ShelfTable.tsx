"use client";

import Image from "next/image";
import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useMutation, useQuery } from "urql";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { usePhoto } from "@/components/app/parts/Photo";
import { formatKitScore, StarGlyph, Stars } from "@/components/app/parts/Stars";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { removeMyRating } from "@/components/item/parts/item-writes";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import {
  AddItemReviewMutation,
  DeleteItemReviewMutation,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import { ShelfHrefContext, ShelfVisitorContext } from "./ListTile";
import {
  type Arrangement,
  drinkByLine,
  dueLabel,
  hasDrinkBy,
  hasLocations,
  type ListBottle,
  type ListSection,
  locationLabel,
  locationsOf,
  spokenOf,
} from "./model";
import { CellarListMyReviewQuery, type ListOverlay } from "./rate";

/**
 * The shelf as a table (Cellars-desktop `table`, `table-edit`; DSA-83):
 * Name (thumb, name, style), Kind, Vintage, Maker, Rating, Left, Drink by
 * and Location (your own shelf, when a bottle has one), Added, the full
 * content width; as that narrows columns go, never the name (DESK-6). Each column head is a sort button and the sorted one
 * carries `aria-sort`. On your own shelf the Rating cell edits in place
 * (FR-9: half stars 0.5–5): Enter or a click opens a five-star editor, ←/→
 * move half a star, Backspace clears (F-72), Enter saves, Esc cancels. A row's name is the page link
 * over the row; a plain click opens the 440 pane instead, as a tile does.
 */

export type TableColumn =
  | "name"
  | "cellar"
  | "kind"
  | "vintage"
  | "maker"
  | "rating"
  | "left"
  | "drink"
  | "location"
  | "added";
export type TableSort = { column: TableColumn; direction: "asc" | "desc" };

/** Each column's head and its set width; the name takes what is left. */
const COLUMNS: readonly {
  column: TableColumn;
  label: string;
  width: number;
}[] = [
  { column: "name", label: "Name", width: 200 },
  { column: "cellar", label: "Cellar", width: 160 },
  { column: "kind", label: "Kind", width: 96 },
  { column: "vintage", label: "Vintage", width: 96 },
  { column: "maker", label: "Maker", width: 180 },
  { column: "rating", label: "Rating", width: 168 },
  { column: "left", label: "Left", width: 144 },
  { column: "drink", label: "Drink by", width: 112 },
  { column: "location", label: "Location", width: 128 },
  { column: "added", label: "Added", width: 96 },
];

/** DESK-6: what goes first as the table narrows. Name and Rating stay. */
const DROP_ORDER: readonly TableColumn[] = [
  "added",
  "maker",
  "vintage",
  "kind",
  "location",
  "drink",
  "left",
  "cellar",
];

/**
 * What the name wants before the four lesser columns are worth their room:
 * its thumb and about twenty letters. The rest go only to keep its 200.
 */
const NAME_ROOM = 280;
const LESSER = 4;

/** The checkbox's column and the chevron's. */
const TICK_WIDTH = 56;
const OPEN_WIDTH = 40;

/**
 * The columns a table `width` px wide has room for, with the name at 200 or
 * more (280 while a lesser one could go); all of them before it is measured. `without` has nothing to show.
 */
export const columnsThatFit = (
  width: number | null,
  without: readonly TableColumn[] = [],
): TableColumn[] => {
  const shown = COLUMNS.filter(({ column }) => !without.includes(column));
  const dropped = new Set<TableColumn>();
  if (width !== null && width > 0) {
    let over =
      shown.reduce((sum, c) => sum + c.width, TICK_WIDTH + OPEN_WIDTH) - width;
    const wanted = NAME_ROOM - COLUMNS[0].width;
    for (const [at, column] of DROP_ORDER.entries()) {
      if (over + (at < LESSER ? wanted : 0) <= 0) break;
      const found = shown.find((c) => c.column === column);
      if (found === undefined) continue;
      dropped.add(column);
      over -= found.width;
    }
  }
  return shown.map((c) => c.column).filter((column) => !dropped.has(column));
};

/** A column's first direction: the newest, best and fullest lead. */
const FIRST: Record<TableColumn, TableSort["direction"]> = {
  name: "asc",
  cellar: "asc",
  kind: "asc",
  vintage: "desc",
  maker: "asc",
  rating: "desc",
  left: "asc",
  drink: "asc",
  location: "asc",
  added: "desc",
};

/** The table's sort an arrangement implies; null keeps the shelf's order. */
export const tableSortOf = (arrangement: Arrangement): TableSort | null => {
  switch (arrangement) {
    case "newest":
      return { column: "added", direction: "desc" };
    case "rating":
      return { column: "rating", direction: "desc" };
    case "least-left":
      return { column: "left", direction: "asc" };
    case "drink-by":
      return { column: "drink", direction: "asc" };
    case "a-z":
    case "activity":
    case "cellar":
    case "location":
    case "maker":
    case "shelves":
    case "style":
    case "unrated":
      return null;
  }
};

/** The column's words, for the Arrange button (DESK-41, A101). */
export const columnLabel = (column: TableColumn): string | undefined =>
  COLUMNS.find((c) => c.column === column)?.label;

/** The next sort after a click on `column`'s head. */
export const nextTableSort = (
  current: TableSort | null,
  column: TableColumn,
): TableSort =>
  current?.column === column
    ? {
        column,
        direction: current.direction === "asc" ? "desc" : "asc",
      }
    : { column, direction: FIRST[column] };

/** "Sealed" for a full, unopened bottle; else what is left, "40%". */
export const leftLabel = (bottle: ListBottle): string => {
  const { open, percent } = spokenOf(bottle);
  return !open && percent >= 100 ? "Sealed" : `${Math.round(percent)}%`;
};

const ADDED = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** "Nov 25"; a dash when the read has no date. */
export const addedLabel = (iso: string | null): string => {
  if (iso === null) return "–";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "–" : ADDED.format(t);
};

const DRINK_BY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** "Mar 2027"; a dash when nothing says when to drink it. */
export const drinkByLabel = (iso: string | null | undefined): string => {
  const t = Date.parse(iso ?? "");
  return Number.isNaN(t) ? "–" : DRINK_BY.format(t);
};

type Key = string | number | null;
const keyOf = (bottle: ListBottle, column: TableColumn): Key => {
  switch (column) {
    case "name":
      return bottle.name.toLocaleLowerCase();
    case "kind":
      return itemTypeTokens[bottle.type].label;
    case "cellar":
      return bottle.where?.toLocaleLowerCase() ?? null;
    case "vintage":
      return bottle.year === null || bottle.year === "NV"
        ? null
        : Number.parseInt(bottle.year, 10) || null;
    case "maker":
      return bottle.maker?.toLocaleLowerCase() ?? null;
    case "rating":
      return bottle.rating;
    case "left":
      return spokenOf(bottle).percent;
    case "drink":
      return bottle.drinkBy ?? null;
    case "location":
      return locationsOf(bottle)[0]?.toLocaleLowerCase() ?? null;
    case "added":
      return bottle.addedAt === null ? null : Date.parse(bottle.addedAt);
  }
};

/** Sort each section's rows; a missing value sorts last either way. */
export const sortSections = (
  sections: readonly ListSection[],
  sort: TableSort | null,
): ListSection[] => {
  if (sort === null) return [...sections];
  const sign = sort.direction === "asc" ? 1 : -1;
  return sections.map((section) => ({
    ...section,
    bottles: [...section.bottles].sort((a, b) => {
      const x = keyOf(a, sort.column);
      const y = keyOf(b, sort.column);
      if (x === null || y === null) {
        return x === y ? 0 : x === null ? 1 : -1;
      }
      if (x === y) return a.name.localeCompare(b.name);
      return (x < y ? -1 : 1) * sign;
    }),
  }));
};

export function ShelfTable({
  sections,
  sort,
  onSort,
  onOpen,
  selectedKey,
  picked,
  onPick,
  onPickAll,
  onEdit,
  onRate,
  onClear,
}: {
  sections: readonly ListSection[];
  sort: TableSort | null;
  onSort: (next: TableSort) => void;
  /** A plain click on a row: the 440 pane. */
  onOpen?: (key: string) => void;
  /** The keyboard's row (MC-sel). */
  selectedKey: string | null;
  /** The ticked rows while selecting; null when not. */
  picked: ReadonlySet<string> | null;
  /** Tick a row (range: Shift); absent on a friend's shelf. */
  onPick?: (key: string, range: boolean) => void;
  /** The head's checkbox: every row, or none. */
  onPickAll?: (all: boolean) => void;
  /** A Rating cell opened its editor (the shelf reads that row's review). */
  onEdit?: (bottle: ListBottle) => void;
  /** Your rating, in place; absent on a friend's shelf (read-only). */
  onRate?: (bottle: ListBottle, score: number) => void;
  /** Your rating cleared (Backspace, then Enter); absent on a friend's shelf. */
  onClear?: (bottle: ListBottle) => void;
}) {
  const rows = sections.flatMap((section) => section.bottles);
  const all = picked !== null && rows.every((b) => picked.has(b.key));
  const visitor = useContext(ShelfVisitorContext);
  const frame = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const node = frame.current;
    if (node === null) return;
    setWidth(node.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const columns = columnsThatFit(width, [
    ...(visitor === null && hasDrinkBy(rows) ? [] : (["drink"] as const)),
    ...(visitor === null && hasLocations(rows) ? [] : (["location"] as const)),
    // All bottles, except under By cellar, whose heads say it.
    ...(rows.some((b) => b.where !== undefined) ? [] : (["cellar"] as const)),
  ]);
  return (
    <div
      ref={frame}
      data-slot="cellar-table"
      className="overflow-hidden rounded-md bg-card"
    >
      <table
        aria-label="Bottles"
        className="w-full table-fixed border-collapse"
      >
        <colgroup>
          <col style={{ width: TICK_WIDTH }} />
          {COLUMNS.filter(({ column }) => columns.includes(column)).map(
            ({ column, width: set }) => (
              <col
                key={column}
                style={column === "name" ? undefined : { width: set }}
              />
            ),
          )}
          <col style={{ width: OPEN_WIDTH }} />
        </colgroup>
        <thead>
          <tr className="h-11 border-edge border-b text-left text-ink-2">
            <th scope="col" className="pl-1.5">
              {onPickAll !== undefined && (
                <Checkbox
                  label="Select all"
                  checked={all}
                  onToggle={() => onPickAll(!all)}
                />
              )}
            </th>
            {COLUMNS.filter(({ column }) => columns.includes(column)).map(
              ({ column, label }) => {
                const on = sort?.column === column;
                const Arrow = sort?.direction === "asc" ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={column}
                    scope="col"
                    className="font-normal"
                    aria-sort={
                      on
                        ? sort?.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                  >
                    <button
                      type="button"
                      onClick={() => {
                        feedback("tick");
                        onSort(nextTableSort(sort, column));
                      }}
                      className={cn(
                        "t-cap -ml-1.5 flex h-11 items-center gap-1 rounded-md px-1.5 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink",
                        on ? "font-semibold text-ink" : "text-ink-2",
                      )}
                    >
                      {label}
                      {on && <Arrow aria-hidden className="size-3.5" />}
                    </button>
                  </th>
                );
              },
            )}
            <th scope="col">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        {sections.map((section) => (
          <tbody key={section.key}>
            {section.title !== undefined && (
              <tr className="h-11 border-edge border-b">
                <th
                  scope="colgroup"
                  colSpan={columns.length + 2}
                  className="px-4 text-left"
                >
                  <span className="flex items-center gap-2 font-normal">
                    {section.href?.startsWith("/cellars/") ? (
                      <Link
                        href={section.href}
                        className="flex min-h-11 items-center font-light text-ink text-lg"
                      >
                        {section.title}
                      </Link>
                    ) : (
                      <span className="font-light text-ink text-lg">
                        {section.title}
                      </span>
                    )}
                    <span className="t-cap tabular text-ink-3">
                      {section.count}
                    </span>
                  </span>
                </th>
              </tr>
            )}
            {section.bottles.map((bottle) => (
              <TableRow
                key={bottle.key}
                bottle={bottle}
                columns={columns}
                onOpen={onOpen}
                selected={selectedKey === bottle.key}
                picked={picked === null ? undefined : picked.has(bottle.key)}
                onPick={onPick}
                onEdit={onEdit}
                onRate={onRate}
                onClear={onClear}
              />
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function TableRow({
  bottle,
  columns,
  onOpen,
  selected,
  picked,
  onPick,
  onEdit,
  onRate,
  onClear,
}: {
  bottle: ListBottle;
  columns: readonly TableColumn[];
  onOpen?: (key: string) => void;
  selected: boolean;
  picked: boolean | undefined;
  onPick?: (key: string, range: boolean) => void;
  onEdit?: (bottle: ListBottle) => void;
  onRate?: (bottle: ListBottle, score: number) => void;
  onClear?: (bottle: ListBottle) => void;
}) {
  const shelfHref = useContext(ShelfHrefContext);
  const visitor = useContext(ShelfVisitorContext);
  const Glyph = itemTypeTokens[bottle.type].glyph;
  const shown = visitor === null ? bottle.rating : (bottle.ownerRating ?? null);
  const photo = usePhoto(bottle.photoUrl);
  const click = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey) return;
    if (onPick !== undefined && (picked !== undefined || event.shiftKey)) {
      event.preventDefault();
      onPick(bottle.key, event.shiftKey);
      return;
    }
    if (onOpen === undefined || event.shiftKey) return;
    event.preventDefault();
    onOpen(bottle.key);
  };
  return (
    <tr
      id={`cellar-tile-${bottle.key}`}
      data-slot="cellar-table-row"
      data-key={bottle.key}
      data-selected={selected ? "keyboard" : undefined}
      data-picked={picked === true ? "" : undefined}
      aria-selected={picked === true}
      className={cn(
        "relative h-15 scroll-mt-40 md:scroll-mt-4 md:group-data-picking/shelf:scroll-mt-24 border-edge border-b text-ink last:border-b-0 [@media(hover:hover)]:hover:bg-raised",
        selected && "outline-2 outline-act-ink -outline-offset-2",
        picked === true && "bg-sel",
      )}
    >
      <td className="relative z-10 pl-1.5">
        {onPick !== undefined && (
          <Checkbox
            label={`Select ${bottle.name}`}
            checked={picked === true}
            onToggle={(range) => onPick(bottle.key, range)}
          />
        )}
      </td>
      {/* CELLAR-41: a cell stays a cell, so the row centres it. */}
      <td className="pr-3">
        <span className="flex min-w-0 items-center gap-3">
          <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised text-ink-2">
            {photo.url !== null ? (
              <Image
                src={photo.url}
                onError={photo.onError}
                alt=""
                fill
                sizes="40px"
                placeholder={getNextPlaceholder(bottle.photoPlaceholder)}
                className="object-cover"
              />
            ) : (
              <Glyph aria-hidden className="size-5" />
            )}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="flex min-w-0 items-baseline gap-1.5">
              <Link
                href={shelfHref(bottle.href)}
                overlay
                underline="none"
                onClick={click}
                className={cn(
                  "t-body truncate text-ink outline-none",
                  selected && "focus-visible:after:outline-0",
                )}
              >
                {bottle.name}
              </Link>
              {bottle.count > 1 && (
                <span
                  data-slot="cellar-table-count"
                  className="t-cap tabular shrink-0 text-ink-2"
                >
                  ×{bottle.count}
                </span>
              )}
            </span>
            {bottle.style !== null && (
              <span className="t-cap truncate text-ink-2">{bottle.style}</span>
            )}
          </span>
        </span>
      </td>
      {columns.includes("cellar") && (
        <td className="t-body truncate pr-3" title={bottle.where}>
          {bottle.where ?? "–"}
        </td>
      )}
      {columns.includes("kind") && (
        <td className="t-body truncate">{itemTypeTokens[bottle.type].label}</td>
      )}
      {columns.includes("vintage") && (
        <td className="t-body tabular">{bottle.year ?? "–"}</td>
      )}
      {columns.includes("maker") && (
        <td className="t-body truncate pr-3">{bottle.maker ?? "–"}</td>
      )}
      <td className="relative z-10">
        {visitor === null && onRate !== undefined ? (
          <RatingCell
            bottle={bottle}
            onEdit={onEdit}
            onRate={onRate}
            onClear={onClear}
          />
        ) : (
          <RatingRead
            value={shown}
            tone={visitor === null ? "owner" : "other"}
          />
        )}
      </td>
      {columns.includes("left") && (
        <td>
          <span className="flex items-center gap-2">
            <Gauge percent={spokenOf(bottle).percent} />
            <span className="t-body tabular">{leftLabel(bottle)}</span>
          </span>
        </td>
      )}
      {columns.includes("drink") && (
        // VA-2: a count ("2 of 3 past their best") wraps; cut, it says nothing.
        <td className="tabular pr-3">
          <span className="t-body line-clamp-2">
            {drinkByLine(bottle, drinkByLabel) ?? "–"}
          </span>
          {bottle.due && (
            <span className="t-cap line-clamp-2 text-ink-2">
              {dueLabel(bottle)}
            </span>
          )}
        </td>
      )}
      {columns.includes("location") && (
        <td className="t-body pr-3">
          <span className="line-clamp-2 wrap-break-word">
            {locationLabel(bottle) ?? "–"}
          </span>
        </td>
      )}
      {columns.includes("added") && (
        <td className="t-body tabular">{addedLabel(bottle.addedAt)}</td>
      )}
      <td aria-hidden className="text-ink-3">
        <ChevronRight className="size-5" />
      </td>
    </tr>
  );
}

function RatingRead({
  value,
  tone,
}: {
  value: number | null;
  tone: "owner" | "other";
}) {
  if (value === null) return <span className="t-body text-ink-2">–</span>;
  return (
    <span className="flex items-center gap-2">
      <Stars value={value} size="sm" tone={tone} />
      <span className="t-body tabular">{formatKitScore(value)}</span>
    </span>
  );
}

/** Ten cells, filled to what is left (KIT gauge). */
function Gauge({ percent }: { percent: number }) {
  const filled = Math.round(Math.min(100, Math.max(0, percent)) / 10);
  return (
    <span aria-hidden className="flex h-3.5 gap-px">
      {Array.from({ length: 10 }, (_, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed ten cells
          key={i}
          className={cn(
            "w-1 rounded-[1px]",
            i < filled ? "bg-ink-2" : "bg-edge",
          )}
        />
      ))}
    </span>
  );
}

/** The next draft rating for an arrow key: half a star, held to 0.5–5. */
export const stepRating = (value: number | null, step: 1 | -1): number =>
  Math.min(5, Math.max(0.5, (value ?? 0) + step * 0.5));

/**
 * The Rating cell on your own shelf: your stars as a button; Enter or a
 * click opens the editor (`table-edit`), a slider 0–5 by halves. Backspace
 * (or Delete) clears it to "not rated" (F-72, Cellars-desktop keys). Enter
 * saves, Esc cancels (and is spent, so the pane beneath stays), and
 * leaving the cell cancels.
 */
function RatingCell({
  bottle,
  onEdit,
  onRate,
  onClear,
}: {
  bottle: ListBottle;
  onEdit?: (bottle: ListBottle) => void;
  onRate: (bottle: ListBottle, score: number) => void;
  onClear?: (bottle: ListBottle) => void;
}) {
  const [draft, setDraft] = useState<number | null | undefined>(undefined);
  const editing = draft !== undefined;
  const slider = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // F-209: Esc and Enter hand focus back to this row's rating button in the
  // commit that closes the editor, not on a later frame (a background tab
  // paints none, and focus fell to <body>). A blur closes without it.
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (editing) {
      slider.current?.focus();
      return;
    }
    if (refocus.current) {
      refocus.current = false;
      button.current?.focus();
    }
  }, [editing]);
  const close = (andRefocus: boolean) => {
    if (andRefocus) refocus.current = true;
    setDraft(undefined);
  };
  const save = (value: number | null) => {
    close(true);
    if (value === bottle.rating) return;
    if (value === null) onClear?.(bottle);
    else onRate(bottle, value);
  };
  if (!editing) {
    return (
      <button
        ref={button}
        type="button"
        data-slot="cellar-table-rate"
        aria-label={
          bottle.rating === null
            ? `Rate ${bottle.name}`
            : `Your rating for ${bottle.name}, ${formatKitScore(bottle.rating)}, change it`
        }
        onClick={() => {
          feedback("press");
          onEdit?.(bottle);
          setDraft(bottle.rating);
        }}
        className="-ml-2 flex h-11 items-center rounded-md px-2 outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
      >
        <RatingRead value={bottle.rating} tone="owner" />
      </button>
    );
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowUp"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowDown"
          ? -1
          : 0;
    if (step !== 0) {
      event.preventDefault();
      event.stopPropagation();
      feedback("tick");
      setDraft((value) => stepRating(value ?? null, step));
      return;
    }
    if (
      (event.key === "Backspace" || event.key === "Delete") &&
      onClear !== undefined
    ) {
      event.preventDefault();
      event.stopPropagation();
      feedback("tick");
      setDraft(null);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      save(draft ?? null);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };
  const value = draft ?? 0;
  return (
    <div
      ref={slider}
      role="slider"
      tabIndex={0}
      aria-label={`Your rating for ${bottle.name}`}
      aria-valuemin={0}
      aria-valuemax={5}
      aria-valuenow={value}
      aria-valuetext={
        value === 0 ? "Not rated" : `${formatKitScore(value)} stars`
      }
      data-slot="cellar-table-rate-edit"
      onKeyDown={onKeyDown}
      onBlur={() => close(false)}
      className="-ml-2 flex h-11 items-center gap-2 rounded-md border border-act-ink bg-background px-2 outline-none"
    >
      <span className="flex">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            tabIndex={-1}
            aria-label={`${star} stars`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              const half = event.clientX - box.left < box.width / 2;
              save(half ? star - 0.5 : star);
            }}
            className="flex size-6 items-center justify-center"
          >
            <StarGlyph
              fraction={Math.min(1, Math.max(0, value - (star - 1)))}
              fillClass="text-gold"
              className="size-5"
            />
          </button>
        ))}
      </span>
      <span className="t-body tabular">
        {value === 0 ? "–" : formatKitScore(value)}
      </span>
    </div>
  );
}

function Checkbox({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: (range: boolean) => void;
}) {
  return (
    <label className="flex size-11 cursor-pointer items-center justify-center rounded-md has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-act-ink">
      <input
        type="checkbox"
        className="sr-only"
        aria-label={label}
        checked={checked}
        onChange={() => {}}
        onClick={(event) => {
          feedback("toggle");
          onToggle(event.shiftKey);
        }}
      />
      <span
        className={cn(
          "flex size-5 items-center justify-center rounded-sm",
          checked
            ? "bg-primary text-primary-foreground"
            : "ring-[1.5px] ring-ink-2 ring-inset",
        )}
      >
        {checked && <Check aria-hidden className="size-3.5 stroke-[2.5]" />}
      </span>
    </label>
  );
}

/**
 * F-72: the table's clear. A review always has a score, so clearing the
 * rating removes the review (`removeMyRating`), and its Undo puts the same
 * review back. A review with a note is never removed from here: the note
 * would go with it, so the toast sends you to the bottle's page instead.
 * The board's table clears with Backspace on your own shelf (Cellars-desktop
 * keys), so this is offered on bottles you own, unlike the item menu's
 * Remove my rating (L7).
 */
export function useTableRatingClear(
  target: ListBottle | undefined,
  overlay: Pick<ListOverlay, "set" | "settle" | "drop">,
): (bottle: ListBottle) => void {
  const refresh = useBackgroundRefresh();
  const [mine] = useQuery({
    query: CellarListMyReviewQuery,
    variables: { type: target?.type ?? "WINE", itemId: target?.itemId ?? "" },
    pause: target === undefined,
    requestPolicy: "cache-and-network",
  });
  const [, deleteReview] = useMutation(DeleteItemReviewMutation);
  const [, addReview] = useMutation(AddItemReviewMutation);
  const { set, settle, drop } = overlay;
  return useCallback(
    (bottle: ListBottle) => {
      const item = unwrapResult(mine.data?.item, "QueryItemSuccess");
      if (!item.ok || item.data.data.id !== bottle.itemId) {
        notify("Reading your rating, try again");
        return;
      }
      const review = item.data.data.myReview;
      if (review === null || review === undefined) return;
      if (bottle.note !== null) {
        notify("This rating has a note", {
          description: "Clear it on the bottle's page, so the note stays yours",
        });
        return;
      }
      const before = bottle.rating;
      const token = set(bottle.itemId, "rating", null);
      void removeMyRating(
        { deleteReview, addReview },
        {
          itemId: bottle.itemId,
          type: bottle.type,
          myReview: {
            id: review.id,
            score: review.score,
            text: null,
          },
          ownsBottle: false,
        },
      ).then((result) => {
        if (!result.ok) {
          drop(bottle.itemId, "rating", token);
          notify("Couldn't clear your rating", {
            tone: "error",
            description: result.message,
          });
          return;
        }
        settle(bottle.itemId, "rating", token);
        refresh();
        notify(`Rating cleared · ${bottle.name}`, {
          undo: () => {
            const back = set(bottle.itemId, "rating", before);
            void result.undo().then((undone) => {
              if (undone.ok) settle(bottle.itemId, "rating", back);
              else {
                drop(bottle.itemId, "rating", back);
                notify("Couldn't bring your rating back", {
                  tone: "error",
                  description: undone.message,
                });
              }
              refresh();
            });
          },
        });
      });
    },
    [mine.data, deleteReview, addReview, set, settle, drop, refresh],
  );
}

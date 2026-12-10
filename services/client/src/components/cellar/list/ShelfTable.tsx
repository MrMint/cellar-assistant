"use client";

import Image from "next/image";
import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useContext,
  useEffect,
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
import { formatKitScore, StarGlyph, Stars } from "@/components/app/parts/Stars";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { removeMyRating } from "@/components/item/parts/item-writes";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import {
  AddItemReviewMutation,
  DeleteItemReviewMutation,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import { ShelfHrefContext, ShelfVisitorContext } from "./ListTile";
import type { Arrangement, ListBottle, ListSection } from "./model";
import type { ListOverlay } from "./rate";

/**
 * The shelf as a table (Cellars-desktop `table`, `table-edit`; DSA-83):
 * Name (thumb, name, style), Kind, Vintage, Maker, Rating, Left, Added, the
 * full content width. Each column head is a sort button and the sorted one
 * carries `aria-sort`. On your own shelf the Rating cell edits in place
 * (FR-9: half stars 0.5–5): Enter or a click opens a five-star editor, ←/→
 * move half a star, Backspace clears (F-72), Enter saves, Esc cancels. A row's name is the page link
 * over the row; a plain click opens the 440 pane instead, as a tile does.
 */

export type TableColumn =
  | "name"
  | "kind"
  | "vintage"
  | "maker"
  | "rating"
  | "left"
  | "added";
export type TableSort = { column: TableColumn; direction: "asc" | "desc" };

const COLUMNS: readonly { column: TableColumn; label: string }[] = [
  { column: "name", label: "Name" },
  { column: "kind", label: "Kind" },
  { column: "vintage", label: "Vintage" },
  { column: "maker", label: "Maker" },
  { column: "rating", label: "Rating" },
  { column: "left", label: "Left" },
  { column: "added", label: "Added" },
];

/** A column's first direction: the newest, best and fullest lead. */
const FIRST: Record<TableColumn, TableSort["direction"]> = {
  name: "asc",
  kind: "asc",
  vintage: "desc",
  maker: "asc",
  rating: "desc",
  left: "asc",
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
    default:
      return null;
  }
};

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
export const leftLabel = (bottle: ListBottle): string =>
  !bottle.open && bottle.percent >= 100
    ? "Sealed"
    : `${Math.round(bottle.percent)}%`;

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

type Key = string | number | null;
const keyOf = (bottle: ListBottle, column: TableColumn): Key => {
  switch (column) {
    case "name":
      return bottle.name.toLocaleLowerCase();
    case "kind":
      return itemTypeTokens[bottle.type].label;
    case "vintage":
      return bottle.year === null || bottle.year === "NV"
        ? null
        : Number.parseInt(bottle.year, 10) || null;
    case "maker":
      return bottle.maker?.toLocaleLowerCase() ?? null;
    case "rating":
      return bottle.rating;
    case "left":
      return bottle.percent;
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
  return (
    <div
      data-slot="cellar-table"
      className="overflow-hidden rounded-md bg-card"
    >
      <table
        aria-label="Bottles"
        className="w-full table-fixed border-collapse"
      >
        <colgroup>
          <col className="w-14" />
          <col />
          <col className="w-24" />
          <col className="w-24" />
          <col className="w-[18%]" />
          <col className="w-42" />
          <col className="w-36" />
          <col className="w-24" />
          <col className="w-10" />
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
            {COLUMNS.map(({ column, label }) => {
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
                      "t-cap -ml-1.5 flex h-11 items-center gap-1 rounded-md px-1.5 outline-none focus-visible:outline-2 focus-visible:outline-act-ink",
                      on ? "font-semibold text-ink" : "text-ink-2",
                    )}
                  >
                    {label}
                    {on && <Arrow aria-hidden className="size-3.5" />}
                  </button>
                </th>
              );
            })}
            <th scope="col">
              <span className="sr-only">Open</span>
            </th>
          </tr>
        </thead>
        {sections.map((section) => (
          <tbody key={section.key}>
            {section.title !== undefined && (
              <tr className="h-11 border-edge border-b">
                <th scope="colgroup" colSpan={9} className="px-4 text-left">
                  <span className="flex items-center gap-2 font-normal">
                    <span className="font-light text-ink text-lg">
                      {section.title}
                    </span>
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
  onOpen,
  selected,
  picked,
  onPick,
  onEdit,
  onRate,
  onClear,
}: {
  bottle: ListBottle;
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
        "relative h-15 scroll-mt-40 border-edge border-b text-ink last:border-b-0 [@media(hover:hover)]:hover:bg-raised",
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
      <td className="flex min-w-0 items-center gap-3 pr-3">
        <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised text-ink-2">
          {bottle.photoUrl ? (
            <Image
              src={bottle.photoUrl}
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
          <Link
            href={shelfHref(bottle.href)}
            overlay
            underline="none"
            onClick={click}
            className="t-body truncate text-ink outline-none"
          >
            {bottle.name}
          </Link>
          {bottle.style !== null && (
            <span className="t-cap truncate text-ink-2">{bottle.style}</span>
          )}
        </span>
      </td>
      <td className="t-body truncate">{itemTypeTokens[bottle.type].label}</td>
      <td className="t-body tabular">{bottle.year ?? "–"}</td>
      <td className="t-body truncate pr-3">{bottle.maker ?? "–"}</td>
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
      <td className="flex items-center gap-2">
        <Gauge percent={bottle.percent} />
        <span className="t-body tabular">{leftLabel(bottle)}</span>
      </td>
      <td className="t-body tabular">{addedLabel(bottle.addedAt)}</td>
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
  useEffect(() => {
    if (editing) slider.current?.focus();
  }, [editing]);
  const close = (refocus: boolean) => {
    setDraft(undefined);
    if (refocus) requestAnimationFrame(() => button.current?.focus());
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
        className="-ml-2 flex h-11 items-center rounded-md px-2 outline-none focus-visible:outline-2 focus-visible:outline-act-ink"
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

/** Your review of the row being rated: its note too, so Undo restores both. */
const TableMyReviewQuery = graphql(
  `
  query CellarTableMyReview($type: ItemType!, $itemId: ID!) {
    item(type: $type, id: $itemId) {
      __typename
      ... on QueryItemSuccess {
        data {
          __typename
          id
          myReview {
            __typename
            id
            score
            text
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * F-72: the table's clear. A review always has a score, so clearing the
 * rating removes the review, note and all (`removeMyRating`); the toast says
 * so and its Undo puts the same review back. The board's table clears with
 * Backspace on your own shelf (Cellars-desktop keys), so this is offered on
 * bottles you own, unlike the item menu's Remove my rating (L7).
 */
export function useTableRatingClear(
  target: ListBottle | undefined,
  overlay: Pick<ListOverlay, "set" | "settle" | "drop">,
): (bottle: ListBottle) => void {
  const refresh = useBackgroundRefresh();
  const [mine] = useQuery({
    query: TableMyReviewQuery,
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
      const before = bottle.rating;
      const withNote = review.text !== null && review.text !== undefined;
      const token = set(bottle.itemId, "rating", null);
      void removeMyRating(
        { deleteReview, addReview },
        {
          itemId: bottle.itemId,
          type: bottle.type,
          myReview: {
            id: review.id,
            score: review.score,
            // The JSON scalar, handed back to `addItemReview` as it came.
            text: (review.text ?? null) as string | null,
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
        notify(
          withNote
            ? `Rating and note removed · ${bottle.name}`
            : `Rating cleared · ${bottle.name}`,
          {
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
          },
        );
      });
    },
    [mine.data, deleteReview, addReview, set, settle, drop, refresh],
  );
}

"use client";

/**
 * The pinned list pages' parts (Social-Lists `pin-top`, `pin-favorites`,
 * `pin-want`, `pin-empty`; D12, A133): Back and a large title with its count,
 * Cellars-Shelves' type strip, and Cellars-Shelves' list rows in one inset
 * card. `/rankings`, `/favorites` and `/want-to-try` compose them.
 */

import Image from "next/image";
import type { ReactNode } from "react";
import { AppBar } from "@/components/app/AppBar";
import { EmptyState } from "@/components/app/EmptyState";
import { type AppIcon, ChevronRight } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { InsetSection, ListRow } from "@/components/app/Page";
import { formatKitScore, StarGlyph } from "@/components/app/parts/Stars";
import { GlyphDisc } from "@/components/cellar/list/ListBody";
import { feedback } from "@/lib/feedback";
import { getNextPlaceholder } from "@/utilities";
import type { PinnedRowModel } from "./pinned-rows";

/**
 * Back (to Lists, where the pins live) on its own row and the 34 px light
 * title under it, AppBar's own `largeTitle` (F-49: a pushed page never draws
 * its own h1 beside Back), with the count under it ("190 rated", "4 items",
 * "9 saved"). The count is left out while unknown, and on an empty page
 * (`pin-empty` draws none).
 */
export function PinnedHeader({
  title,
  count,
}: {
  title: string;
  count?: string | null;
}) {
  return (
    <div data-slot="pinned-title" className="flex min-w-0 flex-col">
      <AppBar
        parent="/tier-lists"
        backLabel="Back to Lists"
        title={title}
        largeTitle
      />
      {count !== null && count !== undefined && (
        <p className="t-cap tabular m-0 text-ink-2">{count}</p>
      )}
    </div>
  );
}

/** The 40×40 thumb well: the photo, or the kind's glyph on raised. */
function Thumb({ row }: { row: PinnedRowModel }) {
  return (
    <span
      data-slot="pinned-thumb"
      className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised"
    >
      {row.photoUrl === null ? (
        <row.glyph aria-hidden className="size-5 text-glyph" />
      ) : (
        <Image
          src={row.photoUrl}
          alt=""
          fill
          sizes="40px"
          placeholder={getNextPlaceholder(row.photoPlaceholder ?? null)}
          className="object-cover"
        />
      )}
    </span>
  );
}

/**
 * Cellars-Shelves' list row: the thumb well, the name, one meta line led by
 * the owner's rating when there is one, and an ink-3 chevron. The whole row
 * opens the item, place or recipe page.
 */
export function PinnedRow({ row }: { row: PinnedRowModel }) {
  const rating = row.rating ?? null;
  return (
    <ListRow
      data-slot="pinned-row"
      data-key={row.key}
      leading={<Thumb row={row} />}
      title={
        <Link
          href={row.href}
          overlay
          underline="none"
          onClick={() => feedback("tick")}
          className="text-ink outline-none"
        >
          {row.name}
        </Link>
      }
      description={
        <span className="flex min-w-0 items-center gap-1">
          {rating !== null && (
            <span
              data-slot="pinned-rating"
              className="inline-flex shrink-0 items-center gap-0.5"
            >
              <span className="tabular">{formatKitScore(rating)}</span>
              <StarGlyph
                fraction={1}
                fillClass="text-gold"
                className="size-3.5"
              />
              <span className="sr-only">your rating</span>
              {row.meta !== "" && <span aria-hidden> ·</span>}
            </span>
          )}
          <span className="truncate">{row.meta}</span>
        </span>
      }
      trailing={<ChevronRight aria-hidden className="size-5 text-ink-3" />}
    />
  );
}

/** The rows in one inset card, under an optional head ("5.0 ★ 21"). */
export function PinnedList({
  rows,
  label,
  head,
}: {
  rows: readonly PinnedRowModel[];
  /** The list's accessible name. */
  label: string;
  head?: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      data-slot="pinned-list"
      className="flex flex-col gap-2"
    >
      {head}
      <InsetSection>
        {rows.map((row) => (
          <PinnedRow key={row.key} row={row} />
        ))}
      </InsetSection>
    </section>
  );
}

/** The §4 frame (`pin-empty`): the 96 px disc, a title, one way on. */
export function PinnedEmpty({
  glyph,
  title,
  description,
  action,
}: {
  glyph: AppIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div data-slot="pinned-empty">
      <EmptyState
        illustration={<GlyphDisc glyph={glyph} />}
        title={title}
        description={description}
        action={action}
        className="py-16"
      />
    </div>
  );
}

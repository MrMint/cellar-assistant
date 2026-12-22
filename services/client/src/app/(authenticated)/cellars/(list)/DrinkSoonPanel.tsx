"use client";

import Image from "next/image";
import { useState } from "react";
import { FilterChip, FilterChipRadioGroup } from "@/components/app/FilterChip";
import { ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { CELLARS_SECTION_HEAD } from "@/components/cellar/list/index-card";
import { PressLink } from "@/components/home/PressLink";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import {
  SOON_GROUPS,
  type SoonRow,
  seeAllLabel,
  soonRowLabel,
} from "./drink-soon";

/** A 40 px thumb: the bottle's photo, or its kind's glyph on raised. */
function Thumb({ row }: { row: SoonRow }) {
  const Glyph = itemTypeTokens[row.type].glyph;
  return (
    <span
      aria-hidden
      className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised"
    >
      {row.photoUrl !== null ? (
        <Image
          src={row.photoUrl}
          alt=""
          fill
          sizes="40px"
          placeholder={getNextPlaceholder(row.placeholder)}
          className="object-cover"
        />
      ) : (
        <Glyph strokeWidth={ICON_STROKE} className="size-5 text-glyph" />
      )}
    </span>
  );
}

/**
 * Drink soon's rows (Cellars-Shelves `index`, RA-17 (1)): one `card` panel,
 * no outline, `edge` separators inset to the text. Each row is a link to the
 * bottle page, the whole row its target, with a quiet chevron; the pressed
 * row fills (`index-pressed`). No row takes an action (RA-17 (8), WALK-6).
 *
 * `panel` is the index's (Cellars-desktop `index`): from `md` the rows sit
 * side by side as the cells of one panel, parted by an inset `edge` rule. As
 * many cells as rows, so one or two still fill the card (VA-5).
 */
export function DrinkSoonRows({
  rows,
  panel = false,
}: {
  rows: readonly SoonRow[];
  panel?: boolean;
}) {
  return (
    <ul
      data-panel={panel ? "" : undefined}
      className={cn(
        "m-0 flex list-none flex-col overflow-hidden rounded-lg bg-card p-0",
        panel && rows.length === 2 && "md:grid md:grid-cols-2",
        panel && rows.length > 2 && "md:grid md:grid-cols-3",
      )}
    >
      {rows.map((row) => (
        <li
          key={row.id}
          data-kind="drink-soon"
          className={cn(
            "relative [&+&]:before:absolute [&+&]:before:top-0 [&+&]:before:right-0 [&+&]:before:left-[68px] [&+&]:before:h-px [&+&]:before:bg-edge [&+&]:has-[a:active]:before:hidden",
            panel &&
              "md:min-w-0 md:[&+&]:before:top-3.5 md:[&+&]:before:right-auto md:[&+&]:before:bottom-3.5 md:[&+&]:before:left-0 md:[&+&]:before:h-auto md:[&+&]:before:w-px",
          )}
        >
          <PressLink
            href={row.href}
            aria-label={soonRowLabel(row)}
            className={cn(
              "flex min-h-16 items-center gap-3 px-4 py-2 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised",
              panel && "md:h-full md:min-h-19 md:py-3 md:hover:bg-raised",
            )}
          >
            <Thumb row={row} />
            <span className="flex min-w-0 flex-1 flex-col gap-px">
              {/* F-79: the kit's row title, t-body (16/22) at every width. */}
              <span className="t-body line-clamp-2">{row.title}</span>
              <span className="t-cap tabular line-clamp-2 text-ink-2">
                {row.meta}
              </span>
              {row.where !== "" && (
                <span className="t-cap tabular truncate text-ink-3">
                  {row.where}
                </span>
              )}
            </span>
            {row.count > 1 && (
              <span className="t-head tabular shrink-0 text-ink-2">
                ×{row.count}
              </span>
            )}
            <ChevronRight
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-5 shrink-0 text-ink-3"
            />
          </PressLink>
        </li>
      ))}
    </ul>
  );
}

/**
 * Drink soon at the top of the Cellars index (RA-18 (4), CEL-1, WALK-5):
 * the head with how many, "See all" to the whole list when there are more
 * than the panel's rows, then at most three rows. The page draws it only
 * when something is due.
 */
export function DrinkSoonPanel({
  rows,
  total,
}: {
  rows: readonly SoonRow[];
  total: number;
}) {
  if (rows.length === 0) return null;
  const count = Math.max(total, rows.length);
  return (
    <section
      aria-labelledby="drink-soon-heading"
      data-slot="drink-soon"
      className="flex flex-col gap-3"
    >
      <div className="flex min-h-11 items-center gap-2 pt-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <h2 id="drink-soon-heading" className={CELLARS_SECTION_HEAD}>
            Drink soon
          </h2>
          <span className="t-cap tabular text-ink-3">{count}</span>
        </div>
        {count > rows.length && (
          <PressLink
            href="/cellars/drink-soon"
            aria-label={seeAllLabel(count)}
            className="t-head ml-auto flex min-h-11 md:ml-2 items-center gap-1 rounded-md border border-edge-2 pr-2 pl-3 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:opacity-60"
          >
            See all
            <ChevronRight
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-4 text-ink-3"
            />
          </PressLink>
        )}
      </div>
      <DrinkSoonRows rows={rows} panel />
    </section>
  );
}

/**
 * See all (CELLAR-29): a chip for each kind when there are two or more, then
 * This month, Next and Past its window, each with how many. A style's usual
 * date says how to set your own (START-14): it is on the bottle's page.
 */
export function DrinkSoonList({ rows }: { rows: readonly SoonRow[] }) {
  const [picked, setPicked] = useState<SoonRow["type"] | null>(null);
  const kinds = [...new Set(rows.map((row) => row.type))];
  const kind = picked !== null && kinds.includes(picked) ? picked : null;
  const shown = rows.filter((row) => kind === null || row.type === kind);
  return (
    <div className="flex flex-col gap-4">
      {kinds.length > 1 && (
        <FilterChipRadioGroup
          aria-label="Type"
          className="flex min-w-0 flex-wrap gap-2"
        >
          <FilterChip
            role="radio"
            selected={kind === null}
            count={rows.length}
            onClick={() => setPicked(null)}
          >
            All
          </FilterChip>
          {kinds.map((type) => (
            <FilterChip
              key={type}
              role="radio"
              selected={kind === type}
              count={rows.filter((row) => row.type === type).length}
              onClick={() => setPicked(type)}
            >
              {itemTypeTokens[type].label}
            </FilterChip>
          ))}
        </FilterChipRadioGroup>
      )}
      {shown.some((row) => row.typical) && (
        <p className="t-cap m-0 text-ink-2">
          “Usually best by” is typical for the style. Open a bottle to set your
          own date.
        </p>
      )}
      {SOON_GROUPS.map(({ due, title }) => {
        const group = shown.filter((row) => row.due === due);
        if (group.length === 0) return null;
        return (
          <section
            key={due}
            aria-labelledby={`soon-${due}`}
            className="flex flex-col gap-3"
          >
            <div className="flex min-h-11 items-baseline gap-2 pt-2">
              <h2 id={`soon-${due}`} className={CELLARS_SECTION_HEAD}>
                {title}
              </h2>
              <span className="t-cap tabular text-ink-3">{group.length}</span>
            </div>
            <DrinkSoonRows rows={group} />
          </section>
        );
      })}
    </div>
  );
}

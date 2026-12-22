/**
 * The middle of `/taste-profile` (Social-Recap board 19, 20): the styles you
 * rate highest (your gold stars, your averages), what the profile is built
 * from (a bar per kind, each opening your top rated in that kind), and the
 * door to the insights on your lists.
 */
import type { ReactNode } from "react";
import { ChevronRight, ICON_STROKE, Lists } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { formatKitScore, Stars } from "@/components/app/parts/Stars";
import { itemTypeTokens } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { styleLabel, typeBarWidths } from "../taste-lines";

/** The board's section head (t-sec, 20/24 light) and its row. */
export const SECTION_TITLE = "t-quote font-light leading-6 text-ink";
export const SECTION_HEAD = "flex items-baseline justify-between gap-3";

/**
 * A section heading with its quiet unit at the right ("Styles", "Rated"),
 * over a tonal card (no outline: the kit's "today, refined"). `reading` is a
 * card of 36 px rows with no hairlines, for what is read and not tapped.
 */
export function ProfileSection({
  title,
  unit,
  reading = false,
  note,
  children,
}: {
  title: string;
  unit?: string;
  reading?: boolean;
  /** A line under the card. */
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className={SECTION_HEAD}>
        <h2 className={SECTION_TITLE}>{title}</h2>
        {unit !== undefined && <span className="t-cap text-ink-2">{unit}</span>}
      </div>
      <div
        className={cn(
          "flex flex-col overflow-hidden rounded-md bg-card",
          reading && "px-4 py-3",
        )}
      >
        {children}
      </div>
      {note !== undefined && <p className="t-cap text-ink-2">{note}</p>}
    </section>
  );
}

const ROW =
  "flex min-h-13 items-center gap-3 px-4 not-first:border-hair not-first:border-t";

export function RatedHighest({
  styles,
}: {
  styles: readonly {
    readonly itemType: ApiItemType;
    readonly label: string;
    readonly average: number;
  }[];
}) {
  return (
    <ProfileSection title="Rated highest" unit="Styles" reading>
      <ul aria-label="Styles you rate highest" className="contents">
        {styles.map((style) => {
          const Glyph = itemTypeTokens[style.itemType].glyph;
          return (
            <li
              key={`${style.itemType}:${style.label}`}
              className="flex min-h-9 items-center gap-3"
            >
              <Glyph
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-6 shrink-0 text-glyph"
              />
              <span className="t-body min-w-0 flex-1 truncate text-ink-1">
                {styleLabel(style.label)}
              </span>
              <Stars value={style.average} tone="owner" size="sm" />
              <span className="t-cap tabular w-8 text-right text-ink-2">
                {formatKitScore(style.average)}
              </span>
            </li>
          );
        })}
      </ul>
    </ProfileSection>
  );
}

export function BuiltFrom({
  types,
}: {
  types: readonly { readonly itemType: ApiItemType; readonly count: number }[];
}) {
  return (
    <ProfileSection
      title="What it’s built from"
      unit="Rated or scored"
      note="Your ratings, and the scores in your check-ins. Top rated counts ratings only."
    >
      {typeBarWidths(types).map((row) => {
        const label = itemTypeTokens[row.itemType].label;
        return (
          <Link
            key={row.itemType}
            href={`/rankings?types=${encodeURIComponent(JSON.stringify([row.itemType]))}`}
            underline="none"
            onClick={() => feedback("tick")}
            aria-label={`${label}, ${row.count} rated or scored in a check-in, see your top rated`}
            className={`${ROW} text-ink-1 active:bg-raised`}
          >
            <span className="t-body w-18 shrink-0">{label}</span>
            {/* F-82: a space, so the visible text reads "Tea 95", not "Tea95". */}{" "}
            <span aria-hidden className="relative h-3 flex-1">
              <span
                className="absolute inset-y-0 left-0 rounded-[2px] bg-ink-2"
                style={{ width: `${row.percent}%` }}
              />
            </span>
            <span className="t-cap tabular w-9 text-right text-ink-2">
              {row.count}
            </span>
            <ChevronRight
              aria-hidden
              strokeWidth={ICON_STROKE}
              className="size-5 shrink-0 text-glyph"
            />
          </Link>
        );
      })}
    </ProfileSection>
  );
}

/** Insights live on each list; the door opens your lists. */
export function InsightsDoor() {
  return (
    <Link
      href="/tier-lists"
      underline="none"
      onClick={() => feedback("tick")}
      className="t-body flex min-h-13 items-center gap-3 rounded-md bg-card px-4 text-ink-1 active:bg-raised"
    >
      <Lists
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-6 shrink-0 text-glyph"
      />
      <span className="flex-1">Insights from your lists</span>
      <ChevronRight
        aria-hidden
        strokeWidth={ICON_STROKE}
        className="size-5 shrink-0 text-glyph"
      />
    </Link>
  );
}

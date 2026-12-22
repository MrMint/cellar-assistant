import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { UserAvatar } from "../UserAvatar";

/**
 * KIT § 3 "Activity feed item" (H1's feed): a card with the person's avatar,
 * one sentence with their name in t-head ("Maya Chen checked in Orval"), an
 * optional detail line (a thumb with stars and score, or a rank chip with the
 * crown for a new #1), and the time in t-cap. Stars here are someone else's,
 * so the caller draws them with `tone="other"` unless they are the owner's.
 * To make the item a link, put an `app/Link` with `overlay` in `sentence`.
 */
export function ActivityItem({
  who,
  avatarUrl,
  sentence,
  detail,
  time,
  className,
}: {
  /** The person's name, for the avatar's initials. */
  who: string;
  avatarUrl?: string | null;
  /** The sentence; wrap the name in `<ActivityName>`. */
  sentence: ReactNode;
  detail?: ReactNode;
  time: string;
  className?: string;
}) {
  return (
    <article
      data-slot="activity-item"
      className={cn(
        "relative flex w-full gap-3 rounded-md border border-edge bg-card px-3.5 py-3 has-[a[data-slot=link]:active]:bg-raised",
        className,
      )}
    >
      <UserAvatar avatarUrl={avatarUrl} displayName={who} size="md" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="t-body m-0 text-ink">{sentence}</p>
        {detail !== undefined && (
          <div className="flex min-w-0 items-center gap-2">{detail}</div>
        )}
      </div>
      <span className="t-cap tabular shrink-0 text-ink-3">{time}</span>
    </article>
  );
}

/** The person's name inside an activity sentence. */
export function ActivityName({ children }: { children: ReactNode }) {
  return <strong className="t-head">{children}</strong>;
}

/**
 * Shell-Home "Feed" / Landing "end" (J-7, RA-17): one row of the Activity
 * list, inside a card list (`ActivityList`). A 56 thumb (the photo, or the
 * kind's glyph flat on raised) with what happened as a badge on its corner;
 * the eyebrow ("Maya Chen checked in"); the name on up to two lines; the
 * meta line (verdict, day, where); and one end mark, the chevron or a
 * friend's bookmark. Put an `app/Link` with `overlay` in `title` and the
 * whole row presses to a full-row fill; the separator is inset to the text.
 * `isolate` keeps the end mark's z-10 inside the row, so a scrolled row passes
 * under the page's bar (FRESH-23).
 */
export function ActivityRow({
  thumb,
  badge,
  eyebrow,
  title,
  meta,
  trailing,
  className,
}: {
  thumb: ReactNode;
  /** The verb's glyph, aria-hidden: the row's name says it. */
  badge?: ReactNode;
  eyebrow: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <div
      data-slot="activity-row"
      className={cn(
        "relative isolate flex w-full items-center gap-3 pl-3 has-[a[data-slot=link]:active]:bg-raised has-[button[data-slot=link]:active]:bg-raised",
        className,
      )}
    >
      <span className="relative my-3 flex size-14 shrink-0 self-start">
        <span className="relative flex size-14 items-center justify-center overflow-hidden rounded-sm bg-raised">
          {thumb}
        </span>
        {badge !== undefined && (
          <span
            aria-hidden
            data-slot="activity-badge"
            className="absolute -right-1.5 -bottom-1.5 flex size-6 items-center justify-center rounded-disc bg-card text-ink ring-1 ring-ink-3 [&_svg]:size-3.5"
          >
            {badge}
          </span>
        )}
      </span>
      <div
        data-slot="activity-body"
        className="flex min-h-20 min-w-0 flex-1 items-center gap-1 self-stretch border-rule py-2.5 pr-1"
      >
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="t-cap truncate text-ink-2">{eyebrow}</span>
          {/* Regular, as the boards' row name (`.nm`, 400; F-137). */}
          <span
            data-slot="activity-title"
            className="t-body line-clamp-2 text-ink"
          >
            {title}
          </span>
          {meta !== undefined && (
            <span className="t-cap flex min-w-0 items-center gap-1.5 text-ink-2">
              {meta}
            </span>
          )}
        </div>
        {trailing !== undefined && (
          <span className="relative z-10 flex shrink-0 items-center">
            {trailing}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * The card the Activity rows sit in: a tonal surface, no outline (Shell-Home
 * round 8: "fewer outlines"), separators inset to the text column.
 */
export function ActivityList({
  children,
  className,
  ...props
}: ComponentProps<"ul">) {
  return (
    <ul
      data-slot="activity-list"
      className={cn(
        "m-0 flex list-none flex-col overflow-hidden rounded-md bg-card p-0 [&>li+li_[data-slot=activity-body]]:border-t",
        className,
      )}
      {...props}
    >
      {children}
    </ul>
  );
}

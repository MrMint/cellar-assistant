import type { ReactNode } from "react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { cn } from "@/lib/utils";

export type EmptyStateProps = {
  /** The glyph, drawn at 48 in the glyph colour on a 96 disc. */
  illustration?: ReactNode;
  /** The message, 20/24 light ink: `No bottle matches "orv"`. */
  title: string;
  /** A quieter line under it, 15/20 ink-2. */
  description?: ReactNode;
  /**
   * Exactly one action — a primary or outlined `Button` ("Clear search"), or
   * a `Button asChild` around an `app/Link`. Drawn at least 160 wide, 46
   * tall (the boards' larger primary).
   */
  action?: ReactNode;
  /** In a box (card, edge, r8): how it sits inside a list or a section. */
  boxed?: boolean;
  className?: string;
};

/**
 * KIT § 3 "Empty", as the boards draw it (`.ef`, `.emp`, `.edisc`; H5-52,
 * FI2-25): one glyph, one message, at most one way on. Column, centred, gap
 * 12; the glyph at 48 (stroke 1.5) in the glyph colour on a 96 disc (card;
 * raised when boxed or in a sheet, which are card already); the message
 * 20/24 light ink; the action at least 160 × 46.
 */
export function EmptyState({
  illustration,
  title,
  description,
  action,
  boxed = false,
  className,
}: EmptyStateProps) {
  return (
    <Empty
      data-slot="empty-state"
      className={cn(
        "gap-3 border-none px-6 pt-14 pb-6",
        boxed && "rounded-md border border-edge border-solid bg-card",
        className,
      )}
    >
      <EmptyHeader className="gap-2">
        {illustration !== undefined && (
          <EmptyMedia
            data-slot="empty-disc"
            className={cn(
              "mb-1 size-24 rounded-full bg-card text-glyph [&_svg:not([class*='size-'])]:size-12 [&_svg]:stroke-[1.5]",
              "[[data-slot=bottom-sheet]_&]:bg-raised",
              boxed && "bg-raised",
            )}
          >
            {illustration}
          </EmptyMedia>
        )}
        <EmptyTitle className="font-light text-[20px] text-ink leading-6 tracking-[-0.01em]">
          {title}
        </EmptyTitle>
        {description !== undefined && (
          <EmptyDescription className="max-w-[300px] text-[15px] text-ink-2 leading-5">
            {description}
          </EmptyDescription>
        )}
      </EmptyHeader>
      {action !== undefined && (
        <EmptyContent className="mt-2 [&_[data-slot=button]]:h-[46px] [&_[data-slot=button]]:min-w-40 [&_[data-slot=button]]:px-5">
          {action}
        </EmptyContent>
      )}
    </Empty>
  );
}

export type ErrorStateProps = {
  /** The glyph for what went wrong (offline, a broken link…). */
  illustration?: ReactNode;
  /** What happened: "Couldn't load Home cellar". */
  title: string;
  /** Why, in a few words: "You're offline". */
  reason?: ReactNode;
  /** The one way out: a ghost "Try again". */
  action?: ReactNode;
  boxed?: boolean;
  className?: string;
};

/**
 * KIT § 3 "Error": "Say what happened and the one way out. No apology, no
 * code." The empty state's shape, announced (`role="alert"`), so a reader
 * hears it without having to find it.
 */
export function ErrorState({
  illustration,
  title,
  reason,
  action,
  boxed = false,
  className,
}: ErrorStateProps) {
  return (
    <div role="alert" data-slot="error-state" className="contents">
      <EmptyState
        illustration={illustration}
        title={title}
        description={reason}
        action={action}
        boxed={boxed}
        className={className}
      />
    </div>
  );
}

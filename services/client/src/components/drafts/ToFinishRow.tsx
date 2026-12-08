import { ChevronRight, ErrorIcon } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { cn } from "@/lib/utils";

/** "1 to finish", "5 to finish": the door's words. */
export const toFinishLabel = (count: number): string => `${count} to finish`;

/**
 * MC-tofinish-row (ADD-64, RSH-5, PLC-87): the board's one-line page row to
 * To finish — a glyph, `n to finish` and a chevron, on the card tone with no
 * outline (it is a row, not a card). A link (R8 §2 "Page rows"). Renders
 * nothing at 0: nothing waits, so there is no door. The shelf passes
 * `/to-finish?cellar=<id>`; Home leaves `href` out for all of them.
 */
export function ToFinishRow({
  count,
  href = "/to-finish",
  className,
}: {
  count: number;
  href?: string;
  className?: string;
}) {
  if (!Number.isFinite(count) || count <= 0) return null;
  return (
    <Link
      href={href}
      underline="none"
      data-slot="to-finish-row"
      className={cn(
        "t-body flex min-h-12 items-center gap-3 rounded-md bg-card px-4 text-ink outline-none transition-colors focus-visible:outline-2 focus-visible:outline-act-ink active:bg-raised",
        className,
      )}
    >
      <ErrorIcon aria-hidden className="size-4.5 shrink-0 text-ink" />
      <span className="tabular min-w-0 flex-1 truncate">
        {toFinishLabel(count)}
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
    </Link>
  );
}

import { ChevronRight } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { Inbox } from "./glyphs";

/** "1 to finish", "5 to finish": the door's words. */
export const toFinishLabel = (count: number): string => `${count} to finish`;

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export type ToFinishRowState = "idle" | "reading" | "offline";

export type ToFinishRowProps = {
  /** `toFinishCount`: drafts, failed reads and scans with matches (L73). */
  count: number;
  href?: string;
  className?: string;
  /**
   * Which Landing state to draw. `idle` (default) names the breakdown;
   * `reading` (HOM-12) spins in the tile while labels are read; `offline`
   * says the list waits for a connection.
   */
  state?: ToFinishRowState;
  /** Labels being read now (the capture queue). */
  reading?: number;
  /** Menu matches still to confirm (L73, FR-7). */
  menuMatches?: number;
  /** `reading` state: how many of the rows need the person now. */
  needYou?: number;
  /**
   * Drinks going in together (Finish-many): "Adding 311 of 402 bottles", with the
   * spinner. Shown even when nothing is left to finish.
   */
  batch?: string;
  /** With nothing else to finish: "50 bottles not added" (LB32). */
  rest?: string;
};

/**
 * The sub line's parts, in the Landing board's words: idle "Reading 1
 * label · 2 menu matches", reading "Reading 4 now · 2 need you", offline
 * "Waits for a connection". Zero counts are left out.
 */
export const toFinishParts = ({
  state = "idle",
  reading = 0,
  menuMatches = 0,
  needYou = 0,
  batch,
}: Pick<
  ToFinishRowProps,
  "state" | "reading" | "menuMatches" | "needYou" | "batch"
>): string[] => {
  if (state === "offline") return ["Waits for a connection"];
  if (batch !== undefined) return [batch];
  if (state === "reading") {
    return [
      ...(reading > 0 ? [`Reading ${reading} now`] : []),
      ...(needYou > 0 ? [`${needYou} need you`] : []),
    ];
  }
  return [
    ...(reading > 0 ? [`Reading ${plural(reading, "label", "labels")}`] : []),
    ...(menuMatches > 0
      ? [plural(menuMatches, "menu match", "menu matches")]
      : []),
  ];
};

/**
 * "4 to finish Reading 1 label · 2 menu matches" (W1-9, FR-7): the row's
 * visible text in order, the count over its sub line (F-30 keeps the sub
 * line in the name; F-73, QACHECK-1, keeps it the run the screen shows).
 */
export const toFinishAria = (count: number, parts: readonly string[]): string =>
  [toFinishLabel(count), parts.join(" · ")].filter((p) => p !== "").join(" ");

/**
 * MC-tofinish-row (ADD-64, RSH-5, PLC-87; Landing `toFinish*`): the page
 * row to To finish — the inbox tile (FI1-9), `n to finish` over a sub line
 * that names the breakdown, and a chevron, on the card tone with no outline
 * (it is a row, not a card). Pressed (HOM-10), the row takes the raised fill
 * and the tile the `sel` one. A link (R8 §2 "Page rows"). Renders nothing at
 * 0 with no batch: nothing waits, so there is no door. The shelf passes
 * `/to-finish?cellar=<id>`; Home leaves `href` out for all of them.
 */
export function ToFinishRow({
  count,
  href = "/to-finish",
  className,
  state = "idle",
  reading,
  menuMatches,
  needYou,
  batch,
  rest,
}: ToFinishRowProps) {
  const left = Number.isFinite(count) ? Math.max(0, count) : 0;
  if (left === 0 && batch === undefined && rest === undefined) return null;
  const parts = toFinishParts({ state, reading, menuMatches, needYou, batch });
  // Nothing left but the batch: its words are the row's.
  const title =
    left > 0
      ? toFinishLabel(left)
      : ((batch === undefined ? rest : undefined) ?? parts.shift() ?? "");
  return (
    <Link
      href={href}
      underline="none"
      data-slot="to-finish-row"
      data-state={state}
      aria-label={
        parts.length === 0
          ? undefined
          : left > 0
            ? toFinishAria(left, parts)
            : `${title} ${parts.join(" · ")}`
      }
      className={cn(
        "group t-body flex min-h-14 items-center gap-3 rounded-md bg-card px-4 py-2 text-ink outline-none transition-colors focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised",
        className,
      )}
    >
      <span
        aria-hidden
        data-slot="to-finish-tile"
        className="flex size-10 shrink-0 items-center justify-center rounded-[6px] bg-raised text-ink-2 transition-colors group-active:bg-sel"
      >
        {state === "reading" || (batch && state !== "offline") ? (
          <Spinner className="size-5" />
        ) : (
          <Inbox className="size-6" strokeWidth={1.75} />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="tabular truncate">{title}</span>
        {parts.length > 0 && (
          <span
            data-slot="to-finish-sub"
            className="t-cap tabular truncate text-ink-2"
          >
            {parts.join(" · ")}
          </span>
        )}
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-3" />
    </Link>
  );
}

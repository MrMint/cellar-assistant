import type { ReactNode } from "react";
import { Link } from "@/components/app/Link";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { cn } from "@/lib/utils";

export type CellarSegment = "cellars" | "bar";

/**
 * The Cellar tab's switch (D1), as the Cellars boards draw it: your
 * **Cellars**, and **Your bar** — recipes, reached from here (and from the
 * Recipes section of search). A door one way: the Recipes boards draw no
 * switch, and light More there, not Cellars (FR-5 amended, F-139, F-171).
 *
 * Links, not a `SegmentedControl`: each segment is a page with its own URL,
 * Back and deep link, so it is navigation (`aria-current`), not a radio
 * choice inside one page (and this stays a server component). The board's
 * a11y table draws toggle buttons with `aria-pressed`; `aria-pressed` is not
 * allowed on a link, and a page door is a link (RA-17 (1)), so the current
 * page is `aria-current="page"` (A11Y-13, answered in the cellars PR).
 *
 * It wears the segmented control's exact classes (`app/SegmentedControl.tsx`,
 * KIT § 2-3: the 46 card strip outlined as a group in `edge-2` for 3:1
 * (A11Y-2), 44 `t-head` segments at r7, the current one `sel` with an inset
 * 1 px ink ring in ink (A11Y-13), the rest ink-3, the act-ink inset outline
 * on focus), so the two are the same switch to the eye (visual audit 7).
 * Change one, change both.
 *
 * X04 grows this into the cellar switcher plus Collection · Open · Finished ·
 * Bar; until then it is the two pages that exist.
 */
export const CELLAR_SEGMENTS: readonly {
  key: CellarSegment;
  label: string;
  href: string;
}[] = [
  { key: "cellars", label: "Cellars", href: "/cellars" },
  { key: "bar", label: "Recipes", href: "/recipes" },
];

export function CellarSegments({
  current,
  className,
}: {
  current: CellarSegment;
  className?: string;
}) {
  return (
    <nav
      aria-label="Cellars or Recipes"
      data-slot="cellar-segments"
      className={cn(
        "inline-flex h-[46px] w-full items-stretch rounded-md border border-edge-2 bg-card sm:max-w-80",
        className,
      )}
    >
      {CELLAR_SEGMENTS.map((segment) => {
        const active = segment.key === current;
        return (
          <Link
            key={segment.key}
            href={segment.href}
            underline="none"
            aria-current={active ? "page" : undefined}
            className={cn(
              "t-head flex h-11 min-w-0 flex-1 items-center justify-center rounded-segment px-3 outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2",
              active
                ? "bg-sel text-ink inset-ring inset-ring-ink"
                : "text-ink-3 active:bg-raised",
            )}
          >
            {segment.label}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * The desktop header's part (MC-header, DSA-62): "Cellars", the Cellars ·
 * Recipes segment beside it, the outlined New cellar, and the header search
 * on Cellars ("Search your cellars"). The segment sits right after the
 * title, in the header's `beside` slot (F-147, F-45).
 */
export function CellarsDesktopHeader({
  current,
  actions,
}: {
  current: CellarSegment;
  actions?: ReactNode;
}) {
  return (
    <DesktopHeaderContent
      title={current === "cellars" ? "Cellars" : "Recipes"}
      beside={
        <CellarSegments
          current={current}
          className="w-auto shrink-0 sm:max-w-none [&>a]:flex-none [&>a]:px-5"
        />
      }
      actions={actions}
      search={
        current === "cellars"
          ? { scope: "bottles", placeholder: "Search your cellars" }
          : // R-534: the page's own field searches the recipes.
            null
      }
    />
  );
}

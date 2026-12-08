/**
 * The Me hub's row and section (Shell-Home Me), shared by the server hub,
 * its loading shell and the client "Your taste" block. A row that opens a
 * page is a whole-row link with a quiet chevron (RA-17 (1)).
 */
import type { ReactNode } from "react";
import {
  type AppIcon,
  ChevronRight,
  ICON_STROKE,
} from "@/components/app/icons";
import { ListRow } from "@/components/app/Page";
import { cn } from "@/lib/utils";
import { PressLink } from "./PressLink";

export const Chevron = () => (
  <ChevronRight
    aria-hidden
    className="size-5 text-glyph"
    strokeWidth={ICON_STROKE}
  />
);

/** The row's glyph, in a 40 well. */
export const Well = ({ icon: Icon }: { icon: AppIcon }) => (
  <span className="flex size-10 items-center justify-center rounded-md bg-raised text-glyph">
    <Icon aria-hidden className="size-5" strokeWidth={ICON_STROKE} />
  </span>
);

export type MeLink = {
  label: string;
  href: string;
  icon: AppIcon;
  /** The second line ("3 friends · 1 sent", "November"). */
  description?: string;
};

export function MeLinkRow({ label, href, icon, description }: MeLink) {
  return (
    <ListRow
      leading={<Well icon={icon} />}
      title={
        <PressLink href={href} overlay underline="none" className="text-ink">
          {label}
        </PressLink>
      }
      description={description === "" ? undefined : description}
      trailing={<Chevron />}
    />
  );
}

/**
 * A titled block of rows: the board's bold head ("Friends 3", "Your taste",
 * "Account"), an optional count beside it, then the rows in one card.
 */
/** The board section title (FI1-14, Shell-Home `.h-m`): 22/26, light, in ink. */
export const ME_SECTION_HEAD =
  "m-0 text-[22px] leading-[26px] font-light tracking-[-0.01em] text-ink";

export function MeSection({
  id,
  label,
  count,
  className,
  children,
}: {
  id: string;
  label: string;
  count?: number | null;
  className?: string;
  children: ReactNode;
}) {
  const headId = `me-${id}`;
  return (
    <section
      aria-labelledby={headId}
      data-slot="me-section"
      data-section={id}
      className={cn("flex flex-col gap-2", className)}
    >
      <div className="flex items-baseline gap-2 px-1">
        <h2 id={headId} className={ME_SECTION_HEAD}>
          {label}
        </h2>
        {count !== undefined && count !== null && count > 0 && (
          <span
            data-slot="me-section-count"
            className="t-cap tabular text-ink-2"
          >
            {count}
          </span>
        )}
      </div>
      <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-md border border-edge bg-card">
        {children}
      </div>
    </section>
  );
}

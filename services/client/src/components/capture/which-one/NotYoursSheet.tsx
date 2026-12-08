"use client";

import { BottomSheet } from "@/components/app/BottomSheet";
import { Lock } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import type { NotYours } from "./not-yours";

/**
 * Capture-Camera `not-yours` (ADD-30): ＋ on a cellar the viewer may not add
 * to. A sheet over that cellar's page, not a dead end: a lock in a disc, `<cellar>
 * is <owner>'s`, `Only <owner> adds bottles here.`, a solid `Add to <your
 * cellar>` and `Close`, which goes back to the cellar.
 */
export function NotYoursSheet({
  sheet,
  closeHref,
}: {
  sheet: NotYours;
  /** Where Close goes: the cellar behind. */
  closeHref: string;
}) {
  // Not dismissible: the only ways off are its two doors, both links (the
  // page behind can file nothing, so a bare scrim tap would strand you).
  return (
    <BottomSheet
      open
      onOpenChange={() => {}}
      dismissible={false}
      title={sheet.title}
      hideTitle
    >
      <div
        data-slot="not-yours"
        className="flex flex-col items-center gap-2 pt-2 pb-4 text-center"
      >
        <span
          aria-hidden
          className="mb-1 flex size-14 items-center justify-center rounded-full bg-raised text-ink-2"
        >
          <Lock className="size-7" />
        </span>
        <h2 className="m-0 text-[24px] leading-[28px] font-light tracking-[-0.015em] text-ink">
          {sheet.title}
        </h2>
        <p className="t-body m-0 text-ink-2">{sheet.body}</p>
        {/* F-28 (FI1-6): the solid spans the sheet; Close keeps a boundary
            in ink (W1-12, FR-1). */}
        <div className="mt-3 flex flex-col items-stretch gap-2 self-stretch">
          {sheet.addHref !== undefined && (
            <Button asChild className="w-full">
              <Link
                href={sheet.addHref}
                underline="none"
                onClick={() => feedback("press")}
              >
                {sheet.addText}
              </Link>
            </Button>
          )}
          <Button variant="outline" className="self-center text-ink" asChild>
            <Link
              href={closeHref}
              underline="none"
              onClick={() => feedback("press")}
            >
              Close
            </Link>
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}

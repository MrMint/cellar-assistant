"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/app/BottomSheet";
import { ConfirmSheet } from "@/components/app/ConfirmSheet";
import {
  Add,
  Cellar,
  Check,
  ChevronDown,
  Recipe,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { useNavigate } from "@/components/app/useNavigate";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

export type AddableCellar = {
  readonly id: string;
  readonly name: string;
  /** Bottles still in it (`Cellar.itemCount`); the row's meta line. */
  readonly itemCount?: number;
  /** What the count calls them (`cellarNoun`): one kind is bottles or bags. */
  readonly noun?: "items" | "bottles" | "bags";
  /** Opened and not finished (`Cellar.dashboard.openCount`). */
  readonly openCount?: number;
  /** The viewer's home cellar (`home-cellar.ts`): capture's default (FR-27). */
  readonly home?: boolean;
};

const SINGULAR = { items: "item", bottles: "bottle", bags: "bag" } as const;

/**
 * A picker row's meta line in the boards' `cellarLine` words (ADD-58,
 * H5-69, H5-135): "27 bottles · 5 open", "1 bottle", or "Empty". No open part
 * when nothing is open.
 */
export const cellarMeta = (cellar: AddableCellar): string | null => {
  if (cellar.itemCount === undefined) return null;
  if (cellar.itemCount === 0) return "Empty";
  const noun = cellar.noun ?? "bottles";
  const count = `${cellar.itemCount} ${cellar.itemCount === 1 ? SINGULAR[noun] : noun}`;
  const open = cellar.openCount ?? 0;
  return open > 0 ? `${count} · ${open} open` : count;
};

/**
 * The kit's `row-pick` mark (ADD-58): a 22 px radio, a 1.5 px `ink-3` ring
 * off, teal with an `on-act` check on.
 */
function PickMark({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      data-slot="pick-mark"
      data-state={on ? "on" : "off"}
      className={cn(
        "flex size-[22px] shrink-0 items-center justify-center rounded-full",
        on ? "bg-act text-on-act" : "ring-[1.5px] ring-ink-3 ring-inset",
      )}
    >
      {on && <Check className="size-3 stroke-[2.5]" />}
    </span>
  );
}

const rowClass =
  "flex min-h-14 w-full items-center gap-4 rounded-lg px-2 text-left outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 active:bg-raised motion-reduce:active:scale-100";

/**
 * Where the new bottle goes (X05: defaulted, not asked — the last one used,
 * else the most recently active one). Capture-Camera 29: the camera's title
 * is a button, "Add to Tosa HQ ▾", which opens the "Add to" sheet: each
 * cellar, "Don't add to a cellar" (no bottle kept), and New cellar.
 */
export function CellarPicker({
  cellars,
  value,
  onValueChange,
  allowNone = true,
  leaveWarning,
  className,
}: {
  cellars: readonly AddableCellar[];
  value: string | null;
  onValueChange: (cellarId: string | null) => void;
  allowNone?: boolean;
  /**
   * F-61 (CC-5): set while a bottle is half typed. New cellar then asks
   * before it leaves the page, saying this, instead of linking straight out.
   */
  leaveWarning?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const navigate = useNavigate();
  const current = cellars.find((cellar) => cellar.id === value);
  const title =
    current === undefined ? "Add to the catalog" : `Add to ${current.name}`;
  const choose = (next: string | null) => {
    feedback("detent");
    onValueChange(next);
    setOpen(false);
  };
  return (
    <>
      <button
        type="button"
        data-slot="cellar-picker"
        aria-haspopup="dialog"
        onClick={() => {
          feedback("press");
          setOpen(true);
        }}
        className={cn(
          "inline-flex min-h-[44px] min-w-0 max-w-full items-center gap-1 rounded-lg border border-edge-2 px-[12px] text-ink outline-none transition-transform duration-(--ca-dur-micro) focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:scale-97 motion-reduce:active:scale-100",
          className,
        )}
      >
        <span className="t-head line-clamp-1 min-w-0 break-all @max-[15rem]:line-clamp-2 @max-[15rem]:break-words">
          {title}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-ink-2" />
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title="Add to">
        <div role="listbox" aria-label="Add to" className="flex flex-col pb-2">
          {cellars.map((cellar) => {
            const meta = cellarMeta(cellar);
            return (
              <button
                key={cellar.id}
                type="button"
                role="option"
                aria-selected={cellar.id === value}
                className={rowClass}
                onClick={() => choose(cellar.id)}
              >
                <Cellar aria-hidden className="size-5 shrink-0 text-glyph" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="t-body min-w-0 truncate text-ink">
                    {cellar.name}
                  </span>
                  {meta !== null && (
                    <span className="t-cap text-ink-2 tabular-nums">
                      {meta}
                    </span>
                  )}
                </span>
                <PickMark on={cellar.id === value} />
              </button>
            );
          })}
          {allowNone && (
            <button
              type="button"
              role="option"
              aria-selected={value === null}
              className={rowClass}
              onClick={() => choose(null)}
            >
              <Recipe aria-hidden className="size-5 shrink-0 text-glyph" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="t-body text-ink">
                  Don&rsquo;t add to a cellar
                </span>
                <span className="t-cap text-ink-2">Just the catalog</span>
              </span>
              <PickMark on={value === null} />
            </button>
          )}
          <div className="my-2 border-hair border-t" />
          {leaveWarning === undefined ? (
            <Link
              href="/cellars/add"
              underline="none"
              className={rowClass}
              onClick={() => feedback("press")}
            >
              <Add aria-hidden className="size-5 shrink-0 text-act-ink" />
              <span className="t-head text-ink">New cellar</span>
            </Link>
          ) : (
            <button
              type="button"
              className={rowClass}
              onClick={() => {
                feedback("press");
                setLeaving(true);
              }}
            >
              <Add aria-hidden className="size-5 shrink-0 text-act-ink" />
              <span className="t-head text-ink">New cellar</span>
            </button>
          )}
        </div>
      </BottomSheet>
      {/* On top of "Add to", not in its place: both go with the page, so
          neither sheet's history entry undoes the navigation (F-36). */}
      <ConfirmSheet
        open={leaving}
        onOpenChange={setLeaving}
        title="Leave this bottle?"
        description={leaveWarning}
        cancelLabel="Keep editing"
        confirmLabel="Leave"
        onConfirm={() => navigate.push("/cellars/add")}
      />
    </>
  );
}

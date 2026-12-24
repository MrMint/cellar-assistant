"use client";

import { usePathname } from "next/navigation";
import { type FocusEvent, type MouseEvent, useState } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HapticOverlay } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { Keyboard } from "./icons";
import { Link } from "./Link";
import {
  ADD_KEYS,
  activeTab,
  LEADING_TABS,
  ME_TAB,
  type Tab,
  type TabKey,
  TRAILING_TABS,
} from "./nav";
import { useLitTab } from "./nav-history";
import { KeyTooltip } from "./overlays/Kbd";
import { KeysDialog } from "./overlays/KeysDialog";
import { PRESS_CLASS, pressFeedback } from "./overlays/press";
import { CaptureButton, MeTab, useTabTap } from "./TabBar";

/**
 * A rail item (Home-desktop § The rail): 72 × 64, a 24 glyph in a 56 × 32
 * tag over the 11/14 label. Hover fills the tag `raised` and inks the item;
 * pressed fills it `sel`; focus is the 2 px ring.
 */
const ITEM_CLASS =
  "group/rail t-micro relative flex h-16 w-18 flex-col items-center justify-center gap-1 rounded-lg outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const TAG_CLASS =
  "flex h-8 w-14 items-center justify-center rounded-md group-hover/rail:bg-raised group-active/rail:bg-sel";

/**
 * R-604: a dialog that closes hands focus back to what opened it, and the
 * tooltip would open there and stay. It is for a focus the keyboard gave.
 */
const quietFocus = (event: FocusEvent<HTMLElement>) => {
  if (!event.currentTarget.matches(":focus-visible")) event.preventDefault();
};

function RailLink({
  tab,
  active,
  onTap,
}: {
  tab: Tab;
  active: boolean;
  onTap: (event: MouseEvent<HTMLAnchorElement>, tab: Tab) => void;
}) {
  const Icon = tab.icon;
  return (
    <KeyTooltip label={tab.label} keys={tab.keys}>
      <Link
        href={tab.href}
        underline="none"
        aria-current={active ? "page" : undefined}
        data-active={active ? "" : undefined}
        {...pressFeedback()}
        onClick={(event) => onTap(event, tab)}
        className={cn(
          ITEM_CLASS,
          PRESS_CLASS,
          active ? "font-bold text-ink" : "text-ink-3",
        )}
      >
        <span className={cn(TAG_CLASS, active && "bg-sel")}>
          <Icon
            aria-hidden
            className="size-6"
            strokeWidth={active ? 2.25 : 1.75}
          />
        </span>
        <span>{tab.label}</span>
        <HapticOverlay />
      </Link>
    </KeyTooltip>
  );
}

/**
 * Me at the rail's foot, lit as the other items are (F-59, WALK-B-18): on
 * /me and its pages the avatar sits in the same filled `sel` tag the lit
 * Home, Cellars, Lists and Map get, not only a darker ring.
 */
function RailMe({
  active,
  onTap,
}: {
  active: boolean;
  onTap: (event: MouseEvent<HTMLAnchorElement>, tab: Tab) => void;
}) {
  return (
    <span data-slot="rail-me" className="relative flex justify-center">
      {active && (
        <span
          aria-hidden
          data-slot="rail-me-lit"
          className="absolute top-1 left-1/2 h-9 w-14 -translate-x-1/2 rounded-md bg-sel"
        />
      )}
      <MeTab active={active} onTap={onTap} />
    </span>
  );
}

/** H-116: the rail's Keys entry, which opens the keys dialog (`?`). */
function KeysButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <KeyTooltip label="Keys" keys="?">
        <button
          type="button"
          aria-haspopup="dialog"
          {...pressFeedback()}
          onFocus={quietFocus}
          onClick={() => setOpen(true)}
          className={cn(ITEM_CLASS, PRESS_CLASS, "text-ink-3")}
        >
          <span className={TAG_CLASS}>
            <Keyboard aria-hidden className="size-6" strokeWidth={1.75} />
          </span>
          <span>Keys</span>
          <HapticOverlay />
        </button>
      </KeyTooltip>
      <KeysDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/**
 * The rail's lit item (F-29, FI-3). The rail carries Me, so /me and its
 * children light Me, even when pushed from a tab: the phone bar keeps the
 * origin lit only because it has no Me. A tab tapped on the way out
 * (`tapped` differs from the route's `lit`) still lights at once.
 */
export function railTab(
  pathname: string,
  tapped: TabKey | undefined,
  lit: TabKey | undefined,
): TabKey | undefined {
  return activeTab(pathname) === ME_TAB.key && tapped === lit
    ? ME_TAB.key
    : tapped;
}

/**
 * From `md` up (KIT § 3 Desktop): the 88 rail that replaces the tab bar —
 * Home, Cellars, Add (neutral, 48 × 44), Lists, Map, and Me at the foot
 * (RA-20; its redesign is `desk`'s).
 * Each item is 64 wide with its label always shown, and names its key in a
 * tooltip after 400 ms. It never moves.
 */
export function SideRail({ className }: { className?: string }) {
  const { active: tapped, onTap } = useTabTap();
  const pathname = usePathname() ?? "/";
  const active = railTab(pathname, tapped, useLitTab(pathname));
  const item = (tab: Tab) => (
    <RailLink
      key={tab.key}
      tab={tab}
      active={tab.key === active}
      onTap={onTap}
    />
  );

  return (
    <TooltipProvider>
      <nav
        aria-label="Main"
        data-slot="side-rail"
        className={cn(
          "touch-none-select flex w-22 shrink-0 flex-col items-center gap-1 border-hair border-r bg-surface-1 py-4",
          className,
        )}
      >
        {LEADING_TABS.map(item)}
        <span className="flex h-16 w-18 flex-col items-center justify-center gap-0.5">
          {/* H5-192: Add renders in the rail's own tree. Since F-206 the
              server read of where you are touches no clock, so the
              prerender leaves no hole here and needs no boundary. */}
          <KeyTooltip label="Add" keys={ADD_KEYS}>
            <CaptureButton variant="rail" onFocus={quietFocus} />
          </KeyTooltip>
          <span aria-hidden className="t-micro text-ink-3">
            Add
          </span>
        </span>
        {TRAILING_TABS.map(item)}
        <div className="mt-auto flex flex-col items-center gap-1">
          <KeysButton />
          <RailMe active={active === ME_TAB.key} onTap={onTap} />
        </div>
      </nav>
    </TooltipProvider>
  );
}

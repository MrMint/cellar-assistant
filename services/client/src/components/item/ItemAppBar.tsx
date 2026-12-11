"use client";

import { type ComponentProps, forwardRef, useEffect, useState } from "react";
import { AppBar, type AppBarAction } from "@/components/app/AppBar";
import { ChevronLeft, More, ShareOut } from "@/components/app/icons";
import { canGoBack } from "@/components/app/nav-history";
import { useNavigate } from "@/components/app/useNavigate";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { ItemShareSheet } from "./ItemShare";

export type ItemAppBarProps = {
  /** Where Back goes on a cold deep link (no in-app page behind this one). */
  parent: string;
  /** A visible title (the edit page); the item page leaves it to the hero. */
  title?: string;
  /** The cellar the page is in: Back's name over a photo. */
  cellarName?: string;
  itemName?: string;
  /** Share this item (the edit page): opens the share sheet with its QR. */
  share?: { itemId: string; itemType: ApiItemType };
  /**
   * The item page's menu disc: when set, the bar's one action is `⋯`, and
   * below `md` the bar floats over the hero photo as glass discs.
   */
  onMore?: () => void;
  /**
   * The item page with no photo (CEL-67): the hero is bare, so the discs sit
   * on the page and take a card fill with a 3:1 ring (A9) instead of glass.
   */
  bare?: boolean;
};

/** The hero's title, which the compact bar takes over once it scrolls away. */
const HERO_TITLE = '[data-testid="item-hero"] h1';

/**
 * ITM-8: true once the hero's title has scrolled up under the bar. Watches
 * the title against the viewport's top 56 px, so it needs no scroll handler.
 */
export function useTitleGone(enabled: boolean): boolean {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const title = document.querySelector(HERO_TITLE);
    if (title === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry === undefined) return;
        setGone(
          !entry.isIntersecting &&
            entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) + 56,
        );
      },
      { rootMargin: "-56px 0px 0px 0px" },
    );
    observer.observe(title);
    return () => observer.disconnect();
  }, [enabled]);
  return enabled && gone;
}

/**
 * The item and edit pages' header (N26): a real Back, the old crumbs from
 * `md` up (`generateBreadcrumbs`, unchanged) and one trailing action.
 *
 * On the item page that action is the menu disc (Cellars-Pour's menu, with
 * Share in it), and on a phone the bar is the hero's glass discs (KIT § 2
 * "Top bar and discs"). From `md` it is the plain bar with the crumbs.
 *
 * No title on the item page: the hero under it carries the name as the
 * page's heading, and a second heading with the same name would only be
 * read twice.
 *
 * On a phone the item page's bar is sticky (ITM-8, ITM-9, ITM-76, ITM-97):
 * at the top, two 44 discs over the hero (glass over a photo; a card fill
 * with a 3:1 ring on a bare hero, A9); once the hero's title scrolls away it
 * becomes the board's compact 44 px bar — the page colour at 92 % with a
 * blur, the discs' fills gone, and the item's name beside Back. The discs
 * never sit bare on the content below.
 */
export function ItemAppBar({
  parent,
  title,
  cellarName,
  itemName,
  share,
  onMore,
  bare = false,
}: ItemAppBarProps) {
  const desktop = useMediaQuery(breakpointUp("md"));
  const [sharing, setSharing] = useState(false);
  const floating = onMore !== undefined && !desktop;
  const compact = useTitleGone(floating);

  const action: AppBarAction | undefined =
    onMore !== undefined
      ? { label: "More actions", icon: More, onSelect: onMore }
      : share !== undefined
        ? { label: "Share", icon: ShareOut, onSelect: () => setSharing(true) }
        : undefined;

  const bar = (
    <AppBar
      title={
        // FI2-2: the edit page's compact bar title (Cellars-Pour `edit`,
        // 22/26 light, t-section), not the pushed page's 28/32 screen title.
        title === undefined ? undefined : (
          <h1
            data-slot="item-bar-heading"
            className="t-section m-0 truncate text-ink"
          >
            {title}
          </h1>
        )
      }
      parent={parent}
      backLabel={
        floating && cellarName !== undefined ? `Back to ${cellarName}` : "Back"
      }
      tone={floating ? "photo" : "page"}
      actions={[action]}
      // F-78 (WALK-B-24): the bar sits in the scroller's 16 px padding
      // (-mt-4), so 16 puts Back at y = 16, AppBar's sticky Back (pt-4).
      className={
        floating
          ? "px-1 pt-[calc(env(safe-area-inset-top)+16px)] transition-[padding] duration-(--ca-dur-short) ease-standard"
          : undefined
      }
    />
  );

  return (
    <>
      {floating ? (
        <div
          data-slot="item-bar"
          data-compact={compact ? "" : undefined}
          data-bare={bare && !compact ? "" : undefined}
          className={cn(
            // h-0 in the column: -mt-4 lifts it into the scroller's padding and -top-4
            // sticks it there (sticky stops at the padding edge), -mb-2
            // hands back what the column's 24 px gap adds after it.
            "sticky -top-4 z-20 -mx-4 -mt-4 -mb-2 h-0",
            // Bare hero: the discs sit on the page, outlined and unfilled like
            // AppBar's Back (F-69, WALK-A-4; A9: a 3:1 ring in light).
            "data-[bare]:[&_[data-slot=glass-disc]]:bg-transparent data-[bare]:[&_[data-slot=glass-disc]]:text-ink data-[bare]:[&_[data-slot=glass-disc]]:shadow-[inset_0_0_0_1px_var(--color-edge-2)] data-[bare]:[&_[data-slot=glass-disc]]:backdrop-blur-none",
            // Compact: the bar is the surface; the discs lose their fill.
            "data-[compact]:[&_[data-slot=app-bar]]:pt-[env(safe-area-inset-top)] data-[compact]:[&_[data-slot=glass-disc]]:bg-transparent data-[compact]:[&_[data-slot=glass-disc]]:text-ink data-[compact]:[&_[data-slot=glass-disc]]:shadow-none data-[compact]:[&_[data-slot=glass-disc]]:backdrop-blur-none",
          )}
        >
          <div
            aria-hidden
            data-slot="item-bar-surface"
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top)+44px)] bg-background/92 backdrop-blur-[20px] transition-opacity duration-(--ca-dur-short) ease-standard",
              compact ? "opacity-100" : "opacity-0",
            )}
          />
          {bar}
          <p
            aria-hidden
            data-slot="item-bar-title"
            className={cn(
              "pointer-events-none absolute top-[env(safe-area-inset-top)] right-14 left-14 z-10 flex h-11 items-center truncate font-medium text-[17px] text-ink leading-[22px] transition-[opacity,translate] duration-(--ca-dur-short) ease-standard",
              compact ? "opacity-100" : "translate-y-1.5 opacity-0",
            )}
          >
            <span className="truncate">{itemName}</span>
          </p>
        </div>
      ) : (
        bar
      )}
      {share !== undefined && onMore === undefined && (
        <ItemShareSheet
          open={sharing}
          onOpenChange={setSharing}
          itemId={share.itemId}
          itemType={share.itemType}
          itemName={itemName ?? title ?? "This drink"}
        />
      )}
    </>
  );
}

/**
 * F-128 (W-b-16, FR-10): the desktop header's Back and More are one control
 * style: worded, 44 tall, a 6 px pill with the secondary's 1 px edge-2
 * outline (3:1), ink. A glyph is never a control's only label (§ 3.4), so
 * neither is a bare disc. The place page's "‹ Map" and ⋯ take the same.
 */
export const HEADER_CONTROL =
  "t-head inline-flex h-11 shrink-0 items-center rounded-md border border-edge-2 bg-transparent text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring active:bg-raised";

/**
 * DSA-86 (Cellars-desktop `item`): the desktop header's Back, a chevron and
 * "Back", named for where it goes ("Back to Home Cellar"); the title beside
 * it is the cellar. History Back when there is a page behind this one, else
 * the page's parent (a cold deep link). No breadcrumb trail (L5, A113).
 */
export function ItemDesktopBack({
  parent,
  label = "Back",
}: {
  parent: string;
  label?: string;
}) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(HEADER_CONTROL, "-ml-1 gap-1 pr-3 pl-2")}
      onClick={() => {
        if (canGoBack()) navigate.back();
        else navigate.push(parent);
      }}
    >
      <ChevronLeft aria-hidden className="size-5" />
      Back
    </button>
  );
}

/**
 * DSA-89: the desktop header's menu button, drawn outlined with its word,
 * "··· More" (Cellars-desktop `item`), not a bare disc. The popover's
 * trigger, so it forwards its ref and props.
 */
export const ItemMoreButton = forwardRef<
  HTMLButtonElement,
  ComponentProps<"button">
>(function ItemMoreButton({ className, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      aria-haspopup="menu"
      {...props}
      className={cn(HEADER_CONTROL, "gap-2 px-4", className)}
    >
      <More aria-hidden className="size-5" />
      More
    </button>
  );
});

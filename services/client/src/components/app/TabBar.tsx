"use client";

import * as navigation from "next/navigation";
import {
  type ComponentProps,
  type MouseEvent,
  useEffect,
  useState,
} from "react";
import { captureHrefFor, useWhere } from "@/components/capture/where";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { Link, type LinkProps } from "./Link";
import {
  barTabFor,
  CAPTURE_HREF,
  CaptureIcon,
  LEADING_TABS,
  ME_TAB,
  type Tab,
  type TabKey,
  TRAILING_TABS,
} from "./nav";
import { useLitTab } from "./nav-history";
import { useOpenAdd } from "./overlays/app-keys";
import { PRESS_CLASS, pressFeedback } from "./overlays/press";
import { badgeCount, meLabel, useShellViewer } from "./overlays/ShellViewer";
import { UserAvatar } from "./UserAvatar";
import { useNavigate } from "./useNavigate";

/** The shell's inner scroller (`AppShell`), which re-tap scrolls to the top. */
export const SCROLLER_SELECTOR = "[data-app-scroller]";

/** A click that opens elsewhere (new tab/window) rather than navigating here. */
export const opensElsewhere = (event: MouseEvent<HTMLAnchorElement>): boolean =>
  event.button !== 0 ||
  event.metaKey ||
  event.ctrlKey ||
  event.shiftKey ||
  event.altKey;

/**
 * Re-tapping the active tab (D26): scroll its page to the top first; already
 * at the top, pop to the tab's root; already at the root, go where the tab's
 * `rootTap` says (Home: search, X10). Returns whether it handled the tap.
 */
export function handleActiveTabTap(
  tab: Tab,
  pathname: string,
  navigate: (href: string) => void,
  scroller: Element | null = typeof document === "undefined"
    ? null
    : document.querySelector(SCROLLER_SELECTOR),
): boolean {
  if (scroller !== null && scroller.scrollTop > 0) {
    scroller.scrollTo({ top: 0, behavior: "smooth" });
    return true;
  }
  if (pathname !== tab.href) {
    navigate(tab.href);
    return true;
  }
  if (tab.rootTap !== undefined) {
    navigate(tab.rootTap);
    return true;
  }
  return false;
}

/**
 * The lit tab, set the moment a tab is tapped (N12) rather than when the next
 * route finishes loading, and corrected by the route once it lands. A pushed
 * page keeps the tab it was opened from (`useLitTab`, WALK-2).
 */
export function useOptimisticTab(): [
  TabKey | undefined,
  (key: TabKey) => void,
] {
  const pathname = navigation.usePathname() ?? "/";
  // DSB-21: a query change is a route change too (`/map?list=` lights Lists,
  // not the Map a moment ago tapped), so the tapped tab resets on either.
  // Read off the module object: a test that mocks next/navigation without
  // useSearchParams (HeaderBar.test, H5C-adda-5) still loads the bar.
  const search = navigation.useSearchParams?.()?.toString() ?? "";
  const [pending, setPending] = useState<TabKey | undefined>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on every route change, which is what pathname and the query signal.
  useEffect(() => setPending(undefined), [pathname, search]);
  const lit = useLitTab(pathname);
  return [pending ?? lit, setPending];
}

function TabLink({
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
    <Link
      href={tab.href}
      underline="none"
      aria-current={active ? "page" : undefined}
      data-active={active ? "" : undefined}
      {...pressFeedback()}
      onClick={(event) => onTap(event, tab)}
      className={cn(
        "t-micro relative flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring",
        PRESS_CLASS,
        active ? "font-bold text-ink" : "text-ink-3",
      )}
    >
      {/* The current tab sits in a `sel` pill with a 1 px inset `ink` ring,
          the selection standard (kit-rules tab-bar, Q-16). */}
      <span
        data-slot="tab-pill"
        className={cn(
          "flex h-8 w-14 shrink-0 items-center justify-center rounded-full",
          active && "bg-sel ring-1 ring-ink ring-inset",
        )}
      >
        <Icon
          aria-hidden
          className="size-6"
          strokeWidth={active ? 2.25 : 1.75}
        />
      </span>
      {/* At large text the label wraps to two lines, never truncates (L9). */}
      <span className="max-w-full text-center break-words">{tab.label}</span>
      <HapticOverlay />
    </Link>
  );
}

/**
 * ＋ (RA-19 (1), RA-20): neutral — a `raised` fill in a 1.5 px `ink-3` ring
 * with an `ink` glyph, `sel` while pressed; teal on a page always means that
 * page's one primary, and ＋ is not it. 52 × 44 in the bar, 48 × 44 on the
 * rail (A11Y-11). A link straight into the full-screen capture surface (X06),
 * prefetched at pointerdown like every tab (X24). It carries where you are
 * (MC-where): the cellar you are in or last visited, and the place you are
 * at, so Add opens there rather than in the first cellar (WALK-8, ADD-17).
 *
 * On the rail, once the shell provides `openAdd` (MC-add, L22), Add is a
 * button that opens the Add dialog over the page instead (H5C-seams-2).
 */
export function CaptureButton({
  className,
  variant = "tab",
  ...rest
}: Omit<LinkProps, "href"> & {
  variant?: "tab" | "rail";
}) {
  const where = useWhere();
  const openAdd = useOpenAdd();
  const classes = cn(
    "relative flex items-center justify-center rounded-md bg-raised text-ink outline-none ring-[1.5px] ring-ink-3 ring-inset hover:bg-sel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:bg-sel",
    PRESS_CLASS,
    variant === "tab" ? "h-11 w-13" : "h-11 w-12",
    className,
  );
  if (variant === "rail" && openAdd !== null) {
    return (
      <button
        {...(rest as Omit<ComponentProps<"button">, "type">)}
        type="button"
        aria-label="Add"
        aria-haspopup="dialog"
        aria-keyshortcuts="N"
        data-slot="capture-button"
        {...pressFeedback()}
        onClick={() => {
          feedback("tick");
          openAdd();
        }}
        className={classes}
      >
        <CaptureIcon aria-hidden className="size-6" strokeWidth={2} />
        <HapticOverlay />
      </button>
    );
  }
  return (
    <Link
      {...rest}
      href={captureHrefFor(where, CAPTURE_HREF)}
      underline="none"
      aria-label="Add"
      data-slot="capture-button"
      {...pressFeedback()}
      onClick={() => feedback("tick")}
      className={classes}
    >
      <CaptureIcon aria-hidden className="size-6" strokeWidth={2} />
      <HapticOverlay />
    </Link>
  );
}

/** The friend-request badge on Me's avatar: `bg` digits on `ink` (kit-rules). */
function MeBadge({ requests }: { requests: number }) {
  if (requests <= 0) return null;
  return (
    <span
      aria-hidden
      data-slot="me-badge"
      className="t-micro absolute -top-1 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-ink px-1 font-semibold text-background tabular-nums"
    >
      {badgeCount(requests)}
    </span>
  );
}

/**
 * Me on the desktop rail (RA-20): the viewer's 32 avatar over its label, at
 * the rail's foot, with the badge counting friend requests ("Me, 2 friend
 * requests"). On phones Me is `MeAvatar`, in a tab root's header.
 */
export function MeTab({
  active,
  onTap,
}: {
  active: boolean;
  onTap: (event: MouseEvent<HTMLAnchorElement>, tab: Tab) => void;
}) {
  const viewer = useShellViewer();
  const requests = viewer.requests ?? 0;
  return (
    <Link
      href={ME_TAB.href}
      underline="none"
      aria-label={meLabel(requests)}
      aria-current={active ? "page" : undefined}
      data-active={active ? "" : undefined}
      data-slot="me-tab"
      {...pressFeedback()}
      onClick={(event) => onTap(event, ME_TAB)}
      className={cn(
        "t-micro relative flex min-h-11 w-16 flex-col items-center justify-center gap-0.5 rounded-md py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring",
        PRESS_CLASS,
        active ? "font-semibold text-ink" : "text-ink-3",
      )}
    >
      <span className="relative">
        <UserAvatar
          size="sm"
          displayName={viewer.displayName}
          avatarUrl={viewer.avatarUrl}
          aria-hidden
          className={cn("border", active ? "border-ink" : "border-edge-2")}
        />
        <MeBadge requests={requests} />
      </span>
      <span aria-hidden>{ME_TAB.label}</span>
      <HapticOverlay />
    </Link>
  );
}

/**
 * Me on phones (RA-18 (1), RA-19 (8)): the viewer's 32 avatar at the top
 * right of a tab root, in a 44 target, badged with the friend requests
 * waiting. It pushes `/me`, so the tab it was opened from stays lit.
 * `AppBar` draws it on a `root` bar; a tab root with its own header places
 * it at the end of that header.
 */
export function MeAvatar({ className }: { className?: string }) {
  const viewer = useShellViewer();
  const requests = viewer.requests ?? 0;
  return (
    <Link
      href={ME_TAB.href}
      underline="none"
      aria-label={meLabel(requests)}
      data-slot="me-avatar"
      {...pressFeedback()}
      className={cn(
        "relative flex size-11 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring",
        PRESS_CLASS,
        className,
      )}
    >
      <span className="relative">
        <UserAvatar
          size="sm"
          displayName={viewer.displayName}
          avatarUrl={viewer.avatarUrl}
          aria-hidden
          className="border border-edge-2"
        />
        <MeBadge requests={requests} />
      </span>
      <HapticOverlay />
    </Link>
  );
}

/** The tap handler a tab bar and the rail share. */
export function useTabTap(): {
  active: TabKey | undefined;
  onTap: (event: MouseEvent<HTMLAnchorElement>, tab: Tab) => void;
} {
  const pathname = navigation.usePathname() ?? "/";
  const navigate = useNavigate();
  const [active, setActive] = useOptimisticTab();
  const onTap = (event: MouseEvent<HTMLAnchorElement>, tab: Tab) => {
    if (opensElsewhere(event)) return;
    if (tab.key === active) {
      if (handleActiveTabTap(tab, pathname, navigate.push)) {
        event.preventDefault();
      }
      return;
    }
    // A tick on change (KIT § 2: "tick on change").
    feedback("tick");
    setActive(tab.key);
  };
  return { active, onTap };
}

/**
 * Phones (below `md`): 64 tall on glass, Home · Cellars · ＋ · Lists · Map
 * (RA-18 (1)). The current tab is ink and weight, the rest ink-3; every
 * control presses to .97. At large text the labels wrap and the bar grows
 * (L9). It never hides on scroll; only the capture surface and the
 * full-screen routes take it away (`AppShell`). `SideRail` is the same set
 * from `md` up, with Me at its foot.
 */
export function TabBar({ className }: { className?: string }) {
  const { active, onTap } = useTabTap();
  const lit = barTabFor(active);

  const tab = (t: Tab) => (
    <TabLink key={t.key} tab={t} active={t.key === lit} onTap={onTap} />
  );
  return (
    <nav
      aria-label="Main"
      data-slot="tab-bar"
      className={cn(
        "touch-none-select relative z-40 shrink-0 border-hair border-t bg-card/90 backdrop-blur-xl",
        // Under the home indicator: AppShell reclaims the safe area the root
        // layout pads, and the bar pads its own content instead.
        "pb-[env(safe-area-inset-bottom)]",
        className,
      )}
    >
      <div className="flex min-h-16 items-center gap-0.5 px-1">
        {LEADING_TABS.map(tab)}
        <div className="flex flex-1 justify-center">
          <CaptureButton />
        </div>
        {TRAILING_TABS.map(tab)}
      </div>
    </nav>
  );
}

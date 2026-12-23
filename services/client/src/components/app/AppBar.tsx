"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { BottomSheet } from "./BottomSheet";
import { IconButton, type IconButtonProps } from "./IconButton";
import { type AppIcon, ChevronLeft, More } from "./icons";
import { Link } from "./Link";
import { canGoBack } from "./nav-history";
import { GlassDisc } from "./overlays/GlassDisc";
import { PRESS_CLASS, pressFeedback } from "./overlays/press";
import { MeAvatar } from "./TabBar";
import { useNavigate } from "./useNavigate";

export type AppBarAction = {
  label: string;
  icon: AppIcon;
} & (
  { href: string; onSelect?: never } | { onSelect: () => void; href?: never }
);

export type AppBarOverflowItem = {
  label: string;
  onSelect: () => void;
  /** Before the label (R-498); a menu gives every line one, or none. */
  icon?: AppIcon;
  /** Danger text; keep Delete last (design §2, detail screens). */
  destructive?: boolean;
};

export type AppBarProps = {
  title?: ReactNode;
  /** One line under a string title, beside Back: "190 rated". */
  meta?: ReactNode;
  /**
   * Where Back goes when there is no in-app page behind this one (a cold
   * open of a deep link). Omit on tab roots: no Back is drawn without either
   * a parent or in-app history.
   */
  parent?: string;
  /**
   * Back's accessible name, naming where it goes ("Back to Lists", H5-32):
   * the boards name the parent. Defaults to "Back".
   */
  backLabel?: string;
  /**
   * A tab root (`/`, `/cellars`, `/tier-lists`, `/map`): never draws Back,
   * even with in-app history behind it (iOS convention — the tab bar is the
   * way out). Its title is the light large title (`t-large`, ADD-73, L34),
   * and the Me avatar closes the bar (RA-18 (1)).
   */
  root?: boolean;
  /**
   * A pushed page drawn with its title large (Shell-Home "Feed", F-137):
   * Back (and any actions) on their own row, the title under it in the
   * large light style. A string title only; ignored over a photo.
   */
  largeTitle?: boolean;
  /** Up to two trailing icon actions; anything more goes in `overflow`. */
  actions?: readonly [AppBarAction?, AppBarAction?];
  /** The `⋯` menu: an action sheet on phones, a dropdown from `md` up. */
  overflow?: readonly AppBarOverflowItem[];
  /**
   * The `⋯` trigger's accessible name, naming whose menu it is ("More for
   * this place", H5-86). Defaults to "More actions".
   */
  overflowLabel?: string;
  /**
   * Ignored (A113, L5): desktop shows Back, not a breadcrumb trail. Kept so
   * the screens that still pass one compile; each screen's stream drops it.
   * @deprecated
   */
  breadcrumbs?: readonly { label: string; href?: string }[];
  /**
   * `photo`: the bar floats over a page hero (KIT § 2 "Top bar and discs"):
   * Back, the actions and ⋯ are 44 glass discs, and the title is for screen
   * readers only (the page sets the name under its photo).
   */
  tone?: "page" | "photo";
  /**
   * On a phone, sticks to the top of the scroller and takes the bar shadow
   * once the content scrolls under it (KIT § 2); a string title is then the
   * small one (R-485).
   */
  sticky?: boolean;
  className?: string;
};

/** A bar's icon control: plain on a surface, a glass disc over a photo. */
function BarButton({
  photo,
  className,
  ...props
}: IconButtonProps & { photo: boolean }) {
  return photo ? (
    <GlassDisc {...props} className={className} />
  ) : (
    <IconButton {...pressFeedback()} {...props} className={className} />
  );
}

/** Whether the scroller holding `ref` has scrolled content under it. */
function useStuck(
  ref: { current: HTMLElement | null },
  enabled: boolean,
): boolean {
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const scroller = ref.current?.closest<HTMLElement>("[data-app-scroller]");
    if (scroller === null || scroller === undefined) return;
    const read = () => setStuck(scroller.scrollTop > 0);
    read();
    scroller.addEventListener("scroll", read, { passive: true });
    return () => scroller.removeEventListener("scroll", read);
  }, [ref, enabled]);
  return stuck;
}

/**
 * The page header (N26): a real Back, a title, at most two actions and a
 * `⋯` overflow. Back uses the in-app history (`navigate.back()`) when there is
 * one and the declared `parent` otherwise, so a deep link opened cold in the
 * standalone PWA never strands the user.
 *
 * The collapsing large title waits for B02; this is the compact bar.
 */
/** Longer than vaul's close animation; only used when no animation end fires. */
const CLOSE_FALLBACK_MS = 600;

export function AppBar({
  title,
  meta,
  parent,
  backLabel = "Back",
  root = false,
  largeTitle = false,
  actions = [],
  overflow = [],
  overflowLabel = "More actions",
  tone = "page",
  sticky = false,
  className,
}: AppBarProps) {
  const photo = tone === "photo";
  const below = largeTitle && !photo && typeof title === "string";
  const headerRef = useRef<HTMLElement | null>(null);
  const stuck = useStuck(headerRef, sticky && !photo);
  const router = useRouter();
  const navigate = useNavigate();
  const desktop = useMediaQuery(breakpointUp("md"));
  const pathname = usePathname();
  const [sheetOpen, setSheetOpen] = useState(false);
  // An overflow item chosen on a phone runs only after the sheet has closed:
  // its action often opens a ConfirmSheet, and a second modal mounting while
  // the first is still closing can leave `pointer-events: none` stuck on body.
  const pending = useRef<(() => void) | null>(null);
  const runPending = useCallback(() => {
    const action = pending.current;
    pending.current = null;
    action?.();
  }, []);
  // Fallback for when no close animation runs (reduced motion, tests): the
  // ref makes a second call a no-op.
  useEffect(() => {
    if (sheetOpen || pending.current === null) return;
    const id = window.setTimeout(runPending, CLOSE_FALLBACK_MS);
    return () => window.clearTimeout(id);
  }, [sheetOpen, runPending]);
  // Read after mount: sessionStorage does not exist on the server, and a
  // Back that appeared only on the client would be a hydration mismatch.
  // `null` until then: unknown.
  const [hasHistory, setHasHistory] = useState<boolean | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read on every route change.
  useEffect(() => setHasHistory(canGoBack()), [pathname]);
  const showBack = !root && (parent !== undefined || hasHistory === true);
  // Until history is known, a page with no `parent` keeps Back's 44 px slot,
  // so the title does not jump right when Back appears after hydration
  // (visual audit 12). Only a cold deep link then gives the slot back.
  const reserveBack = !root && !showBack && hasHistory === null;

  const goBack = () => {
    if (canGoBack()) navigate.back();
    else if (parent !== undefined) navigate.push(parent);
  };
  // A cold deep link's Back is a push to `parent`: start its prefetch at the
  // pointerdown, as every in-app link does (X24). History Back needs none.
  const warmBack = () => {
    if (!canGoBack() && parent !== undefined) router.prefetch(parent);
  };

  const hasMeta = meta !== undefined && meta !== null;
  const trailing = actions.filter((a): a is AppBarAction => a !== undefined);

  return (
    <header
      ref={headerRef}
      data-slot="app-bar"
      data-tone={tone}
      data-stuck={stuck ? "" : undefined}
      className={cn(
        "flex min-h-11 flex-col gap-1",
        photo &&
          "absolute inset-x-0 top-0 z-10 px-3 pt-[calc(env(safe-area-inset-top)+12px)]",
        // F-238: the scroller pads 16 and its sticky edge is inside that
        // padding, so `top-0` pinned the bar 16 below where its `-mt-4` puts
        // it, over the large title. `-top-4` pins it where it sits. `z-20`: a
        // row's own controls are `z-10`, and pass under it.
        sticky &&
          !photo &&
          "sticky -top-4 z-20 -mx-4 -mt-4 bg-background px-4 pt-4 pb-2 transition-shadow duration-(--ca-dur-short) data-[stuck]:shadow-bar md:static md:data-[stuck]:shadow-none",
        className,
      )}
    >
      <div className="flex min-h-11 items-center gap-1">
        {showBack && (
          <BarButton
            photo={photo}
            aria-label={backLabel}
            onClick={goBack}
            onPointerDown={warmBack}
            className={photo ? undefined : "-ml-3"}
          >
            {/* The boards' Back is a chevron, not an arrow (H5-32). */}
            <ChevronLeft />
          </BarButton>
        )}
        {reserveBack && (
          <span
            aria-hidden
            data-slot="app-bar-back-slot"
            className={cn("size-11 shrink-0", !photo && "-ml-3")}
          />
        )}
        {/* Over a photo the title is for screen readers only, but the spacer
            stays in flow so the ⋯ sits at the right (F-47). */}
        <div className="min-w-0 flex-1">
          <div
            className={cn(
              photo && "sr-only",
              // R-505: the small title and its count stand as tall as the
              // large one (20 + 12 for 32). A bar that lost height as it
              // stuck was given it back by scroll anchoring, unstuck again.
              stuck && hasMeta && "py-[6px] md:py-0",
            )}
          >
            {below ? null : typeof title === "string" ? (
              <>
                <h1
                  className={cn(
                    "m-0 truncate text-ink",
                    // The boards' screen title is 28/32 at 300 (H5-8).
                    root && !photo
                      ? "t-large"
                      : stuck
                        ? "t-head md:t-screen"
                        : "t-screen",
                  )}
                >
                  {title}
                </h1>
                {hasMeta && (
                  <p className="t-cap tabular m-0 truncate text-ink-2">
                    {meta}
                  </p>
                )}
              </>
            ) : (
              title
            )}
          </div>
        </div>
        {/* F-23 (FD-D7): a long title truncates short of the actions,
            with a gap, rather than running up to the ⋯. */}
        <span
          aria-hidden
          data-slot="app-bar-title-gap"
          className="w-1 shrink-0"
        />
        {trailing.map(({ label, icon: Icon, href, onSelect }) =>
          href !== undefined ? (
            <BarButton photo={photo} key={label} aria-label={label} asChild>
              <Link href={href} underline="none">
                <Icon />
              </Link>
            </BarButton>
          ) : (
            <BarButton
              photo={photo}
              key={label}
              aria-label={label}
              onClick={onSelect}
            >
              <Icon />
            </BarButton>
          ),
        )}
        {overflow.length > 0 &&
          (desktop ? (
            // Non-modal: an item that opens a dialog must not race the menu's
            // own modal teardown (the same stuck pointer-events as above).
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <BarButton photo={photo} aria-label={overflowLabel}>
                  <More />
                </BarButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                // The chosen action runs once the menu has handed focus back
                // to ⋯ (Radix's own handler runs after this one, hence the
                // microtask): a dialog it opens then records ⋯ as its opener
                // and returns focus there, not to the unmounted menuitem
                // (which left focus on <body>, measured on the lane).
                onCloseAutoFocus={() => queueMicrotask(runPending)}
              >
                {overflow.map((item) => (
                  <DropdownMenuItem
                    key={item.label}
                    variant={item.destructive ? "destructive" : "default"}
                    onSelect={() => {
                      pending.current = item.onSelect;
                    }}
                  >
                    {item.icon && <item.icon aria-hidden />}
                    {item.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <BarButton
                photo={photo}
                aria-label={overflowLabel}
                aria-haspopup="dialog"
                onClick={() => setSheetOpen(true)}
              >
                <More />
              </BarButton>
              <BottomSheet
                open={sheetOpen}
                onOpenChange={setSheetOpen}
                onClosed={runPending}
                title={typeof title === "string" ? title : "Actions"}
                hideTitle
              >
                <ul className="flex flex-col py-2">
                  {overflow.map((item) => (
                    <li key={item.label}>
                      <button
                        type="button"
                        {...pressFeedback()}
                        onClick={() => {
                          pending.current = item.onSelect;
                          setSheetOpen(false);
                        }}
                        className={cn(
                          "t-body flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left hover:bg-raised",
                          PRESS_CLASS,
                          item.destructive ? "text-danger" : "text-ink",
                        )}
                      >
                        {item.icon && (
                          <item.icon aria-hidden className="size-5 shrink-0" />
                        )}
                        {item.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </BottomSheet>
            </>
          ))}
        {root && <MeAvatar className="-mr-1.5" />}
      </div>
      {below && (
        <h1 data-slot="app-bar-large-title" className="t-large m-0 text-ink">
          {title}
        </h1>
      )}
    </header>
  );
}

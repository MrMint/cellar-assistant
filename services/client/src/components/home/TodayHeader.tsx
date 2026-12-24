"use client";

import type { ReactNode } from "react";
import { Barcode, Camera, ICON_STROKE, Search } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { useShellViewer } from "@/components/app/overlays/ShellViewer";
import { MeAvatar } from "@/components/app/TabBar";
import { greetingText } from "@/components/search/Greeting";
import { useHasMounted } from "@/components/search/useHasMounted";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { isCodeName } from "@/components/user/code-name";
import { now } from "@/lib/clock";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { SEARCH_LABEL, SEARCH_PLACEHOLDER } from "./search-placeholder";

/**
 * Home's top (Landing): the greeting as the page's one heading in `t-large`
 * (H-40, HOM-7), the item count under it, the Me avatar closing the row on a
 * phone, then the search field. From `md` the field moves to the top right
 * with its "/" key, and the desktop rail carries Me.
 *
 * The greeting is the browser's (X01): the time of day is the viewer's, so
 * the server sends an empty line of the heading's height and the words fade
 * in after hydration. The `h1` itself is always there, named for screen
 * readers, so the page never lacks its heading.
 */
export function TodayHeader({
  displayName: sessionName,
  collectionLine,
  desktopLine,
  still = false,
}: {
  /** The session's name; the shell's, once it is here, is newer (PEOPLE-3). */
  displayName?: string;
  /** The count in the desktop header: right after the greeting (R-578). */
  desktopLine?: ReactNode;
  /** The loading shell's header: the field drawn but not yet a link. */
  still?: boolean;
  /** The "240 bottles" door or "No bottles yet", streamed in by the page. */
  collectionLine?: ReactNode;
}) {
  const viewer = useShellViewer();
  const name =
    sessionName === undefined ? undefined : (viewer.displayName ?? sessionName);
  // "member-1a2b3c" is nobody's name (START-9): greet without one.
  const displayName = isCodeName(name) ? undefined : name;
  return (
    <>
      <header className="flex flex-col gap-4 pt-2 md:hidden">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <GreetingHeading displayName={displayName} />
            <div className="flex min-h-9 items-center">{collectionLine}</div>
          </div>
          {/* Me on a phone (RA-18 (1), L41): the header's right end. The
              desktop rail carries it from `md` up. */}
          <MeAvatar className="-mr-1.5 mt-0.5 md:hidden" />
        </div>
        <SearchPill still={still} />
      </header>
      {/* From `md` the shell's header carries the greeting and the count
          (Home-desktop `home`, L4, WALK-34), and its own search field
          replaces the pill. */}
      <DesktopHeaderContent
        title={<GreetingWords displayName={displayName} />}
        beside={
          // R-578: a 36 px door under the title left it no room above.
          desktopLine && (
            <div className="t-cap shrink-0 whitespace-nowrap text-ink-2">
              {desktopLine}
            </div>
          )
        }
      />
    </>
  );
}

/**
 * The greeting's words alone, for the desktop header's `h1`: "Today" for
 * screen readers on the server, the viewer's time of day once mounted.
 */
export function GreetingWords({ displayName }: { displayName?: string }) {
  const mounted = useHasMounted();
  return mounted ? (
    <span className="animate-in fade-in-0 duration-(--ca-dur-medium) ease-enter">
      {greetingText(new Date(now()), displayName)}
    </span>
  ) : (
    <span className="sr-only">Today</span>
  );
}

/**
 * The greeting `h1`: empty (named "Today" for screen readers) on the server,
 * the viewer's own time of day once mounted. Home's loading shell draws it
 * too, with no name (STATES-12).
 */
export function GreetingHeading({ displayName }: { displayName?: string }) {
  const mounted = useHasMounted();
  return (
    <h1 className="t-large m-0 flex min-h-[38px] min-w-0 items-end text-ink">
      {mounted ? (
        <span className="min-w-0 wrap-anywhere animate-in fade-in-0 duration-(--ca-dur-medium) ease-enter">
          {greetingText(new Date(now()), displayName)}
        </span>
      ) : (
        <span className="sr-only">Today</span>
      )}
    </h1>
  );
}

/**
 * The search field on Home: a link, not an input — tapping it opens the
 * search sheet, where the real input takes focus. Shaped like the input it
 * opens (r8, an `edge-2` outline at 3:1, A11Y-12), and 46 tall so every
 * target inside its border is 44 (W-18). On a phone Scan and Photo sit at
 * its end, ink glyphs over their words (HOM-8: teal is a page's one
 * primary); from `md` they give way to the "/" key.
 */
export function SearchPill({
  className,
  still = false,
}: {
  className?: string;
  /** Home's loading shell: drawn as itself, but no link until the page is here. */
  still?: boolean;
}) {
  return (
    <div
      data-slot="home-search"
      aria-hidden={still || undefined}
      className={cn(
        "flex h-[46px] items-stretch overflow-hidden rounded-md border border-edge-2 bg-card",
        className,
      )}
    >
      <Door
        still={still}
        href="/search"
        name={SEARCH_LABEL}
        className="flex min-w-0 flex-1 items-center gap-3 px-3 text-ink-3 outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised [@media(hover:hover)]:hover:bg-raised"
      >
        <Search
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 shrink-0 text-glyph"
        />
        <span className="t-body min-w-0 flex-1 truncate">
          {SEARCH_PLACEHOLDER}
        </span>
        <kbd
          aria-hidden
          className="t-micro hidden size-6 shrink-0 items-center justify-center rounded-sm border border-edge-2 font-sans text-ink-2 md:flex"
        >
          /
        </kbd>
      </Door>
      <FieldAction
        href="/search?with=scan"
        label="Scan"
        name="Scan a barcode"
        icon={Barcode}
        still={still}
      />
      <FieldAction
        href="/search?with=photo"
        label="Photo"
        name="Search by photo"
        icon={Camera}
        still={still}
      />
    </div>
  );
}

function FieldAction({
  href,
  label,
  name,
  icon: Icon,
  still,
}: {
  still: boolean;
  href: string;
  label: string;
  /** The accessible name (Landing a11y table); `label` is the word drawn. */
  name: string;
  icon: typeof Search;
}) {
  return (
    <Door
      still={still}
      href={href}
      name={name}
      className="flex w-14 shrink-0 flex-col items-center justify-center gap-0.5 border-edge border-l text-ink outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised md:hidden [@media(hover:hover)]:hover:bg-raised"
    >
      <Icon aria-hidden strokeWidth={ICON_STROKE} className="size-5 text-ink" />
      <span aria-hidden className="t-micro">
        {label}
      </span>
    </Door>
  );
}

/** A link with the press cue, or (in the loading shell) the same box as a span. */
function Door({
  still,
  href,
  name,
  className,
  children,
}: {
  still: boolean;
  href: string;
  name: string;
  className: string;
  children: ReactNode;
}) {
  if (still) return <span className={className}>{children}</span>;
  return (
    <Link
      href={href}
      underline="none"
      aria-label={name}
      onClick={() => feedback("press")}
      className={className}
    >
      {children}
    </Link>
  );
}

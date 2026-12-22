"use client";

import { useEffect, useRef } from "react";
import { Link } from "@/components/app/Link";
import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { pressFeedback } from "@/components/app/overlays/press";
import { useNavigate } from "@/components/app/useNavigate";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  allResultsHref,
  SEARCH_SECTIONS,
  SECTION_LABELS,
  type SearchKind,
  scopeHref,
} from "../universal-search";

/** The search page's row in the keys dialog. */
const LOOK_IN_KEYS: KeyGroup = {
  title: "Search",
  rows: [{ keys: "[ ]", does: "Previous, next Look in tab" }],
};

/** The rail's side padding on a phone (`px-4`), kept clear of the lit chip. */
const RAIL_GUTTER = 16;

/**
 * The kind chips under the field (Shell-Home "Search results", HOM-40): All,
 * then each kind that found something with its count ("Items 5"); the lit
 * one is where you are looking. Each is a link, so a scope can be shared and
 * Back undoes it; 44 tall (KIT § 2 chips). On a phone the rail scrolls
 * sideways from the 16 pt gutter, and keeps the lit chip in view inside it
 * (CEL-60: clear of the gutter, so the first chip is never cut at the edge).
 */
export function ScopeRail({
  query,
  focus,
  counts = [],
  className,
}: {
  query: string;
  focus: SearchKind | null;
  counts?: readonly { section: SearchKind; label: string }[];
  className?: string;
}) {
  const rail = useRef<HTMLElement>(null);
  const lit = useRef<HTMLAnchorElement>(null);
  // Runs again each time the page is shown (Back), so it moves the rail alone:
  // `scrollIntoView` scrolls the page too, and lost your place (R-52).
  useEffect(() => {
    if (rail.current === null || lit.current === null) return;
    const view = rail.current.getBoundingClientRect();
    const chip = lit.current.getBoundingClientRect();
    const left = view.left + RAIL_GUTTER - chip.left;
    const right = chip.right - (view.right - RAIL_GUTTER);
    if (left > 0) rail.current.scrollLeft -= left;
    else if (right > 0) rail.current.scrollLeft += right;
  }, []);

  // With counts in hand, only the sections that found something are offered,
  // and the opened one, so its lit chip is there even when it found nothing.
  const sections =
    counts.length > 0
      ? SEARCH_SECTIONS.filter(
          (section) =>
            section === focus ||
            counts.some((count) => count.section === section),
        )
      : SEARCH_SECTIONS;

  // Home-desktop § Keys: [ and ] step through the tabs, from md up.
  const desktop = useMediaQuery(breakpointUp("md"));
  const navigate = useNavigate();
  const hrefs = [
    query === "" ? "/search" : allResultsHref(query),
    ...sections.map((section) => scopeHref(section, query)),
  ];
  const at = focus === null ? 0 : sections.indexOf(focus) + 1;
  const step = (by: 1 | -1) => {
    const href = hrefs[at + by];
    if (!desktop || at < 0 || href === undefined) return false;
    feedback("tick");
    navigate.push(href);
  };
  useAppKey("[", () => step(-1));
  useAppKey("]", () => step(1));
  usePageKeys(desktop ? LOOK_IN_KEYS : null);

  const chip = (on: boolean) =>
    cn(
      "t-head inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1.5 rounded-md border px-3.5 transition-transform duration-(--ca-dur-micro) ease-standard active:scale-97 motion-reduce:active:scale-100",
      on ? "border-edge-2 bg-sel text-ink" : "border-edge text-ink-2",
    );
  const press = pressFeedback();

  return (
    <nav
      ref={rail}
      aria-label="Look in"
      data-search-scopes
      className={cn(
        "-mx-4 flex scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:scroll-px-0 md:px-0",
        className,
      )}
    >
      <Link
        href={query === "" ? "/search" : allResultsHref(query)}
        underline="none"
        aria-current={focus === null ? "page" : undefined}
        ref={focus === null ? lit : undefined}
        className={chip(focus === null)}
        {...press}
        onClick={() => feedback("tick")}
      >
        All
      </Link>
      {sections.map((section) => {
        const count = counts.find((entry) => entry.section === section);
        return (
          <Link
            key={section}
            href={scopeHref(section, query)}
            underline="none"
            aria-current={focus === section ? "page" : undefined}
            ref={focus === section ? lit : undefined}
            className={chip(focus === section)}
            {...press}
            onClick={() => feedback("tick")}
          >
            {SECTION_LABELS[section]}
            {count !== undefined && (
              <span className="tabular font-normal text-ink-2">
                {count.label}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

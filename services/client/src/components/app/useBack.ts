"use client";

import { usePathname } from "next/navigation";
import { type MouseEvent, useEffect, useState } from "react";
import { type PageBehind, pageBehind } from "./nav-history";
import { overlayEntries } from "./overlays/layers";
import { pathOf } from "./transition-kind";
import { useNavigate } from "./useNavigate";

/**
 * The page behind this one, past any pane open over it (LB46). For a view of
 * `parent` at its own path (`/activity?day=`) the entry behind may be the
 * parent itself, so entries at this path are not stepped over.
 */
const behind = (parent: string | undefined): PageBehind | null =>
  pageBehind(
    overlayEntries(),
    parent !== undefined && pathOf(parent, "/") === window.location.pathname,
  );

const isAt = (page: PageBehind | null, href: string): boolean =>
  page !== null && page.path === pathOf(href, "/");

/** A plain click: a modified one opens the link's own tab. */
const isPlain = (event: MouseEvent): boolean =>
  !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) &&
  event.button === 0;

/**
 * The click handler of a link that goes up to `href`: when that page is the
 * one right behind this one it goes back to it, so the page has its scroll
 * and the way back does not grow a second copy of it. Otherwise the link
 * goes where it says.
 */
export function useUpClick(href: string): (event: MouseEvent) => void {
  const navigate = useNavigate();
  return (event) => {
    if (!isPlain(event)) return;
    const page = behind(href);
    if (page === null || !isAt(page, href)) return;
    event.preventDefault();
    navigate.back({ steps: page.steps });
  };
}

export type Back = {
  /** Back's name: the parent's, or "Back" when it goes to another page. */
  readonly label: string;
  /** Whether a page of ours is behind; null until known (after mount). */
  readonly hasPage: boolean | null;
  /** Goes back, if a page of ours is behind. Returns whether it did. */
  readonly goBack: () => boolean;
  /** `goBack` for a link to the parent: followed when nothing is behind. */
  readonly onLinkClick: (event: MouseEvent) => void;
};

/**
 * Every header's Back, on a phone and from `md` (LB46, LB51): it goes to the
 * page you came from, and to `parent` when the page was opened directly, and
 * its name is that of the page it goes to, or just "Back".
 */
export function useBack(parent: string | undefined, label = "Back"): Back {
  const navigate = useNavigate();
  const pathname = usePathname();
  // After mount: the server knows no history. The route's record is made in
  // a layout effect, before this one.
  const [found, setFound] = useState<{
    hasPage: boolean | null;
    elsewhere: boolean;
  }>({ hasPage: null, elsewhere: false });
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again on every route change.
  useEffect(() => {
    const page = behind(parent);
    setFound({
      hasPage: page !== null,
      elsewhere: page !== null && (parent === undefined || !isAt(page, parent)),
    });
  }, [parent, pathname]);
  const goBack = () => {
    const page = behind(parent);
    if (page === null) return false;
    navigate.back({ steps: page.steps });
    return true;
  };
  return {
    label: found.elsewhere ? "Back" : label,
    hasPage: found.hasPage,
    goBack,
    onLinkClick: (event) => {
      if (isPlain(event) && goBack()) event.preventDefault();
    },
  };
}

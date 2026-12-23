"use client";

import { usePathname } from "next/navigation";
import { type MouseEvent, useEffect, useState } from "react";
import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { type PageBehind, pageBehind } from "@/components/app/nav-history";
import { overlayEntries } from "@/components/app/overlays/layers";
import { pathOf } from "@/components/app/transition-kind";
import { useNavigate } from "@/components/app/useNavigate";

/** The page behind this one, past any pane open over it (LB46). */
const behind = (): PageBehind | null => pageBehind(overlayEntries());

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
    const page = behind();
    if (page === null || !isAt(page, href)) return;
    event.preventDefault();
    navigate.back({ steps: page.steps });
  };
}

/**
 * The desktop header's Back, one on every page (R-499, LB39): a 44 round
 * outline, its left edge on the page's column. It goes back to the page you
 * came from, with its place kept, as the browser's Back does (R-525, R-526),
 * and to `href` when the page was opened directly. One press leaves the page,
 * whatever pane is open beside it; the browser's Back closes the pane first
 * (LB46). A link, so it opens in a new tab as links do.
 */
export function DesktopBack({
  href,
  label,
}: {
  /** The page's parent: where Back goes when no page of ours is behind. */
  href: string;
  /** The parent by name: "Back to Lists". Said only when Back goes there. */
  label: string;
}) {
  const navigate = useNavigate();
  // After mount: the server knows no history. The route's record is made in
  // a layout effect, before this one.
  const [elsewhere, setElsewhere] = useState(false);
  const pathname = usePathname();
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again on every route change.
  useEffect(() => {
    const page = behind();
    setElsewhere(page !== null && !isAt(page, href));
  }, [href, pathname]);
  return (
    <IconButton
      asChild
      variant="outline"
      aria-label={elsewhere ? "Back" : label}
      data-slot="desktop-back"
      className="shrink-0"
    >
      <Link
        href={href}
        underline="none"
        onClick={(event) => {
          if (!isPlain(event)) return;
          const page = behind();
          if (page === null) return;
          event.preventDefault();
          navigate.back({ steps: page.steps });
        }}
      >
        <ChevronLeft aria-hidden />
      </Link>
    </IconButton>
  );
}

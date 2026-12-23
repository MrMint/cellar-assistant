"use client";

import { usePathname } from "next/navigation";
import { type MouseEvent, useEffect, useState } from "react";
import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { canGoBack, readNavStack } from "@/components/app/nav-history";
import { pathOf } from "@/components/app/transition-kind";
import { useNavigate } from "@/components/app/useNavigate";

/** Whether `href`'s page is the one right behind this one. */
const isBehind = (href: string): boolean =>
  canGoBack() && readNavStack().at(-2) === pathOf(href, "/");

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
    if (!isPlain(event) || !isBehind(href)) return;
    event.preventDefault();
    navigate.back();
  };
}

/**
 * The desktop header's Back, one on every page (R-499, LB39): a 44 round
 * outline, its left edge on the page's column. It goes back to the page you
 * came from, with its place kept, as the browser's Back does (R-525, R-526),
 * and to `href` when the page was opened directly. A link, so it opens in a
 * new tab as links do.
 */
export function DesktopBack({
  href,
  label,
}: {
  /** The page's parent: where Back goes when no page of ours is behind. */
  href: string;
  /** The parent by name: "Back to Lists". Said only when Back goes there. */
  label: string;
  /** Every Back goes back; kept while a caller still passes it. */
  history?: boolean;
}) {
  const navigate = useNavigate();
  // After mount: the server knows no history. The route's record is made in
  // a layout effect, before this one.
  const [elsewhere, setElsewhere] = useState(false);
  const pathname = usePathname();
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again on every route change.
  useEffect(
    () => setElsewhere(canGoBack() && !isBehind(href)),
    [href, pathname],
  );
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
          if (!isPlain(event) || !canGoBack()) return;
          event.preventDefault();
          navigate.back();
        }}
      >
        <ChevronLeft aria-hidden />
      </Link>
    </IconButton>
  );
}

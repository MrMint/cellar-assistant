"use client";

import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { useBack } from "@/components/app/useBack";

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
  const back = useBack(href, label);
  return (
    <IconButton
      asChild
      variant="outline"
      aria-label={back.label}
      data-slot="desktop-back"
      className="shrink-0"
    >
      <Link href={href} underline="none" onClick={back.onLinkClick}>
        <ChevronLeft aria-hidden />
      </Link>
    </IconButton>
  );
}

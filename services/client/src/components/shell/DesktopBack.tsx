"use client";

import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { canGoBack } from "@/components/app/nav-history";
import { useNavigate } from "@/components/app/useNavigate";

/**
 * The desktop header's Back, one on every page (R-499, LB39): a 44 round
 * outline, its left edge on the page's column. A link, so it opens in a new
 * tab as links do.
 */
export function DesktopBack({
  href,
  label,
  history = false,
}: {
  href: string;
  /** Where it goes: "Back to Lists". */
  label: string;
  /** Goes back where you came from when a page is behind; `href` if none is. */
  history?: boolean;
}) {
  const navigate = useNavigate();
  return (
    <IconButton
      asChild
      variant="outline"
      aria-label={label}
      data-slot="desktop-back"
      className="shrink-0"
    >
      <Link
        href={href}
        underline="none"
        onClick={(event) => {
          if (!history || !canGoBack()) return;
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.button !== 0
          )
            return;
          event.preventDefault();
          navigate.back();
        }}
      >
        <ChevronLeft aria-hidden />
      </Link>
    </IconButton>
  );
}

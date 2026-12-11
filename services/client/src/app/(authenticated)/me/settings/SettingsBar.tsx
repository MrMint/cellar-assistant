"use client";

import { AppBar } from "@/components/app/AppBar";
import { ChevronLeft } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";

/**
 * `/me/settings`' header (H5C-me-4). On a phone, the page's own bar: Back to
 * Me and "Settings". From `md`, the desktop header holds Back and the name,
 * as `/me` and `/activity` do, and the phone's bar hides, so the page is
 * never titled twice and the desktop header is never empty.
 */
export function SettingsBar() {
  return (
    <>
      <DesktopHeaderContent
        back={
          <Link
            href="/me"
            aria-label="Back to Me"
            underline="none"
            className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
          >
            <ChevronLeft aria-hidden className="size-6" />
          </Link>
        }
        title="Settings"
      />
      <AppBar
        // F-49: AppBar's own title (t-screen), as every pushed page.
        title="Settings"
        parent="/me"
        className="md:hidden"
      />
    </>
  );
}

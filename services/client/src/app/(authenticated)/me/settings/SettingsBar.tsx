"use client";

import { AppBar } from "@/components/app/AppBar";
import { DesktopBack } from "@/components/shell/DesktopBack";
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
        back={<DesktopBack href="/me" label="Back to Me" />}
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

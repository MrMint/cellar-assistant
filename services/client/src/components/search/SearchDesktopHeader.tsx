"use client";

import { DesktopBack } from "@/components/shell/DesktopBack";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";

/**
 * `/search`'s part of the desktop header (Home-desktop `search`, J-41): Back
 * and "Search"; the header's own field holds the words (`HeaderSearch`), so
 * the page draws no second box from `md` up. Back is the in-app history, or
 * Home on a cold open (as the phone's Cancel).
 */
export function SearchDesktopHeader() {
  return (
    <DesktopHeaderContent
      back={<DesktopBack href="/" label="Back" history />}
      title="Search"
    />
  );
}

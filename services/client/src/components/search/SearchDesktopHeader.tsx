"use client";

import { ChevronLeft } from "@/components/app/icons";
import { canGoBack } from "@/components/app/nav-history";
import { useNavigate } from "@/components/app/useNavigate";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";

/**
 * `/search`'s part of the desktop header (Home-desktop `search`, J-41): Back
 * and "Search"; the header's own field holds the words (`HeaderSearch`), so
 * the page draws no second box from `md` up. Back is the in-app history, or
 * Home on a cold open (as the phone's Cancel).
 */
export function SearchDesktopHeader() {
  const navigate = useNavigate();
  return (
    <DesktopHeaderContent
      back={
        <button
          type="button"
          aria-label="Back"
          data-search-back=""
          onClick={() => {
            if (canGoBack()) navigate.back();
            else navigate.push("/");
          }}
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none hover:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <ChevronLeft aria-hidden className="size-6" />
        </button>
      }
      title="Search"
    />
  );
}

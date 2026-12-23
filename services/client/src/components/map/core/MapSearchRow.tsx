"use client";

import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft, ICON_STROKE } from "@/components/app/icons";
import { Kbd } from "@/components/app/overlays/Kbd";
import { MeAvatar } from "@/components/app/TabBar";
import { SearchField } from "@/components/shell/SearchField";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { MapTheme } from "../maplibre/palette";
import { MapOptions } from "./MapOptions";

/** Typing pauses this long before a search runs (it embeds the query). */
export const MAP_SEARCH_DEBOUNCE_MS = 600;

/**
 * F-192: Esc in the empty search field leaves it (blurs), as the list
 * page's field does, so J/K and the screen keys reach the list again. With
 * text, Esc stays the field's own (a search input empties itself).
 */
export function leaveEmptySearchOnEscape(event: {
  key: string;
  target: unknown;
  preventDefault: () => void;
}): void {
  if (event.key !== "Escape") return;
  const target = event.target as {
    tagName?: string;
    value?: string;
    blur?: () => void;
  } | null;
  if (target?.tagName !== "INPUT" || target.value !== "") return;
  event.preventDefault();
  target.blur?.();
}

/**
 * The map's search row (Map board; desktop/Places): the kit's search field
 * and Map options (⋯). On desktop the field alone (Map-desktop `places`):
 * Map options sit in the panel's head, and a search looks past the view by
 * itself ("Beyond this view"), so "Everywhere" is gone. `resetKey`
 * remounts the field when something outside it empties the search (the
 * field is uncontrolled). "/" reaches it (the shell's search key finds the
 * first visible search field).
 *
 * On a phone the drawer is the map's header (Map board R8 sweep): the Me
 * avatar ends the row, after Map options, so it is in reach at every drawer
 * height (PLC-5). While a search is on, a back chevron leads the row and
 * ends the search (PLC-16), and the avatar gives way.
 */
export function MapSearchRow({
  search,
  resetKey,
  searching,
  onSearch,
  theme,
  onThemeChange,
  onAddPlace,
  onBack,
  variant = "phone",
  className,
}: {
  search: string;
  resetKey: number;
  searching: boolean;
  onSearch: (value: string) => void;
  /** @deprecated Desktop's "Everywhere" is gone; ignored. */
  globalSearch?: boolean;
  /** @deprecated Desktop's "Everywhere" is gone; ignored. */
  onGlobalSearchChange?: (global: boolean) => void;
  /** Map options (phone only; desktop's sit in the panel's head). */
  theme?: MapTheme;
  onThemeChange?: (theme: MapTheme) => void;
  onAddPlace?: () => void;
  /** While a search is on: leave it (the back chevron). */
  onBack?: () => void;
  variant?: "phone" | "desktop";
  className?: string;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only hears the search input's own Esc as it bubbles (F-192); the row is not a control.
    <div
      className={cn("flex items-center gap-2", className)}
      onKeyDown={leaveEmptySearchOnEscape}
    >
      {onBack !== undefined && (
        <IconButton
          aria-label="Back"
          className="-ml-2 shrink-0"
          onClick={() => {
            feedback("press");
            onBack();
          }}
        >
          <ChevronLeft aria-hidden strokeWidth={ICON_STROKE} />
        </IconButton>
      )}
      <div className="group/search relative min-w-0 flex-1">
        <SearchField
          key={resetKey}
          aria-label="Search places"
          placeholder="Search places"
          defaultValue={search}
          debounceTimeout={MAP_SEARCH_DEBOUNCE_MS}
          searching={searching}
          onDebounced={onSearch}
        />
        {variant === "desktop" && (
          // R-486: the "/" hint, as the header's search has it: gone while
          // the field has the focus or holds words.
          <span
            aria-hidden
            data-slot="search-key-hint"
            className="pointer-events-none absolute inset-y-0 right-3 hidden items-center group-has-[input:placeholder-shown:not(:focus)]/search:flex"
          >
            <Kbd keys="/" />
          </span>
        )}
      </div>
      {variant === "phone" &&
        theme !== undefined &&
        onThemeChange !== undefined &&
        onAddPlace !== undefined && (
          <MapOptions
            theme={theme}
            onThemeChange={onThemeChange}
            onAddPlace={onAddPlace}
          />
        )}
      {variant === "phone" && onBack === undefined && <MeAvatar />}
    </div>
  );
}

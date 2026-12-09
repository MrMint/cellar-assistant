"use client";

import { IconButton } from "@/components/app/IconButton";
import { ChevronLeft, ICON_STROKE, Public } from "@/components/app/icons";
import { MeAvatar } from "@/components/app/TabBar";
import { SearchField } from "@/components/shell/SearchField";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import type { MapTheme } from "../maplibre/palette";
import { MapOptions } from "./MapOptions";

/** Typing pauses this long before a search runs (it embeds the query). */
export const MAP_SEARCH_DEBOUNCE_MS = 600;

/**
 * The map's search row (Map board; desktop/Places): the kit's search field
 * and Map options (⋯). Desktop adds "Everywhere", whether a search looks
 * past the map's view. `resetKey` remounts the field when something outside
 * it empties the search (the field is uncontrolled).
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
  globalSearch,
  onGlobalSearchChange,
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
  globalSearch: boolean;
  onGlobalSearchChange: (global: boolean) => void;
  theme: MapTheme;
  onThemeChange: (theme: MapTheme) => void;
  onAddPlace: () => void;
  /** While a search is on: leave it (the back chevron). */
  onBack?: () => void;
  variant?: "phone" | "desktop";
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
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
      <SearchField
        key={resetKey}
        className="min-w-0 flex-1"
        aria-label="Search places"
        placeholder="Search places"
        defaultValue={search}
        debounceTimeout={MAP_SEARCH_DEBOUNCE_MS}
        searching={searching}
        onDebounced={onSearch}
      />
      {variant === "desktop" && (
        <Button
          variant="outline"
          aria-pressed={globalSearch}
          className={cn("border-edge-2", globalSearch && "bg-sel")}
          onClick={() => {
            feedback("toggle");
            onGlobalSearchChange(!globalSearch);
          }}
        >
          <Public aria-hidden strokeWidth={ICON_STROKE} />
          Everywhere
        </Button>
      )}
      <MapOptions
        theme={theme}
        onThemeChange={onThemeChange}
        onAddPlace={onAddPlace}
      />
      {variant === "phone" && onBack === undefined && <MeAvatar />}
    </div>
  );
}

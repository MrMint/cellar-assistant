"use client";

/**
 * A place's menu — `82450ad1:src/components/map/places/PlaceMenuItems.tsx`,
 * rebuilt for X07 on the shared `MenuLineList`.
 *
 * - Lines arrive adapted (`menuItemFrom`): the per-type relations are one
 *   `matched_item` (G18), so sake and tea matches show too.
 * - Grouped by the line's **type**, not `menu_category`: the read leaves the
 *   category null on most menus, so every line used to land under "Other".
 * - Each line opens a sheet of actions — I'm having this, Want to try, Add to
 *   tier list, Add to cellar, Not this — instead of the old "Add to Cellar"
 *   link (which only opened the item page) and the "View Details" dialog of
 *   percentages. Confidence numbers are gone from the UI: no affinity or
 *   match percentages (X07).
 * - "Load more" under the list: the API pages a place's menu at 100 lines,
 *   so the owner (`usePlaceDetails`) passes `hasMore` / `onLoadMore`.
 */

import { useState } from "react";
import { Camera, ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { Timestamp } from "@/components/common/Timestamp";
import { MenuLineList } from "@/components/menu-lines/MenuLineList";
import { menuLineReasons } from "@/components/menu-lines/menu-lines";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { now } from "@/lib/clock";
import type { MenuItemView } from "../adapter";
import { MenuScanner, ScanFailed } from "../scanning/MenuScanner";
import { placeScanState, usePlaceScanRows } from "../scanning/place-scan";
import { ScanSteps } from "../scanning/ScanSteps";
import { StopScan } from "../scanning/StopScan";
import { usePollWhile } from "../scanning/use-poll-while";
import { CARD_HEAD, PlaceCard } from "./PlaceSections";

interface PlaceMenuItemsProps {
  placeId: string;
  /** Named in a new log's "Where" and the line sheet's subtitle. */
  placeName: string;
  /** The old query's `$userId`; unused — the API knows the viewer. */
  userId?: string;
  menuItems: MenuItemView[];
  /** More lines past those loaded (`pageInfo.hasNextPage`). */
  hasMore?: boolean;
  loadingMore?: boolean;
  /** The last "Load more" failure, if any. */
  loadMoreError?: string | null;
  onLoadMore?: () => void;
  /** After a line changed (its match, a save): re-read the menu. */
  onChanged?: () => void;
  /** The page's sample: one flat list of one-line rows (Places-Place `sample`). */
  compact?: boolean;
  /** The whole menu by section: what the menu says of each line (R-474). */
  descriptions?: boolean;
  /** The menu section these lines are ("Draft"), naming their list. */
  label?: string;
}

export function PlaceMenuItems({
  placeId,
  placeName,
  menuItems,
  hasMore = false,
  loadingMore = false,
  loadMoreError = null,
  onLoadMore,
  onChanged,
  compact = false,
  descriptions,
  label,
}: PlaceMenuItemsProps) {
  if (menuItems.length === 0) {
    return (
      <div className="rounded-lg bg-surface-1 px-4 py-8 text-center">
        <p className="t-body text-ink-2">No menu items available</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <MenuLineList
        lines={menuItems}
        place={{ id: placeId, name: placeName }}
        onChanged={onChanged}
        compact={compact}
        descriptions={descriptions}
        label={label}
      />
      <MenuLoadMore
        hasMore={hasMore}
        loadingMore={loadingMore}
        loadMoreError={loadMoreError}
        onLoadMore={onLoadMore}
      />
    </div>
  );
}

/**
 * The menu's tail: why more did not load, and Load more. One part, so the
 * desktop's by-section menu (DSB-34) says what the list does (F-120).
 */
function MenuLoadMore({
  hasMore,
  loadingMore,
  loadMoreError,
  onLoadMore,
}: Pick<
  PlaceMenuItemsProps,
  "hasMore" | "loadingMore" | "loadMoreError" | "onLoadMore"
>) {
  return (
    <>
      {loadMoreError && (
        <Alert variant="destructive">
          <AlertDescription>{loadMoreError}</AlertDescription>
        </Alert>
      )}
      {hasMore && onLoadMore && (
        <Button
          variant="outline"
          disabled={loadingMore}
          aria-busy={loadingMore || undefined}
          onClick={onLoadMore}
        >
          {loadingMore && <Spinner />}
          Load more
        </Button>
      )}
    </>
  );
}

/** Lines the section shows before "See the whole menu" (Places-Place `sample`). */
export const MENU_SAMPLE_LINES = 3;

/**
 * The section's sample (Places-Place `sample`, H5-86): the lines with a
 * reason they matter to you first (in the cellar, rated, friends), then the
 * rest, in the menu's order; three of them.
 */
export const menuSample = <T extends MenuItemView>(lines: readonly T[]): T[] =>
  [
    ...lines.filter((line) => menuLineReasons(line).length > 0),
    ...lines.filter((line) => menuLineReasons(line).length === 0),
  ].slice(0, MENU_SAMPLE_LINES);

/**
 * The menu under the sections it printed (Map-desktop `page`: Draft, Bottles,
 * Cocktails), in the menu's order; a line with no section goes under "Other",
 * last. Pure.
 */
export const menuSections = <T extends MenuItemView>(
  lines: readonly T[],
): { key: string; label: string; lines: T[] }[] => {
  const byLabel = new Map<string, T[]>();
  for (const line of lines) {
    const raw = line.menu_category?.trim() ?? "";
    const label =
      raw === ""
        ? "Other"
        : raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase();
    byLabel.set(label, [...(byLabel.get(label) ?? []), line]);
  }
  const other = byLabel.get("Other");
  byLabel.delete("Other");
  return [
    ...Array.from(byLabel.entries()),
    ...(other === undefined ? [] : ([["Other", other]] as const)),
  ].map(([label, members], index) => ({
    key: `s${index}`,
    label,
    lines: members,
  }));
};

/**
 * Whether the page shows a Menu section at all (pure): only when there is a
 * menu, or a scan to show or to offer (Places-Place `noscan`: no dead-end
 * "No menu yet" card).
 */
export const showsMenuSection = ({
  lines,
  scanOffered,
  hasScan,
}: {
  lines: number;
  scanOffered: boolean;
  hasScan: boolean;
}): boolean => lines > 0 || scanOffered || hasScan;

/**
 * The place page's Menu section (O-7, Q-99): "Menu 11", "From your scan ·
 * Nov 24", the top lines, and one door, "See the whole menu" — the scan's
 * own page (`/map/scans/{id}`). A scan still reading, slow or failed shows
 * here (`scan-slow`, `scan-failed`). With no menu, "No menu yet" and Scan a
 * menu where a scan can be read; nothing at all where it can't.
 */
export function PlaceMenuSection({
  placeId,
  placeName,
  userId,
  menuItems,
  menuItemCount,
  hasMore = false,
  loadingMore = false,
  loadMoreError = null,
  onLoadMore,
  onChanged,
  scanOffered,
  bySection = false,
}: Omit<PlaceMenuItemsProps, "hasMore"> & {
  menuItemCount: number;
  hasMore?: boolean;
  scanOffered: boolean;
  /** From md: the whole menu under its printed sections (DSB-34). */
  bySection?: boolean;
}) {
  const { rows, recheck } = usePlaceScanRows();
  const scan = placeScanState(rows, placeId, now());
  const [whole, setWhole] = useState(false);
  // Keep reading a scan that is still reading, on the scanner's schedule.
  usePollWhile(scan.kind === "reading", async () => {
    recheck();
  });

  const hasMenu = menuItems.length > 0;
  if (
    !showsMenuSection({
      lines: menuItems.length,
      scanOffered,
      hasScan: scan.kind !== "none",
    })
  ) {
    return null;
  }

  const read = scan.kind === "read" ? scan : null;
  const shown = whole ? menuItems : menuSample(menuItems);
  const sections = bySection ? menuSections(menuItems) : null;

  const lines =
    sections !== null && hasMenu ? (
      // Map-desktop `page` (DSB-34): the whole menu, under the sections the
      // menu printed (Draft, Bottles, Cocktails), with the scan's provenance.
      <div className="flex flex-col gap-4">
        {read !== null && (
          <p className="t-cap m-0 text-ink-2">
            From your scan
            {read.at !== null && (
              <>
                {" · "}
                <Timestamp iso={read.at} precision="date" />
              </>
            )}
          </p>
        )}
        {sections.map((section) => (
          <section
            key={section.label}
            aria-labelledby={`place-menu-${section.key}`}
            data-slot="place-menu-section"
            className="flex flex-col gap-1"
          >
            <h3
              id={`place-menu-${section.key}`}
              className="t-cap m-0 text-ink-2"
            >
              {section.label}
            </h3>
            <PlaceMenuItems
              placeId={placeId}
              placeName={placeName}
              userId={userId}
              menuItems={section.lines}
              compact
              descriptions
              label={section.label}
              onChanged={onChanged}
            />
          </section>
        ))}
        <MenuLoadMore
          hasMore={hasMore}
          loadingMore={loadingMore}
          loadMoreError={loadMoreError}
          onLoadMore={onLoadMore}
        />
      </div>
    ) : (
      hasMenu && (
        <div className="flex flex-col gap-1">
          {read !== null && (
            <p className="t-cap m-0 text-ink-2">
              From your scan
              {read.at !== null && (
                <>
                  {" · "}
                  <Timestamp iso={read.at} precision="date" />
                </>
              )}
            </p>
          )}
          <PlaceMenuItems
            placeId={placeId}
            placeName={placeName}
            userId={userId}
            menuItems={shown}
            hasMore={whole && hasMore}
            compact={!whole}
            loadingMore={loadingMore}
            loadMoreError={loadMoreError}
            onLoadMore={onLoadMore}
            onChanged={onChanged}
          />
          {read !== null ? (
            <Link
              href={`/map/scans/${read.id}`}
              underline="none"
              className="t-body flex min-h-12 items-center justify-between gap-3 text-ink"
            >
              See the whole menu
              <ChevronRight
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-4 text-glyph"
              />
            </Link>
          ) : (
            !whole &&
            menuItemCount > shown.length && (
              <button
                type="button"
                onClick={() => setWhole(true)}
                className="t-body flex min-h-12 items-center justify-between gap-3 text-left text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                See the whole menu
                <ChevronRight
                  aria-hidden
                  strokeWidth={ICON_STROKE}
                  className="size-4 text-glyph"
                />
              </button>
            )
          )}
        </div>
      )
    );

  const idle = (start: () => void) =>
    scan.kind === "reading" ? (
      <ScanSteps
        phase="reading"
        slow={scan.slow}
        onCheckAgain={recheck}
        // H5-86: "Reading the menu · Stop".
        action={<StopScan scanId={scan.id} onStopped={recheck} />}
        className="bg-transparent p-0"
      />
    ) : scan.kind === "failed" && !hasMenu ? (
      <ScanFailed onTryAgain={start} />
    ) : hasMenu ? null : (
      <div className="flex min-h-11 items-center justify-between gap-3">
        <p className="t-body m-0 text-ink-2">No menu yet</p>
        <Button variant="outline" onClick={start}>
          <Camera aria-hidden strokeWidth={ICON_STROKE} />
          Scan a menu
        </Button>
      </div>
    );

  return (
    <PlaceCard data-slot="place-menu" aria-label="Menu">
      <div className="flex items-baseline gap-2">
        <h2 id="place-menu-title" className={CARD_HEAD}>
          Menu
        </h2>
        {hasMenu && (
          <span className="t-cap tabular text-ink-2">{menuItemCount}</span>
        )}
      </div>
      {lines}
      {scanOffered ? (
        <MenuScanner
          placeId={placeId}
          userId={userId}
          // Fires once the scan's match run has settled, by which time its
          // lines are filed on this place (N06a).
          onScanComplete={() => {
            recheck();
            onChanged?.();
          }}
          idle={idle}
        />
      ) : scan.kind === "reading" ? (
        // Nothing here can scan, but a scan made elsewhere still reads.
        idle(() => {})
      ) : null}
    </PlaceCard>
  );
}

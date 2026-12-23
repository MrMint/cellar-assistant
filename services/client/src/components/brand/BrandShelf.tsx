"use client";

import { type ReactNode, useMemo, useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";
import { Business, ChevronLeft, ICON_STROKE } from "@/components/app/icons";
import { LabelPlate } from "@/components/app/LabelPlate";
import { Link } from "@/components/app/Link";
import { CellarTile } from "@/components/app/parts/CellarTile";
import { Heart } from "@/components/app/parts/Heart";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { useFavorite } from "@/components/cellar/list/useFavorite";
import { Button } from "@/components/ui/button";
import { feedback } from "@/lib/feedback";
import { type BrandTile, brandSubtitle } from "./shelf";

const ALL = "all";
const MINE = "mine";

function BrandTileView({
  tile,
  badge,
}: {
  tile: BrandTile;
  badge: string | null;
}) {
  const favourite = useFavorite(tile.itemId, tile.type, tile.favorite);
  return (
    <div data-slot="brand-tile" data-key={tile.key}>
      <CellarTile
        name={
          <Link
            href={tile.href}
            overlay
            onClick={() => feedback("press")}
            className="outline-none"
          >
            {tile.name}
          </Link>
        }
        maker={tile.maker}
        // FI2-22: "2019 · Zinfandel", the year first as on every shelf tile.
        style={[tile.year, tile.style].filter(Boolean).join(" · ") || null}
        glyph={itemTypeTokens[tile.type].glyph}
        photoUrl={tile.photoUrl}
        photoPlaceholder={tile.photoPlaceholder}
        plate={
          <LabelPlate
            type={tile.type}
            plate={tile.plate ?? { name: tile.name }}
            className="absolute inset-0"
          />
        }
        rating={tile.rating}
        badge={badge}
        heart={
          <Heart
            on={favourite.on}
            onToggle={favourite.set}
            label={`Favorite ${tile.name}`}
          />
        }
      />
    </div>
  );
}

/**
 * A brand's page (lot-cellars-shelves-16, -17): its name over "Beer · 23
 * drinks", All or "In <cellar>" for each of your cellars holding some, and a
 * kit tile per drink, badged with the cellar it is in.
 */
export function BrandShelf({
  name,
  tiles,
  total,
  footer,
  children,
}: {
  name: string;
  tiles: readonly BrandTile[];
  /** Every drink of the brand, not only the pages loaded so far. */
  total: number | null;
  /** "Show more", under the tiles. */
  footer?: ReactNode;
  /** The rest of the page (about, makers it owns, places). */
  children?: ReactNode;
}) {
  const [where, setWhere] = useState<string>(ALL);
  // The board's one second segment (Cellars-Shelves § Makers): every
  // cellar of yours, not one segment per cellar (CEL-46).
  const mine = useMemo(
    () => tiles.filter((tile) => tile.cellars.length > 0).length,
    [tiles],
  );
  const count = total ?? tiles.length;
  const shown =
    where === ALL ? tiles : tiles.filter((tile) => tile.cellars.length > 0);
  const badgeOf = (tile: BrandTile) => {
    if (where !== ALL) return null;
    // The board's badge (Cellars-Shelves `brand`): the segment's own words.
    return tile.cellars.length === 0 ? null : "In your cellars";
  };

  return (
    <div className="flex flex-col gap-4">
      <header className="flex min-h-11 items-start gap-2">
        <Link
          href="/makers"
          aria-label="Makers"
          onClick={() => feedback("press")}
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 md:ml-0 md:rounded-full md:border md:border-edge-2 md:hover:bg-raised focus-visible:outline-solid focus-visible:outline-act-ink"
        >
          <ChevronLeft aria-hidden className="size-6" />
        </Link>
        <div className="flex min-w-0 flex-col">
          {/* FI2-22: the board's large, light title, wrapping. */}
          <h1 className="t-large m-0 text-ink">{name}</h1>
          {/* brand-empty: the empty state says it; no "No bottles yet" here. */}
          {count > 0 && (
            <p className="t-body m-0 tabular text-ink-2">
              {brandSubtitle(tiles, count)}
            </p>
          )}
        </div>
      </header>
      {mine > 0 && (
        <SegmentedControl
          aria-label="Which items"
          value={where}
          onValueChange={setWhere}
          options={[
            { value: ALL, label: "All", count },
            { value: MINE, label: "In your cellars", count: mine },
          ]}
        />
      )}
      {shown.length === 0 ? (
        <EmptyState
          illustration={<Business aria-hidden strokeWidth={ICON_STROKE} />}
          title={`Nothing from ${name} yet`}
          action={
            <Button asChild>
              <Link href="/add" underline="none">
                Add an item
              </Link>
            </Button>
          }
        />
      ) : (
        <ul className="m-0 grid list-none grid-cols-2 gap-4 p-0 md:grid-cols-[repeat(auto-fill,minmax(184px,1fr))]">
          {shown.map((tile) => (
            <li key={tile.key} className="min-w-0">
              <BrandTileView tile={tile} badge={badgeOf(tile)} />
            </li>
          ))}
        </ul>
      )}
      {where === ALL && footer}
      {children}
    </div>
  );
}

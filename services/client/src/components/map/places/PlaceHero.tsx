"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import Image from "next/image";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  Cocktail,
  ICON_STROKE,
  Place,
  Restaurant,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { PageHero } from "@/components/app/Page";
import { BAND_FILL, type Band } from "@/components/app/parts/Rank";
import { TypeGlyph } from "@/components/app/TypeChip";
import { useResolvedTheme } from "@/lib/theme/client";
import { cn } from "@/lib/utils";
import { isShopCategory, ShopGlyph } from "../core/place-glyph";
import { basemapStyle, MAP_CANVAS_BACKGROUND } from "../maplibre/basemap";
import { MAPLIBRE_WORKER_URL } from "../maplibre/workerUrl";

/**
 * B03: a place with no photo gets a tonal hero from its category's hue —
 * never a stock photo. A real photo, when there is one, always wins, in the
 * same frame, so the page does not jump when it arrives.
 */
export const PLACE_TONES = [
  "wine",
  "beer",
  "spirit",
  "sake",
  "coffee",
  "tea",
  "food",
  "neutral",
] as const;

export type PlaceTone = (typeof PLACE_TONES)[number];

/**
 * Category words → tone, first match wins. Categories are snake_case slugs
 * (`wine_bar`, `coffee_shop`, Overture's `italian_restaurant`); a word
 * matches a whole slug segment, so `bar` is not `barbecue`.
 */
export const PLACE_TONE_RULES: readonly (readonly [string, PlaceTone])[] = [
  ["wine", "wine"],
  ["winery", "wine"],
  ["vineyard", "wine"],
  ["sake", "sake"],
  ["izakaya", "sake"],
  ["tea", "tea"],
  ["coffee", "coffee"],
  ["cafe", "coffee"],
  ["espresso", "coffee"],
  ["roaster", "coffee"],
  ["beer", "beer"],
  ["brewery", "beer"],
  ["brewpub", "beer"],
  ["taproom", "beer"],
  ["pub", "beer"],
  ["distillery", "spirit"],
  ["liquor", "spirit"],
  ["cocktail", "spirit"],
  ["bar", "spirit"],
  ["lounge", "spirit"],
  ["restaurant", "food"],
  ["bakery", "food"],
  ["food", "food"],
  ["bistro", "food"],
];

export const placeTone = (category: string | null | undefined): PlaceTone => {
  if (category === null || category === undefined) return "neutral";
  const segments = new Set(category.toLowerCase().split(/[^a-z0-9]+/));
  for (const [word, tone] of PLACE_TONE_RULES) {
    if (segments.has(word)) return tone;
  }
  return "neutral";
};

/** The tone's glyph: the item type's own, a cocktail, a dish, or a pin. */
const TONE_GLYPH: Readonly<
  Record<PlaceTone, (className: string) => ReactNode>
> = {
  wine: (className) => <TypeGlyph type="WINE" className={className} />,
  beer: (className) => <TypeGlyph type="BEER" className={className} />,
  spirit: (className) => (
    <Cocktail aria-hidden strokeWidth={ICON_STROKE} className={className} />
  ),
  sake: (className) => <TypeGlyph type="SAKE" className={className} />,
  coffee: (className) => <TypeGlyph type="COFFEE" className={className} />,
  tea: (className) => <TypeGlyph type="TEA" className={className} />,
  food: (className) => (
    <Restaurant aria-hidden strokeWidth={ICON_STROKE} className={className} />
  ),
  neutral: (className) => (
    <Place aria-hidden strokeWidth={ICON_STROKE} className={className} />
  ),
};

/** The place's kind glyph, at the size the caller needs. */
export function PlaceKindGlyph({
  category,
  className = "size-5",
}: {
  category: string | null | undefined;
  className?: string;
}) {
  // FI3-16: a shop keeps its tone's hue but draws the bag, not the glass.
  if (isShopCategory(category)) {
    return (
      <ShopGlyph aria-hidden strokeWidth={ICON_STROKE} className={className} />
    );
  }
  return <>{TONE_GLYPH[placeTone(category)](className)}</>;
}

/**
 * The pin on the hero's map (R8 L3-10): your rank tag (glyph and "#12" in
 * its band) when the place is ranked, else a 36 px ringed disc with the
 * kind's glyph — the Map board's marks. R-482: by kind, so a shop is the
 * bag, as on the map.
 */
function HeroPin({
  category,
  rank,
}: {
  category: string | null | undefined;
  rank: { rank: number; band: Band } | null;
}) {
  if (rank !== null) {
    return (
      <span
        data-slot="place-hero-pin"
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-full py-1 pr-3 pl-1 text-on-band shadow-md ring-[3px] ring-ink",
          BAND_FILL[rank.band],
        )}
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-background text-ink">
          <PlaceKindGlyph category={category} className="size-4" />
        </span>
        <span className="t-head tabular">#{rank.rank}</span>
      </span>
    );
  }
  return (
    <span
      data-slot="place-hero-pin"
      className="flex size-11 items-center justify-center rounded-full bg-background text-ink shadow-md ring-[3px] ring-ink"
    >
      <PlaceKindGlyph category={category} />
    </span>
  );
}

/**
 * The map behind the pin: a still MapLibre view of the streets around the
 * place, in the app's theme. No gestures, no controls; if WebGL is missing
 * the plate stays the raised well and the pin still says where.
 */
function PlaceMapSnippet({
  lat,
  lng,
  mapHref,
  name,
}: {
  lat: number;
  lng: number;
  mapHref?: string;
  name: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const theme = useResolvedTheme();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const node = container.current;
    if (node === null) return;
    let live = true;
    let map: { remove: () => void } | null = null;
    void import("maplibre-gl").then((maplibregl) => {
      if (!live) return;
      try {
        maplibregl.setWorkerUrl(MAPLIBRE_WORKER_URL);
        const instance = new maplibregl.Map({
          container: node,
          style: basemapStyle(theme === "dark"),
          center: [lng, lat],
          zoom: 15.5,
          interactive: false,
          attributionControl: false,
        });
        instance.once("load", () => {
          if (live) setReady(true);
        });
        map = instance;
      } catch {
        // maplibre-gl needs WebGL2; without it the raised well stays.
      }
    });
    return () => {
      live = false;
      map?.remove();
      setReady(false);
    };
  }, [lat, lng, theme]);
  // MapLibre sets `position: relative` on its container (`.maplibregl-map`),
  // which would undo `absolute inset-0` and leave it 0 tall: the map gets an
  // inner node that fills an absolute frame.
  return (
    <div
      data-slot="place-hero-map"
      data-ready={ready ? "true" : "false"}
      style={{ background: MAP_CANVAS_BACKGROUND }}
      className="absolute inset-0"
    >
      <div ref={container} aria-hidden className="size-full" />
      {mapHref !== undefined && (
        // The map opens the map at this place (Places-Place `map`).
        <Link
          href={mapHref}
          underline="none"
          aria-label={`Show ${name} on the map`}
          data-slot="place-hero-map-link"
          className="absolute inset-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        />
      )}
    </div>
  );
}

export type PlaceHeroProps = {
  name: string;
  /** The category slug the glyph comes from. */
  category: string | null | undefined;
  /** The categories as printed: "Coffee shop · Café". */
  categoryLabel?: string | null;
  /** A real photo: drawn in the frame, so the glyph plate never shows. */
  photoUrl?: string | null;
  /** The hero bar's discs (`HERO_DISC`): back at the left, the rest right. */
  back?: ReactNode;
  actions?: ReactNode;
  /** A page-sized `Heart` beside the name. */
  heart?: ReactNode;
  /** Where the place is: with no photo, the hero is the map at its pin. */
  location?: { lat: number; lng: number } | null;
  /** Where tapping the map goes: the map, at this place. */
  mapHref?: string;
  /** MAP-23: a tap on the photo opens it whole. */
  onOpenPhoto?: () => void;
  /** Your rank, drawn as the pin's tag; null when not ranked. */
  rank?: { rank: number; band: Band } | null;
  className?: string;
};

/**
 * The place page's hero (Places-Place, R8 L3-10): KIT § 3's page hero —
 * the photo under glass discs, the name in t-title below it (never on the
 * photo: LIGHT-places ruling 2), the kinds in t-cap. With no photo it is a
 * map snippet with the place's pin (PLC-29: never an empty plate); before
 * the place's location is known (the loading shell) the well holds the pin
 * alone, in the same frame, so nothing jumps.
 */
export function PlaceHero({
  name,
  category,
  categoryLabel,
  photoUrl,
  back,
  actions,
  heart,
  location,
  mapHref,
  onOpenPhoto,
  rank = null,
  className,
}: PlaceHeroProps) {
  const tone = placeTone(category);
  // F-77 (FI3-10): a photo whose bytes won't load (a stale or missing file)
  // left the frame an empty gradient with no pin. It falls back to the map
  // and the pin, as a place with no photo shows.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const hasPhoto =
    photoUrl !== null &&
    photoUrl !== undefined &&
    photoUrl !== "" &&
    photoUrl !== brokenUrl;
  return (
    <div
      data-slot="place-hero"
      data-tone={tone}
      data-photo={hasPhoto ? "true" : "false"}
      className="contents"
    >
      <PageHero
        // The board's hero is 248 tall (Places-Place R8), not the 300 photo,
        // and the name is 34/38 300, as on the item page (Refined).
        className={cn(
          "[&>div:first-child]:h-[248px] [&_h1]:font-light [&_h1]:text-[34px] [&_h1]:leading-[38px]",
          className,
        )}
        title={name}
        back={back}
        actions={actions}
        heart={heart}
        meta={
          categoryLabel === null ||
          categoryLabel === undefined ||
          categoryLabel === ""
            ? undefined
            : categoryLabel
        }
        photo={
          hasPhoto ? (
            <>
              <Image
                src={photoUrl}
                alt=""
                onError={() => setBrokenUrl(photoUrl)}
                fill
                sizes="(max-width: 720px) 100vw, 720px"
              />
              {onOpenPhoto !== undefined && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={`Open the photo of ${name}`}
                  onClick={onOpenPhoto}
                  className="absolute inset-0 cursor-zoom-in outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
                />
              )}
            </>
          ) : (
            <>
              {location !== null && location !== undefined && (
                <PlaceMapSnippet
                  lat={location.lat}
                  lng={location.lng}
                  mapHref={mapHref}
                  name={name}
                />
              )}
              <div
                aria-hidden
                data-slot="place-hero-glyph"
                className="pointer-events-none absolute inset-0 flex items-center justify-center pb-6"
              >
                <HeroPin category={category} rank={rank} />
              </div>
            </>
          )
        }
      />
    </div>
  );
}

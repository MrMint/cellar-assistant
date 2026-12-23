"use client";

import Image from "next/image";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "urql";
import {
  type AppIcon,
  Barcode,
  CopyLink,
  ICON_STROKE,
  Photo,
  ShareOut,
} from "@/components/app/icons";
import { PRESS_CLASS, pressFeedback } from "@/components/app/overlays/press";
import { QrCode } from "@/components/app/overlays/QrCode";
import {
  copyLink,
  QR_CARD_CLASS,
  useCanShare,
} from "@/components/app/overlays/ShareSheet";
import { usePhoto } from "@/components/app/parts/Photo";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { itemTypeTokens } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { SharedItemQuery } from "@/components/share/queries";
import { readFragment } from "@/lib/api/graphql";
import { ItemCorrectionQuery } from "@/lib/api/item-correction";
import {
  ItemAttributesFragment,
  ItemCoreFragment,
  ItemSummaryQuery,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { useShareLink } from "@/lib/share/use-share-link";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import {
  formatBeerStyle,
  formatCountry,
  formatEnum,
  formatSpiritType,
  formatWineStyle,
  formatWineVariety,
} from "@/utilities/formatters";
import { displayItemName } from "@/utilities/smart-title-case";
import { itemShareUrl } from "./adapter";
import { shownBrandOf } from "./shown-brand";

export type ItemShareProps = {
  itemId: string;
  itemType: ApiItemType;
  /** Names the item in the share sheet ("Barolo 2016 on Cellar Assistant"). */
  itemName?: string;
};

const noop = () => () => {};

/** The page's origin, after hydration (none on the server). */
function useOrigin(): string {
  return useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => "",
  );
}

/**
 * The item and bottle pages' share link, without a sheet (X17's one share
 * behaviour, `lib/share/share-link.ts`: the system share sheet, else the link
 * copied with a toast). The URL is the item's own page, from a bottle too, so
 * a share never carries the cellar, and it is the public page for someone
 * signed out (`src/proxy.ts`).
 */
export function useItemShare({ itemId, itemType, itemName }: ItemShareProps) {
  const share = useShareLink();
  return useCallback(
    () =>
      share({
        url: itemShareUrl(window.location.origin, itemType, itemId),
        ...(itemName === undefined
          ? {}
          : { title: itemName, text: `${itemName} on Cellar Assistant` }),
      }),
    [share, itemId, itemType, itemName],
  );
}

/**
 * The share card's facts line (Cellars-Bottles `share`): the item's kind
 * within its type — a wine's variety (else its style), a beer's style — then
 * its country. Plain words only; blanks are left out.
 */
export const shareFacts = (
  attributes: Readonly<Record<string, unknown>>,
  country: string | null | undefined,
): string => {
  const text = (key: string): string | null => {
    const value = attributes[key];
    return typeof value === "string" && value.trim() !== ""
      ? value.trim()
      : null;
  };
  // Reference values arrive as enums (`ZINFANDEL`, `UNITED_STATES`): read
  // them the way the item page does.
  const variety = text("variety");
  const wineStyle = text("wineStyle");
  const beerStyle = text("beerStyle");
  const spiritType = text("spiritType");
  const other =
    text("spiritStyle") ??
    text("sakeType") ??
    text("roastLevel") ??
    text("category");
  const kind =
    (variety && formatWineVariety(variety)) ??
    (wineStyle && formatWineStyle(wineStyle)) ??
    (beerStyle && formatBeerStyle(beerStyle)) ??
    (spiritType && formatSpiritType(spiritType)) ??
    (other && formatEnum(other)) ??
    null;
  const place = country?.trim()
    ? (formatCountry(country.trim()) ?? null)
    : null;
  return [kind || null, place]
    .filter((part): part is string => part !== null)
    .join(" · ");
};

function ShareRow({
  icon: Icon,
  label,
  onSelect,
}: {
  icon: AppIcon;
  label: string;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        {...pressFeedback()}
        onClick={() => {
          feedback("tick");
          onSelect();
        }}
        className={cn(
          "t-body relative flex min-h-13 w-full items-center gap-4 rounded-md px-1 text-left text-ink outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring",
          PRESS_CLASS,
        )}
      >
        <Icon aria-hidden className="size-5 shrink-0 text-act-ink" />
        <span>{label}</span>
        <HapticOverlay />
      </button>
    </li>
  );
}

/** What the share card shows: the item as a stranger opening the link sees it. */
function ShareCard({
  itemId,
  itemType,
  itemName,
}: {
  itemId: string;
  itemType: ApiItemType;
  itemName: string;
}) {
  const [summary] = useQuery({
    query: ItemSummaryQuery,
    variables: { itemId, type: itemType },
  });
  const [extras] = useQuery({
    query: ItemCorrectionQuery,
    variables: { itemId, type: itemType },
  });
  // R-492: the photo is the share page's own (the newest public one), never
  // one only you can see.
  const [shared] = useQuery({
    query: SharedItemQuery,
    variables: { id: itemId, type: itemType },
  });
  const page = unwrapResult(shared.data?.sharedItem, "SharedItem");
  const { url: photoUrl, onError } = usePhoto(
    page.ok ? page.data.imageUrl : null,
  );
  const Glyph = itemTypeTokens[itemType].glyph;
  const read = unwrapResult(summary.data?.item, "QueryItemSuccess");
  const core = read.ok ? readFragment(ItemCoreFragment, read.data.data) : null;
  const attributes = read.ok
    ? (readFragment(
        ItemAttributesFragment,
        read.data.data,
      ) as unknown as Record<string, unknown>)
    : {};
  const brands = unwrapResult(extras.data?.item, "QueryItemSuccess");
  const maker = brands.ok
    ? (shownBrandOf(brands.data.data.brands.edges.map((edge) => edge.node))
        ?.name ?? null)
    : null;
  const facts = shareFacts(attributes, core?.country);
  const average = core?.score?.average ?? null;
  const count = core?.score?.count ?? 0;
  const name = core === null ? itemName : displayItemName(core.name);
  return (
    <figure
      data-slot="share-card"
      aria-label={`Preview: ${name}${maker === null ? "" : `, ${maker}`}`}
      // On the sheet's own fill the card needs the page's (Cellars-Bottles).
      className="m-0 flex min-h-46 overflow-hidden rounded-lg bg-background"
    >
      <div className="flex min-w-0 flex-[3] flex-col gap-1 p-4">
        <span className="t-micro text-ink-2">
          {itemTypeTokens[itemType].label}
        </span>
        <span className="t-title wrap-break-word text-ink">{name}</span>
        {maker !== null && <span className="t-body text-ink-2">{maker}</span>}
        {facts !== "" && <span className="t-cap text-ink-2">{facts}</span>}
        {average !== null && count > 0 && (
          <span className="t-cap tabular text-ink-2">
            Everyone {average.toFixed(1)} · {count}{" "}
            {count === 1 ? "rating" : "ratings"}
          </span>
        )}
        <figcaption className="t-micro mt-auto pt-2 text-ink-3">
          Cellar Assistant
        </figcaption>
      </div>
      <div
        aria-hidden
        data-slot="share-card-picture"
        className="relative flex flex-[2] items-center justify-center bg-raised"
      >
        {photoUrl === null ? (
          <Glyph strokeWidth={ICON_STROKE} className="size-12 text-glyph" />
        ) : (
          <Image
            src={photoUrl}
            alt=""
            fill
            sizes="180px"
            placeholder={getNextPlaceholder(
              page.ok ? page.data.imagePlaceholder : null,
            )}
            onError={onError}
            className="object-cover"
          />
        )}
      </div>
    </figure>
  );
}

/**
 * The item's Share (L14, ITM-35, Cellars-Bottles `share` / `share-code`):
 * "Share · Anyone with the link", a preview of the card the link opens
 * first, then Copy link, Show code (the QR code in the card's place, and
 * Show preview back) and More ways (the system share sheet, where there is
 * one). The URL is the item's own public page.
 */
export function ItemShareSheet({
  open,
  onOpenChange,
  itemId,
  itemType,
  itemName,
}: ItemShareProps & {
  itemName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const origin = useOrigin();
  const canShare = useCanShare();
  const [code, setCode] = useState(false);
  useEffect(() => {
    if (open) setCode(false);
  }, [open]);
  const url = itemShareUrl(origin, itemType, itemId);
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Share"
      description="Anyone with the link"
    >
      <div data-slot="share-sheet" className="flex flex-col gap-4 pb-2">
        {code ? (
          <QrCode
            value={url}
            label={`QR code for ${itemName}`}
            className={QR_CARD_CLASS}
          />
        ) : (
          open && (
            <ShareCard
              itemId={itemId}
              itemType={itemType}
              itemName={itemName}
            />
          )
        )}
        <ul className="flex flex-col">
          <ShareRow
            icon={CopyLink}
            label="Copy link"
            onSelect={() => {
              void copyLink(url);
            }}
          />
          <ShareRow
            icon={code ? Photo : Barcode}
            label={code ? "Show preview" : "Show code"}
            onSelect={() => setCode((shown) => !shown)}
          />
          {canShare && (
            <ShareRow
              icon={ShareOut}
              label="More ways"
              onSelect={() => {
                navigator.share({ title: itemName, url }).catch(() => {
                  /* The person closed the system sheet: nothing to say. */
                });
              }}
            />
          )}
        </ul>
      </div>
    </ResponsiveDialog>
  );
}

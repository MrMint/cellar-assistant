"use client";

import { useEffect, useState } from "react";
import { useQuery } from "urql";
import { ICON_STROKE, Place, Scan } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { onDrinkLogChanged } from "@/components/drink-log/log-events";
import { useGeolocation } from "@/components/map/hooks/useGeolocation";
import { buttonVariants } from "@/components/ui/button-variants";
import { useUnits } from "@/components/user/units";
import { useReread } from "@/hooks/useReread";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import { cn } from "@/lib/utils";
import type { ItemView } from "./adapter";
import {
  ItemSeenAtQuery,
  SCAN_A_MENU_HREF,
  type SeenAtRow,
  seenAtDistance,
  seenAtRows,
  seenAtView,
  seenAtWhy,
} from "./seen-at";

/**
 * "Seen at" (L10, board SeenAt): the places this item was seen on a scanned
 * menu or logged, as far as the viewer may see them — the server leaves out
 * every place and log they may not (`ItemActor.seenAt`).
 *
 * A slot (L38): it fetches through urql after mount and renders nothing until
 * it has an answer, so `ItemPageView` stays synchronous and a static render
 * is empty. With no places yet it shows the scan prompt alone, where menu
 * scanning is offered (W-15, `seenAtView`). A drink log written from anywhere
 * re-asks (W-14, `drink-log/log-events.ts`): a log with a place shows here
 * without a reload. It never asks for location: the item page is not a
 * place to raise the OS prompt (D14 asks on demand). When the browser already
 * shares a position the list is nearest first with distances; otherwise
 * newest first.
 */
export function SeenAtSection({ item }: { item: ItemView }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  // Nothing before mount: no urql on a static render, and no relative time
  // to mismatch on hydration.
  if (now === null) return null;
  return <SeenAtList item={item} now={now} />;
}

function SeenAtList({ item, now }: { item: ItemView; now: number }) {
  const geo = useGeolocation();
  const near =
    geo.location === null
      ? null
      : { lat: geo.location.latitude, lng: geo.location.longitude };
  const variables = { id: item.itemId, type: item.type, near };
  const [{ data }] = useQuery({
    query: ItemSeenAtQuery,
    variables,
    // After mount, and once the position question has settled, so a granted
    // position does not fetch twice.
    pause: geo.loading && geo.permission === "granted",
  });
  const reread = useReread(ItemSeenAtQuery, variables);
  useEffect(
    () => onDrinkLogChanged(item.itemId, () => void reread()),
    [item.itemId, reread],
  );
  const menuScanOffered = isOffered(useAiCapabilities(), "menuScan");
  const view = seenAtView(data, menuScanOffered);
  if (view === "none") return null;
  const rows = seenAtRows(data);

  return (
    <section
      data-slot="seen-at"
      aria-labelledby="seen-at-title"
      className="flex min-w-0 flex-col gap-2"
    >
      <h2 id="seen-at-title" className={SECTION_TITLE}>
        Seen at
      </h2>
      {view === "list" ? (
        <>
          <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-edge bg-card p-4">
            <ul className="-my-1 flex flex-col">
              {rows.map((row) => (
                <SeenAtItem key={row.place.id} row={row} now={now} />
              ))}
            </ul>
            <p className="t-cap text-ink-3">
              From menus scanned on shared places, your own logs, and friends'
              logs they share with you.{near === null ? "" : " Nearest first."}
            </p>
          </div>
          <ScanPrompt question="Seen it somewhere else?" />
        </>
      ) : (
        // W-15: seen nowhere yet, the section is the prompt — the way into
        // scan-anywhere (Cellars-Bottles page-more: "Seen it on a menu?").
        <ScanPrompt question="Seen it on a menu?" />
      )}
    </section>
  );
}

/** The board's section title over a panel (`.psec .rhead`): 20 px light. */
const SECTION_TITLE = "t-quote font-light text-ink";

/**
 * A11Y-5 / ITM-93: the scan prompt is one panel row — the menu glyph, the
 * question, and "Scan a menu" as an outlined button (the kit's secondary),
 * not brand-coloured text, which read at 1.63:1 on the dark card.
 */
function ScanPrompt({ question }: { question: string }) {
  return (
    <div
      data-slot="scan-prompt"
      className="flex min-h-[72px] items-center gap-3 rounded-lg border border-edge bg-card p-4"
    >
      <span
        aria-hidden
        // At 320 its room is the question's, or "somewhere" is cut in two.
        className="flex size-10 shrink-0 items-center justify-center rounded-md bg-raised text-ink-2 max-[359px]:hidden"
      >
        <Scan strokeWidth={ICON_STROKE} className="size-5" />
      </span>
      <p className="t-body min-w-0 flex-1 text-ink">{question}</p>
      <Link
        href={SCAN_A_MENU_HREF}
        underline="none"
        className={cn(buttonVariants({ variant: "outline" }), "px-3.5")}
      >
        Scan a menu
      </Link>
    </div>
  );
}

function SeenAtItem({ row, now }: { row: SeenAtRow; now: number }) {
  const [units] = useUnits();
  const distance = seenAtDistance(row.distanceMeters ?? null, units);
  const menu = row.kind === "MENU";
  return (
    <li>
      <Link
        href={`/places/${row.place.id}`}
        className="flex min-h-14 items-center gap-3 rounded-md py-1 text-ink-1"
      >
        <span
          aria-hidden
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-md",
            menu ? "bg-primary/25" : "bg-surface-3",
          )}
        >
          {menu ? (
            <Scan className="size-[18px]" />
          ) : (
            <Place className="size-[18px]" />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="t-body truncate">{row.placeName}</span>
          <span className="t-cap truncate text-ink-3">
            {seenAtWhy(row, now)}
          </span>
        </span>
        {distance === null ? null : (
          <span className="t-cap shrink-0 text-ink-3 tabular-nums">
            {distance}
          </span>
        )}
      </Link>
    </li>
  );
}

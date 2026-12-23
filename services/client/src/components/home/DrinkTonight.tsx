"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useClient } from "urql";
import { ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { ShellBlocks } from "@/components/app/LoadingShell";
import { Photo } from "@/components/app/parts/Photo";
import { itemTypeTokens } from "@/components/app/TypeChip";
import { Skeleton } from "@/components/ui/skeleton";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { browserTimeZone } from "@/lib/time-zone/client";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import { DrinkTonightSheet } from "./DrinkTonightSheet";
import {
  firstTonight,
  hasTonight,
  type TonightAnswer,
  type TonightBottle,
  tonightLine,
} from "./drink-tonight";
import { askTonight, useTonight } from "./useTonight";

/** The row and its skeleton: 64 tall, taller only for larger text. */
const ROW_CLASS =
  "flex min-h-16 w-full items-center gap-3 rounded-md bg-card p-[5px] pr-3";

/**
 * Drink tonight on Home (Drink-tonight `home`): the first pick's photo and
 * name over how many more there are. It opens the sheet, or the dialog from
 * `md`. With nothing that fits it is not there; with everything put away it
 * stays, as the way back.
 */
export function DrinkTonight({ first }: { first: TonightAnswer }) {
  const tonight = useTonight(first);
  const { picks, skipped, open, setOpen } = tonight;
  const lead = picks[0];
  const line = tonightLine(picks.length);
  const row = lead !== undefined || skipped > 0;
  return (
    <>
      {row && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={
            lead === undefined
              ? "Drink tonight, all skipped until tomorrow"
              : `${line}: ${lead.name}`
          }
          data-slot="drink-tonight-row"
          onClick={() => {
            feedback("press");
            setOpen(true);
          }}
          className={cn(
            ROW_CLASS,
            "relative text-left text-ink outline-none transition-colors duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised",
          )}
        >
          <Thumb bottle={lead} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="t-head truncate">
              {lead?.name ?? "Drink tonight"}
            </span>
            <span className="t-cap truncate text-ink-2">{line}</span>
          </span>
          <ChevronRight
            aria-hidden
            strokeWidth={ICON_STROKE}
            className="size-4 shrink-0 text-ink-3"
          />
          <HapticOverlay />
        </button>
      )}
      {(row || open) && <DrinkTonightSheet tonight={tonight} />}
    </>
  );
}

function Thumb({ bottle }: { bottle: TonightBottle | undefined }) {
  const Glyph = itemTypeTokens[bottle?.type ?? "WINE"].glyph;
  return (
    <span
      aria-hidden
      className="relative flex size-13.5 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-raised"
    >
      <Photo
        url={bottle?.photoUrl}
        sizes="54px"
        placeholder={getNextPlaceholder(bottle?.placeholder)}
        className="object-cover"
        fallback={
          <Glyph strokeWidth={ICON_STROKE} className="size-6 text-glyph" />
        }
      />
    </span>
  );
}

/**
 * The row for the day where this browser is (R-352). `zone` is the one the
 * server read `first` in. Before the browser has told it, it read nothing: the
 * row is asked for here, and until then nothing is drawn under it, so nothing
 * moves. In another zone (after a flight) the row already drawn takes the
 * right day's words in its place, or keeps its own when that day has none (T2).
 */
export function DrinkTonightHere({
  first,
  zone,
}: {
  first: TonightAnswer | null;
  zone: string | null;
}) {
  const client = useClient();
  const [held] = useState(useInBrowser());
  const [own, setOwn] = useState<{
    readonly over: TonightAnswer | null;
    readonly answer: TonightAnswer | null;
  } | null>(null);
  useEffect(() => {
    const here = browserTimeZone();
    if (zone !== null && (here === null || here === zone)) return;
    let gone = false;
    void firstTonight(askTonight(client, null)).then((answer) => {
      if (gone) return;
      // No answer, or a late one, leaves the row as it was (R-372).
      setOwn((held) =>
        answer === null && held?.over === first
          ? held
          : { over: first, answer },
      );
    });
    return () => {
      gone = true;
    };
  }, [client, first, zone]);
  const read = own !== null && own.over === first;
  const shown = read && hasTonight(own.answer) ? own.answer : first;
  if (shown !== null) return <DrinkTonight first={shown} />;
  return read ? null : <TonightHold drawn={held} />;
}

const noSubscribe = () => () => {};

/** False in the server's HTML, and while it is taken over. */
const useInBrowser = (): boolean =>
  useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );

/**
 * The row while the picks are on their way. Coming from another page its
 * place is held. In the server's HTML nothing is drawn, for there may be no
 * row, and `HomeSlot` draws nothing under it until that is known (T3).
 */
export function DrinkTonightPending() {
  return <TonightHold drawn={useInBrowser()} />;
}

function TonightHold({ drawn }: { drawn: boolean }) {
  if (!drawn) return <span hidden data-tonight-pending />;
  return (
    <ShellBlocks>
      <div className={ROW_CLASS}>
        <Skeleton className="size-13.5 shrink-0 rounded-sm" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-3 w-32" />
        </div>
      </div>
    </ShellBlocks>
  );
}

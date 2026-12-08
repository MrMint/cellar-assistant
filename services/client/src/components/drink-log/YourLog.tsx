"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "urql";
import { BottomSheet } from "@/components/app/BottomSheet";
import { Cocktail, Delete, Edit, ICON_STROKE } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { formatKitScore, Stars } from "@/components/app/parts/Stars";
import { ApiError } from "@/components/cellar-api/ApiError";
import { useItemActions } from "@/components/item/ItemActions";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { type FragmentOf, readFragment } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { type LogDrinkMode, LogDrinkSheet } from "./LogDrinkSheet";
import {
  draftFromEntry,
  type LogDraft,
  type LogSubject,
  logDate,
  logMeta,
} from "./log-draft";
import { announceDrinkLogChanged } from "./log-events";
import {
  DeleteDrinkLogMutation,
  DrinkLogEntryFragment,
  ItemDrinkLogQuery,
  RestoreDrinkLogMutation,
} from "./queries";
import { useDrinkLogFeedback } from "./useDrinkLogFeedback";

/** The newest this many are read; the section says when there are more. */
const SHOWN = 20;
/** The board's Your log: the latest few, then "All n check-ins". */
const FIRST = 3;

export type DrinkLogRow = {
  id: string;
  createdAt: string;
  score: number | null;
  note: string | null;
  tags: readonly string[];
  companionNames: readonly string[];
  companionCount: number;
  placeName: string | null;
  photoUrl: string | null;
  canEdit: boolean;
  /** Yours, and you logged it: "Who with" can still change. */
  canEditCompanions: boolean;
  canRemove: boolean;
  draft: LogDraft;
};

/** One `DrinkLogEntry` → a row: who with and where as one line. */
export const drinkLogRow = (
  node: FragmentOf<typeof DrinkLogEntryFragment>,
): DrinkLogRow => {
  const entry = readFragment(DrinkLogEntryFragment, node);
  const place = entry.place;
  return {
    id: entry.id,
    createdAt: entry.createdAt as string,
    score: entry.score,
    note: entry.note,
    tags: entry.tags,
    companionNames: entry.companions.edges.map((edge) => edge.node.displayName),
    companionCount: entry.companionIds.length,
    placeName: place === null ? null : (place.displayName ?? place.name),
    photoUrl: entry.photo?.url ?? null,
    canEdit: entry.isMine,
    canEditCompanions: entry.isMine && entry.createdById === entry.userId,
    canRemove: entry.canRemove,
    draft: draftFromEntry({
      score: entry.score,
      note: entry.note,
      tags: entry.tags,
      place,
      photo: entry.photo,
      createdAt: entry.createdAt as string,
      companionIds: entry.companionIds,
    }),
  };
};

/**
 * "Your log" (D8): every time you had this item, newest first — with or
 * without a bottle, each with its own optional score (never the review, D5),
 * note, place and companions. The board's rows (ITM-56, ITM-72): a tonal
 * block with no outline, the latest three, then "All n check-ins"; no verb
 * in the heading (Check in is the page's). A row is its own button, "Edit or
 * delete".
 *
 * Reads `Item.checkIns(scope: MINE)` itself rather than through the page's
 * server query, so a log, an edit or an Undo re-reads just this section; the
 * page is refreshed too, for anything else that counts drinks.
 *
 * Deleting an entry does not ask first (X03): it goes at once, with **Undo**
 * on the toast (design §4.7 — a reversible removal gets Undo, not a confirm).
 * Undo is `restoreDrinkLog`, which puts back the same entries — ids, dates and
 * the companions' entries the delete took with it — so nothing about the
 * log reads differently afterwards.
 */
export function YourLog({
  subject,
  className,
}: {
  subject: LogSubject;
  className?: string;
}) {
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mode, setMode] = useState<LogDrinkMode>({ kind: "new" });
  const [actionsFor, setActionsFor] = useState<DrinkLogRow | null>(null);
  const [all, setAll] = useState(false);
  // The ⋯ sheet is titled with the log's date and time (Cellars-Pour 28).
  const menuDate = useLocalDate(actionsFor?.createdAt ?? "", true);

  const [{ data, fetching, error }, reexecute] = useQuery({
    query: ItemDrinkLogQuery,
    variables: { type: subject.itemType, itemId: subject.itemId, first: SHOWN },
  });
  const refresh = useCallback(() => {
    reexecute({ requestPolicy: "network-only" });
    router.refresh();
  }, [reexecute, router]);
  const onSaved = useDrinkLogFeedback({
    itemName: subject.itemName,
    onChanged: refresh,
  });
  const [, deleteDrinkLog] = useMutation(DeleteDrinkLogMutation);
  const [, restoreDrinkLog] = useMutation(RestoreDrinkLogMutation);

  const result = unwrapResult(data?.item, "QueryItemSuccess");
  const connection = result.ok ? result.data.data.checkIns : null;
  const rows = connection?.edges.map((edge) => drinkLogRow(edge.node)) ?? [];
  const total = connection?.totalCount ?? rows.length;

  // X09: on the item page one "Log a drink" sheet serves the whole page —
  // the ActionBar, the bottle rows and this section — and says when a log
  // landed, so this list re-reads whichever of them wrote it.
  const actions = useItemActions();
  const logVersion = actions?.logVersion ?? 0;
  const seenVersion = useRef(logVersion);
  useEffect(() => {
    if (logVersion === seenVersion.current) return;
    seenVersion.current = logVersion;
    reexecute({ requestPolicy: "network-only" });
  }, [logVersion, reexecute]);

  const openNew = () => {
    if (actions !== null) {
      actions.logDrink();
      return;
    }
    setMode({ kind: "new" });
    setSheetOpen(true);
  };

  const restore = async (id: string) => {
    const restored = unwrapResult(
      (await restoreDrinkLog({ id })).data?.restoreDrinkLog,
      "RestoredDrinkLogPayload",
    );
    if (!restored.ok) {
      notify("Couldn't bring that check-in back", {
        tone: "error",
        description: restored.error.message,
      });
      return;
    }
    notify("Check-in restored", { tone: "success" });
    announceDrinkLogChanged(subject.itemId);
    refresh();
  };

  const remove = async (row: DrinkLogRow) => {
    const removed = unwrapResult(
      (await deleteDrinkLog({ id: row.id })).data?.deleteDrinkLog,
      "DeletedDrinkLogPayload",
    );
    if (!removed.ok) {
      notify("Couldn't delete that check-in", {
        tone: "error",
        description: removed.error.message,
      });
      return;
    }
    announceDrinkLogChanged(subject.itemId);
    refresh();
    notify(
      removed.data.ids.length > 1
        ? `Check-in deleted, with ${removed.data.ids.length - 1} for friends`
        : "Check-in deleted",
      { undo: () => void restore(row.id) },
    );
  };

  const shown = all ? rows : rows.slice(0, FIRST);

  return (
    <>
      <section
        id="your-log"
        aria-labelledby="your-log-heading"
        data-slot="your-log"
        className={cn("flex min-w-0 flex-col gap-2", className)}
      >
        <h2 id="your-log-heading" className="t-micro m-0 px-4 text-ink-3">
          Your log
        </h2>
        <div className="flex min-w-0 flex-col overflow-hidden rounded-lg bg-surface-1">
          {data === undefined && fetching ? (
            <div className="flex flex-col gap-2 p-4" aria-busy="true">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          ) : !result.ok && (data !== undefined || error !== undefined) ? (
            <div className="p-4">
              <ApiError error={result.error} />
            </div>
          ) : rows.length === 0 ? (
            // KIT empty state: glyph, title, one action.
            <div className="flex flex-col items-center gap-3 px-4 py-6 text-center">
              <Cocktail
                aria-hidden
                strokeWidth={ICON_STROKE}
                className="size-7 text-ink-3"
              />
              <p className="t-head m-0 text-ink">Nothing logged yet.</p>
              <Button variant="outline" onClick={openNew}>
                Check in
              </Button>
            </div>
          ) : (
            <>
              <ul
                aria-label="Your log, newest first"
                className="m-0 flex list-none flex-col divide-y divide-rule p-0"
              >
                {shown.map((row) => (
                  <LogEntry
                    key={row.id}
                    row={row}
                    onMore={
                      row.canEdit || row.canRemove
                        ? () => setActionsFor(row)
                        : undefined
                    }
                  />
                ))}
              </ul>
              {!all && total > FIRST && (
                <button
                  type="button"
                  onClick={() => {
                    feedback("press");
                    setAll(true);
                  }}
                  className="t-body flex min-h-12 w-full items-center border-rule border-t px-4 text-left text-act-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-sel"
                >
                  All {total} check-ins
                </button>
              )}
              {all && total > rows.length && (
                <p className="t-cap m-0 border-rule border-t px-4 py-3 text-ink-3">
                  Showing your newest {rows.length} of {total}.
                </p>
              )}
            </>
          )}
        </div>
      </section>

      <LogDrinkSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        subject={subject}
        mode={mode}
        onSaved={onSaved}
      />

      <BottomSheet
        open={actionsFor !== null}
        onOpenChange={(open) => {
          if (!open) setActionsFor(null);
        }}
        title={menuDate === "" ? "This check-in" : menuDate}
      >
        <div className="flex flex-col gap-1 pb-2">
          {actionsFor?.canEdit && (
            <Button
              variant="ghost"
              className="justify-start [&_svg]:text-act-ink"
              onClick={() => {
                const row = actionsFor;
                setActionsFor(null);
                setMode({
                  kind: "edit",
                  entryId: row.id,
                  initial: row.draft,
                  photoUrl: row.photoUrl,
                  canEditCompanions: row.canEditCompanions,
                });
                setSheetOpen(true);
              }}
            >
              <Edit aria-hidden />
              Edit
            </Button>
          )}
          {actionsFor?.canRemove && (
            <Button
              variant="ghost"
              className="justify-start text-danger"
              onClick={() => {
                const row = actionsFor;
                setActionsFor(null);
                void remove(row);
              }}
            >
              <Delete aria-hidden />
              Delete
            </Button>
          )}
        </div>
      </BottomSheet>
    </>
  );
}

/**
 * The viewer's own date ("Nov 24, 2026"), as a string because HistoryRow and
 * the sheet title take one. Timestamp's rule keeps it hydration-safe: the
 * server and the first client render both show the ISO day, and the
 * viewer's zone and locale apply only after mount.
 */
function useLocalDate(iso: string, time: boolean): string {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (!mounted) return iso.slice(0, 10);
  return new Intl.DateTimeFormat(
    undefined,
    time
      ? { dateStyle: "medium", timeStyle: "short" }
      : { dateStyle: "medium" },
  ).format(date);
}

/**
 * One log (Cellars-Pour your-log): "Checked in" with nothing scored; with a
 * score, the owner's gold stars and the number, over the note when there is
 * one, else "Rated" before them (A13); then one line of date, who with and
 * where. The whole row is a button ("… Edit or delete") when the entry is
 * yours to change; its photo, when it has one, sits at the end.
 */
function LogEntry({ row, onMore }: { row: DrinkLogRow; onMore?: () => void }) {
  const date = useLogDate(row.createdAt);
  const meta = logMeta({
    date,
    companionNames: row.companionNames,
    companionCount: row.companionCount,
    placeName: row.placeName,
  });
  const scored = row.score !== null;
  const what =
    row.score === null
      ? "Checked in"
      : `${formatKitScore(row.score)} ${row.score === 1 ? "star" : "stars"}`;
  return (
    <li
      data-slot="drink-log-entry"
      className="relative flex min-h-14 items-center gap-3 px-4 py-3 has-[>button:active]:bg-sel"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {scored ? (
          <p className="t-head m-0 flex items-center gap-2 text-ink">
            {row.note === null && <span>Rated</span>}
            <Stars value={row.score} size="sm" />
            <span className="tabular">{formatKitScore(row.score ?? 0)}</span>
          </p>
        ) : (
          <p className="t-head m-0 text-ink">Checked in</p>
        )}
        {row.note !== null && (
          <p className="t-body m-0 line-clamp-3 text-ink">{row.note}</p>
        )}
        {meta !== "" && <p className="t-cap m-0 truncate text-ink-2">{meta}</p>}
      </div>
      {row.photoUrl !== null && (
        <Image
          src={row.photoUrl}
          alt=""
          width={44}
          height={44}
          className="size-11 shrink-0 rounded-sm bg-raised object-cover"
        />
      )}
      {onMore !== undefined && (
        <button
          type="button"
          aria-label={`${[what, ...meta.split(" · ")].join(", ")}. Edit or delete`}
          onClick={() => {
            feedback("press");
            onMore();
          }}
          className="absolute inset-0 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        />
      )}
    </li>
  );
}

/**
 * A row's date ("Sep 26", "Dec 5, 2025"), hydration-safe the Timestamp way:
 * the ISO day until mount, the viewer's zone and locale after.
 */
function useLogDate(iso: string): string {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  if (now === null) return iso.slice(0, 10);
  return logDate(iso, now);
}

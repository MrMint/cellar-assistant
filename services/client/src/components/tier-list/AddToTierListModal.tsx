"use client";

/**
 * Add to a list (Social-Lists 32, add-drink-01..03; CROSS-LOT "Add to a
 * list"): the thing's name, the band it lands in ("Outstanding · from your
 * stars"), your own lists of its kind ("My beers · 100 beers", with its rank
 * chip and a check where it already is), "New beer list" (a name, then
 * Create and add) and All lists. Tapping a list adds at once; the toast says
 * where it went ("Added to Outstanding · #13 · Duchesse…") with Undo, one
 * step of that list's history (D4).
 *
 * No Unrated band (Social-Lists ruling 2): something you have not rated
 * asks for a band first, in the same sheet, rather than landing unranked.
 *
 * A thing already on one of your lists starts from the band it has there
 * (H-51), not from your rating's.
 *
 * Only your own lists are offered (`tierListOptionsFor` keeps the owner
 * check as a second line behind `myTierLists(section: MINE)`), so a list you
 * do not own is never a target. The props are unchanged: C2's `ItemMenu` and
 * `AddToListButton`, and the places' `PlaceDetailsContent` and
 * `MenuLineList`, open it.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "urql";
import {
  Add,
  Check,
  ChevronRight,
  ICON_STROKE,
  Lists,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import {
  BANDS,
  type Band,
  BandMarker,
  bandName,
  RankChip,
} from "@/components/app/parts/Rank";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { useRefreshAfterWrite } from "@/components/item/parts/pane-refresh";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useAskAgain } from "@/hooks/useAskAgain";
import { useReread } from "@/hooks/useReread";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { useTierListActions } from "./actions";
import { entryTypeOf, tierListOptionsFor } from "./adapter";
import type { TierListEntityType } from "./constants";
import { bandForScore } from "./history";
import {
  kindNoun,
  kindOne,
  rankFromBandCounts,
  rankOf,
  rankOnAppend,
} from "./lists/model";
import { ListBandCountsQuery, ListRanksQuery } from "./lists/queries";
import {
  ENTITY_ENTRIES_PAGE_SIZE,
  GetTierListsForItemQuery,
  GetTierListsForPlaceQuery,
  TIER_LISTS_PAGE_SIZE,
} from "./queries";
import { defaultListName } from "./TierListForm";
import { useAllMyTierLists } from "./useAllMyTierLists";

interface AddToTierListModalProps {
  open: boolean;
  onClose: () => void;
  entityId: string;
  entityType: TierListEntityType;
  entityName: string;
  /** The old query's `$userId`; unused — the API knows the viewer. */
  userId?: string;
  /** H-51: the toast's Undo took the add back, after the sheet had closed. */
  onUndone?: () => void;
}

const asBand = (band: number): Band | null =>
  band >= 1 && band <= 5 ? (band as Band) : null;

/** An entry's rank on one list, read from that list (`ListRanksQuery`). */
function EntryRank({
  tierListId,
  entryId,
  band,
}: {
  tierListId: string;
  entryId: string;
  band: number;
}) {
  const [{ data }] = useQuery({
    query: ListRanksQuery,
    variables: { id: tierListId },
    requestPolicy: "network-only",
  });
  const list = unwrapResult(data?.tierList, "TierList");
  const rank = list.ok
    ? rankOf(
        list.data.items.edges.map((edge) => edge.node),
        entryId,
      )
    : null;
  const chipBand = asBand(band);
  if (rank === null || chipBand === null) return null;
  return <RankChip rank={rank} band={chipBand} />;
}

type PendingRank = {
  tierListId: string;
  listName: string;
  band: Band;
  editSeq: number | null;
};

/**
 * F-181: reads one list's `bandCounts` after an add and hands back the add's
 * rank (null when the read fails), once. Renders nothing.
 */
function RankAfterAdd({
  tierListId,
  band,
  onRank,
}: {
  tierListId: string;
  band: number;
  onRank: (rank: number | null) => void;
}) {
  const [{ data, error, fetching }] = useQuery({
    query: ListBandCountsQuery,
    variables: { id: tierListId },
    requestPolicy: "network-only",
  });
  const said = useRef(false);
  useEffect(() => {
    if (said.current || fetching) return;
    if (data === undefined && error === undefined) return;
    said.current = true;
    const counted = unwrapResult(data?.tierList, "TierList");
    onRank(
      counted.ok ? rankFromBandCounts(counted.data.bandCounts, band) : null,
    );
  }, [band, data, error, fetching, onRank]);
  return null;
}

const ROW =
  "relative flex min-h-14 w-full items-center gap-4 rounded-md px-1 text-left outline-none transition-transform duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:scale-97 disabled:opacity-40 motion-reduce:active:scale-100 [@media(hover:hover)]:enabled:hover:bg-raised";

/**
 * V1-28: from `md` the title, the bands and Close stay put, and only the
 * lists scroll. The dialog's body becomes a column its rows can shrink in.
 */
const HEAD_STAYS =
  "md:max-w-[440px] md:grid-rows-[auto_minmax(0,1fr)] md:overflow-hidden md:[&>[data-slot=dialog-body]]:flex md:[&>[data-slot=dialog-body]]:flex-col";

export function AddToTierListModal({
  open,
  onClose,
  entityId,
  entityType,
  entityName,
  onUndone,
}: AddToTierListModalProps) {
  // The page, and the desktop pane around an item (H-51).
  const refresh = useRefreshAfterWrite();
  /** F-181: an add whose #n waits on the list's bandCounts. */
  const [pendingRank, setPendingRank] = useState<PendingRank | null>(null);
  const { addItemToTierListAction, addTierListAction, undoAction } =
    useTierListActions();
  const isPlace = entityType === "place";
  const itemType = entryTypeOf(entityType);

  // network-only: an add elsewhere must show on reopen.
  const itemVariables = {
    itemId: entityId,
    itemType: itemType === "PLACE" ? ("WINE" as const) : itemType,
    first: ENTITY_ENTRIES_PAGE_SIZE,
  };
  const [{ data: itemData, fetching: itemFetching, error: itemError }] =
    useQuery({
      query: GetTierListsForItemQuery,
      variables: itemVariables,
      pause: !open || isPlace,
      requestPolicy: "network-only",
    });
  const rereadItem = useReread(GetTierListsForItemQuery, itemVariables);
  const placeVariables = { placeId: entityId, first: TIER_LISTS_PAGE_SIZE };
  const [{ data: placeData, fetching: placeFetching, error: placeError }] =
    useQuery({
      query: GetTierListsForPlaceQuery,
      variables: placeVariables,
      pause: !open || !isPlace,
      requestPolicy: "network-only",
    });
  const rereadPlace = useReread(GetTierListsForPlaceQuery, placeVariables);
  // network-only for the same reason: a list created elsewhere must show.
  const {
    lists,
    viewerId,
    loading: listsLoading,
    error: listsError,
    readAgain: readListsAgain,
  } = useAllMyTierLists({ active: open, fresh: true });
  // VI-3: a read that failed is not "you have no lists", nor "on none of
  // them": the sheet says so and offers nothing until both have answered.
  const entityUnread = (isPlace ? placeError : itemError) !== undefined;
  const unread = open && (entityUnread || listsError !== null);
  const { askAgain, asking } = useAskAgain(unread, () =>
    Promise.all([
      entityUnread ? (isPlace ? rereadPlace() : rereadItem()) : null,
      listsError !== null ? readListsAgain() : null,
    ]),
  );
  const fetching =
    (isPlace ? placeFetching : itemFetching) || listsLoading || asking;
  const entity = isPlace
    ? (() => {
        const place = unwrapResult(placeData?.place, "Place");
        return place.ok
          ? {
              entries: place.data.tierListEntries.edges,
              myScore: place.data.myInteraction?.rating ?? null,
            }
          : { entries: [], myScore: null };
      })()
    : (() => {
        const item = unwrapResult(itemData?.item, "QueryItemSuccess");
        return item.ok
          ? {
              entries: item.data.data.tierListEntries.edges,
              myScore: item.data.data.myReview?.score ?? null,
            }
          : { entries: [], myScore: null };
      })();
  const entries = entity.entries.map((edge) => edge.node);
  /** X23: your verdict's band; null when you have not rated it. */
  const ratedBand = asBand(bandForScore(entity.myScore));
  const [pickedBand, setPickedBand] = useState<Band | null>(null);

  const [addingToListId, setAddingToListId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [creating, setCreating] = useState(false);

  const options = tierListOptionsFor(lists, entries, viewerId, entityType);
  /** H-51: the band it has on your lists, the best of them when they differ. */
  const listedOn = options.reduce<(typeof options)[number] | null>(
    (best, option) =>
      (option.alreadyInBand ?? 0) > (best?.alreadyInBand ?? 0) ? option : best,
    null,
  );
  const listedBand = asBand(listedOn?.alreadyInBand ?? 0);
  const startBand = listedBand ?? ratedBand;
  const band = startBand ?? pickedBand;
  const counts = new Map(lists.map((list) => [list.id, list.itemCount]));
  const busy = addingToListId != null || creating;

  // A fresh sheet each time it opens.
  useEffect(() => {
    if (!open) return;
    setShowCreate(false);
    setPickedBand(null);
    setNewListName(defaultListName(entityType));
  }, [open, entityType]);

  /**
   * The add's toast: band, rank and name, and an Undo that takes back
   * exactly that add (`editSeq`) — or no Undo when the add's edit could not
   * be named, rather than one that might take back a newer edit.
   */
  const added = useCallback(
    (
      tierListId: string,
      listName: string,
      landed: Band,
      rank: number | null,
      editSeq: number | null,
    ) => {
      feedback("success");
      const message = [
        `Added to ${bandName(landed)}`,
        rank === null ? null : `#${rank}`,
        entityName,
      ]
        .filter((part) => part !== null)
        .join(" · ");
      if (editSeq === null) {
        notify(message);
        return;
      }
      notify(message, {
        undo: () => {
          void undoAction(tierListId, editSeq).then((result) => {
            if (result.success) {
              notify(`Off ${listName}`);
              refresh();
              onUndone?.();
            } else {
              fail(
                result.moved === true
                  ? `${listName} changed elsewhere · nothing undone`
                  : result.error,
              );
            }
          });
        },
      });
    },
    [entityName, onUndone, refresh, undoAction],
  );

  const handleAddToList = useCallback(
    async (tierListId: string, listName: string) => {
      if (band === null) return;
      setAddingToListId(tierListId);
      try {
        const result = await addItemToTierListAction(
          tierListId,
          entityId,
          entityType,
          band,
        );
        if (result.success) {
          const list = lists.find((option) => option.id === tierListId);
          const rank =
            list === undefined
              ? null
              : rankOnAppend(list.bands, list.itemCount, band);
          refresh();
          onClose();
          // F-181: past the 100 entries the picker holds, the #n comes from
          // the list's own bandCounts (F-85), read once the add has landed
          // (`RankAfterAdd`), never from the capped page.
          if (rank === null && list !== undefined) {
            setPendingRank({
              tierListId,
              listName,
              band,
              editSeq: result.editSeq ?? null,
            });
            return;
          }
          added(tierListId, listName, band, rank, result.editSeq ?? null);
        } else {
          fail(result.error ?? "Couldn’t add it · try again");
        }
      } finally {
        setAddingToListId(null);
      }
    },
    [
      band,
      entityId,
      entityType,
      onClose,
      refresh,
      addItemToTierListAction,
      added,
      lists,
    ],
  );

  const handleCreateAndAdd = useCallback(async () => {
    if (band === null) return;
    const name = newListName.trim();
    if (name.length === 0) {
      feedback("refuse");
      return;
    }
    setCreating(true);
    try {
      const created = await addTierListAction(
        name,
        undefined,
        "PRIVATE",
        entityType,
      );
      if (!created.success || !created.tierListId) {
        fail(created.error ?? "Couldn’t make the list · try again");
        return;
      }
      const result = await addItemToTierListAction(
        created.tierListId,
        entityId,
        entityType,
        band,
      );
      if (result.success) {
        refresh();
        onClose();
        // The only entry on a new list is #1.
        added(created.tierListId, name, band, 1, result.editSeq ?? null);
      } else {
        fail(result.error ?? "Couldn’t add it · try again");
      }
    } finally {
      setCreating(false);
    }
  }, [
    band,
    newListName,
    entityId,
    entityType,
    onClose,
    refresh,
    addItemToTierListAction,
    addTierListAction,
    added,
  ]);

  const kind = kindOne(entityType);

  return (
    <>
      {pendingRank !== null && (
        <RankAfterAdd
          key={`${pendingRank.tierListId}:${pendingRank.editSeq ?? ""}`}
          tierListId={pendingRank.tierListId}
          band={pendingRank.band}
          onRank={(rank) => {
            const { tierListId, listName, band: landed, editSeq } = pendingRank;
            setPendingRank(null);
            added(tierListId, listName, landed, rank, editSeq);
          }}
        />
      )}
      <ResponsiveDialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        title="Add to a list"
        description={entityName}
        className={HEAD_STAYS}
      >
        <div
          data-slot="add-to-list"
          className="flex flex-col gap-2 pb-1 md:min-h-0 md:flex-1"
        >
          {fetching ? (
            <div className="flex justify-center py-6">
              <Spinner aria-hidden />
              <span className="sr-only">Loading your lists</span>
            </div>
          ) : unread ? (
            <div className="flex flex-col items-start gap-3 pb-4">
              <p role="alert" className="t-body m-0 text-ink">
                Couldn’t load your lists. Check your connection and try again.
              </p>
              <Button type="button" variant="outline" onClick={askAgain}>
                Try again
              </Button>
            </div>
          ) : (
            <>
              {startBand !== null ? (
                <p className="t-body m-0 flex min-h-11 items-center gap-3 text-ink-2">
                  <BandMarker band={startBand} />
                  <span className="min-w-0 wrap-break-word">
                    {bandName(startBand)} ·{" "}
                    {listedBand !== null
                      ? `as on ${listedOn?.name}`
                      : `from your ${isPlace ? "rating" : "stars"}`}
                  </span>
                </p>
              ) : (
                <fieldset className="m-0 flex flex-col gap-2 border-0 p-0 pb-2">
                  <legend className="t-body mb-2 p-0 text-ink-2">
                    Not rated yet · pick a band
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {BANDS.map(({ band: value, name }) => {
                      const on = pickedBand === value;
                      return (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            feedback("tick");
                            setPickedBand(value);
                          }}
                          className={cn(
                            "t-head inline-flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-md border px-3.5 outline-none transition-transform duration-(--ca-dur-micro) ease-standard focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink focus-visible:outline-offset-2 active:scale-97 motion-reduce:active:scale-100",
                            on
                              ? "border-edge-2 bg-sel text-ink"
                              : "border-edge text-ink-2",
                          )}
                        >
                          <BandMarker band={value} />
                          {name}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              )}

              <div
                data-slot="add-to-list-rows"
                className="flex flex-col gap-2 md:-mx-6 md:min-h-0 md:overflow-y-auto md:px-6 md:py-1"
              >
                {options.length > 0 && (
                  <ul className="m-0 flex list-none flex-col p-0">
                    {options.map((option) => {
                      const entry = entries.find(
                        (node) => node.tierListId === option.id,
                      );
                      const count = counts.get(option.id) ?? 0;
                      const isAdding = addingToListId === option.id;
                      const body = (
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="t-body truncate text-ink">
                            {option.name}
                          </span>
                          <span className="t-cap tabular text-ink-2">
                            {kindNoun(entityType, count)}
                          </span>
                        </span>
                      );
                      if (entry !== undefined) {
                        return (
                          <li
                            key={option.id}
                            className="flex min-h-14 items-center gap-4 px-1"
                          >
                            {body}
                            <EntryRank
                              tierListId={option.id}
                              entryId={entry.id}
                              band={entry.band}
                            />
                            <Check
                              strokeWidth={ICON_STROKE}
                              className="size-5 shrink-0 text-act-ink"
                              aria-label="On this list"
                            />
                          </li>
                        );
                      }
                      return (
                        <li key={option.id}>
                          <button
                            type="button"
                            disabled={busy || band === null}
                            aria-busy={isAdding || undefined}
                            onClick={() => {
                              feedback("tick");
                              void handleAddToList(option.id, option.name);
                            }}
                            className={ROW}
                          >
                            {body}
                            {isAdding ? (
                              <Spinner aria-hidden />
                            ) : (
                              <Add
                                aria-hidden
                                strokeWidth={ICON_STROKE}
                                className="size-5 shrink-0 text-act-ink"
                              />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {showCreate ? (
                  <form
                    className="flex flex-col gap-3 pt-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!busy) void handleCreateAndAdd();
                    }}
                  >
                    <label
                      htmlFor="add-to-list-new-name"
                      className="t-head text-ink"
                    >
                      New {kind} list
                    </label>
                    <Input
                      id="add-to-list-new-name"
                      autoFocus
                      autoComplete="off"
                      value={newListName}
                      onChange={(event) => setNewListName(event.target.value)}
                      disabled={busy}
                    />
                    <Button
                      type="submit"
                      className="h-11 w-full"
                      disabled={busy || band === null}
                    >
                      {creating && <Spinner aria-hidden />}
                      Create and add
                    </Button>
                  </form>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      feedback("tick");
                      setShowCreate(true);
                    }}
                    className={ROW}
                  >
                    <Add
                      aria-hidden
                      strokeWidth={ICON_STROKE}
                      className="size-5 shrink-0 text-act-ink"
                    />
                    <span className="t-body text-ink">New {kind} list</span>
                  </button>
                )}

                <div className="mt-2 border-edge border-t pt-2">
                  <Link
                    href="/tier-lists"
                    underline="none"
                    onClick={() => {
                      feedback("tick");
                      onClose();
                    }}
                    className={cn(ROW, "text-ink")}
                  >
                    <Lists
                      aria-hidden
                      strokeWidth={ICON_STROKE}
                      className="size-5 shrink-0 text-act-ink"
                    />
                    <span className="t-body flex-1">All lists</span>
                    <ChevronRight
                      aria-hidden
                      strokeWidth={ICON_STROKE}
                      className="size-5 shrink-0 text-ink-3"
                    />
                  </Link>
                </div>
              </div>
            </>
          )}
        </div>
      </ResponsiveDialog>
    </>
  );
}

/** A failure, said as a toast. */
function fail(message: string) {
  notify(message, { tone: "error" });
}

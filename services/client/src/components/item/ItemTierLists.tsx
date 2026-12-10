"use client";

import { type ReactNode, useEffect, useState } from "react";
import { useMutation, useQuery } from "urql";
import { ConfirmSheet } from "@/components/app/ConfirmSheet";
import { notify } from "@/components/app/notify";
import { BandSheet } from "@/components/app/parts/BandSheet";
import { BAND_FILL, type Band, bandName } from "@/components/app/parts/Rank";
import { useNavigate } from "@/components/app/useNavigate";
import {
  planBandChange,
  planRemove,
} from "@/components/map/places/place-entry-edit";
import { useTierListActions } from "@/components/tier-list/actions";
import { bandMapOf, rankOf } from "@/components/tier-list/adapter";
import { ListRanksQuery } from "@/components/tier-list/lists/queries";
import { UnratedBandSheet } from "@/components/tier-list/UnratedBandSheet";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { BandPopover } from "./BandPopover";
import { useRefreshAfterWrite } from "./parts/pane-refresh";

export type ItemTierListEntry = {
  id: string;
  band: number;
  tier_list: { id: string; name: string } | null;
};

/**
 * The tier-band ramp (design §3.1): claret → brass for 5 … 1, Unrated on
 * `surface-3`. The band word is always printed beside the hue, in the ink
 * that reads on that fill at 4.5:1 — parchment (`ink-1`) on the dark bands,
 * the page's near-black (`background`) on the two light ones, where
 * parchment is only 3.1 and 3.6:1 (`item-tier-bands.test.ts`). Written out
 * in full so Tailwind sees every class.
 */
export const BAND_INK = {
  5: "onBand",
  4: "onBand",
  3: "onBand",
  2: "onBand",
  1: "onBand",
} as const satisfies Record<1 | 2 | 3 | 4 | 5, "onBand">;

export const BAND_CLASS: Record<number, string> = {
  5: "bg-band-5 text-on-band",
  4: "bg-band-4 text-on-band",
  3: "bg-band-3 text-on-band",
  2: "bg-band-2 text-on-band",
  1: "bg-band-1 text-on-band",
  0: "bg-raised text-ink-2",
};

/**
 * The viewer's own lists (CC-3: "Your rank" is yours, never a friend's or a
 * public list that happens to rank it), with each list's size for O-2's
 * "of 113". `Item.tierListEntries` is every list the viewer may *see*, so
 * this read is what tells the page which of them are the viewer's.
 */
export const MyRankListsQuery = graphql(
  `
  query MyRankLists {
    me {
      id
    }
    myTierLists(first: 100, section: MINE) {
      __typename
      ... on TierListConnection {
        edges {
          node {
            __typename
            id
            createdById
            itemCount
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/**
 * H5-187 (H5C-be-read-1): Your rank's removal, with the `seq` of the edit it
 * made, so the toast's Undo names this removal without reading the list's
 * history after it (where a concurrent edit could have landed on top).
 */
export const RemoveRankMutation = graphql(
  `
    mutation RemoveRank($tierListId: ID!, $id: ID!) {
      removeTierListItem(tierListId: $tierListId, tierListItemId: $id) {
        __typename
        ... on RemovedTierListItem {
          id
          seq
        }
        ...ActorErrorFields
      }
    }
  `,
  [ActorErrorFieldsFragment],
);

/** One of the viewer's lists: who made it and how many it ranks. */
export type OwnList = { id: string; createdById: string; itemCount: number };

/**
 * O-2: the entry "Your rank" reports — the list you came from when it is one
 * of yours, otherwise your biggest list that ranks it. Only entries on lists
 * `viewerId` made are candidates, so a friend's list is never "your rank" and
 * never offered a band change. Null: none of the entries is yours (or the
 * viewer is not known yet).
 */
export function rankEntryOf<T extends ItemTierListEntry>(
  entries: readonly T[],
  lists: readonly OwnList[],
  viewerId: string | null,
  fromListId?: string | null,
): {
  entry: T & { tier_list: { id: string; name: string } };
  total: number;
} | null {
  if (viewerId === null) return null;
  const size = new Map<string, number>();
  for (const list of lists) {
    if (list.createdById === viewerId) size.set(list.id, list.itemCount);
  }
  let best: {
    entry: T & { tier_list: { id: string; name: string } };
    total: number;
  } | null = null;
  for (const entry of entries) {
    const list = entry.tier_list;
    if (list === null) continue;
    const total = size.get(list.id);
    if (total === undefined) continue;
    const candidate = { entry: { ...entry, tier_list: list }, total };
    if (fromListId != null && list.id === fromListId) return candidate;
    if (best === null || total > best.total) best = candidate;
  }
  return best;
}

/**
 * H5-47 / F-124: the list a list's link opened this page from — `?list=`,
 * the param the map and place pages already read — or null.
 */
export const listFromSearch = (search: string): string | null => {
  const id = new URLSearchParams(search).get("list")?.trim() ?? "";
  return id === "" ? null : id;
};

/**
 * The list the viewer came from: the caller's, when it passed one; else the
 * URL's `?list=`, read after mount (the rank row waits on the viewer then
 * anyway, so the static render and hydration agree).
 */
function useFromListId(given: string | null | undefined): string | null {
  const [fromUrl, setFromUrl] = useState<string | null>(null);
  useEffect(() => {
    if (given === undefined) setFromUrl(listFromSearch(window.location.search));
  }, [given]);
  return given === undefined ? fromUrl : given;
}

const asBand = (band: number): Band | null =>
  band >= 1 && band <= 5 ? (band as Band) : null;

/**
 * ITM-54 / O-2, Cellars-Pour `page-more` ("Your rank", round 8): one panel,
 * one row — the band-filled `#n` tile (a label, never a target), the band
 * word, and "of 113 · <list>" under it; the row opens the band sheet (change
 * band, or remove from the list). With none of your lists ranking it, "Not
 * ranked" and Add to a list.
 *
 * It reads who you are after mount (`MyRankListsQuery`), so a static render
 * draws "Not ranked" only when no list ranks it at all, and a placeholder
 * row otherwise — never someone else's list as yours.
 */
export function ItemTierLists({
  entries,
  add,
  itemName,
  fromListId,
}: {
  entries: ItemTierListEntry[];
  /** `tierListEntries.totalCount` (no longer drawn: one row, not a list). */
  total?: number | null;
  /** "Add to a list", shown beside "Not ranked" (the item page's). */
  add?: ReactNode;
  /** The band sheet's title and the toast's subject. */
  itemName?: string;
  /**
   * O-2: the list the viewer came from, which leads when it is theirs.
   * Undefined: read from the URL's `?list=` after mount (F-124).
   */
  fromListId?: string | null;
}) {
  const fromList = useFromListId(fromListId);
  const [{ data }] = useQuery({
    query: MyRankListsQuery,
    pause: entries.length === 0,
  });
  const viewerId = data?.me?.id ?? null;
  const lists: OwnList[] =
    data?.myTierLists.__typename === "TierListConnection"
      ? data.myTierLists.edges.map((edge) => edge.node)
      : [];
  const shown = rankEntryOf(entries, lists, viewerId, fromList);
  const settled = entries.length === 0 || data !== undefined;

  return (
    <section
      data-testid="your-rank"
      aria-labelledby="your-rank-label"
      className="flex flex-col gap-2"
    >
      <h2 id="your-rank-label" className="t-quote font-light text-ink">
        Your rank
      </h2>
      <div className="overflow-hidden rounded-lg border border-edge bg-card">
        {shown !== null ? (
          <RankRow
            entry={shown.entry}
            total={shown.total}
            subject={itemName ?? shown.entry.tier_list.name}
          />
        ) : settled ? (
          <div className="flex min-h-16 items-center justify-between gap-3 px-4 py-2.5">
            <span className="t-head text-ink">Not ranked</span>
            {add}
          </div>
        ) : (
          <div aria-busy className="flex min-h-16 items-center gap-3 px-4">
            <span className="sr-only">Loading your rank…</span>
            <span aria-hidden className="size-10 shrink-0 rounded-sm bg-skel" />
            <span aria-hidden className="h-4 w-32 rounded-sm bg-skel" />
          </div>
        )}
      </div>
    </section>
  );
}

function RankRow({
  entry,
  total,
  subject,
}: {
  entry: ItemTierListEntry & { tier_list: { id: string; name: string } };
  total: number;
  subject: string;
}) {
  const [mode, setMode] = useState<"band" | "remove" | null>(null);
  const [removing, setRemoving] = useState(false);
  const refreshAfterWrite = useRefreshAfterWrite();
  const navigate = useNavigate();
  const list = entry.tier_list;
  const [{ data }, reexecute] = useQuery({
    query: ListRanksQuery,
    variables: { id: list.id },
  });
  const { reorderBandAction, undoAction } = useTierListActions();
  const [, removeRank] = useMutation(RemoveRankMutation);
  const desktop = useMediaQuery(breakpointUp("md"));

  const read = unwrapResult(data?.tierList, "TierList");
  const rows = read.ok ? read.data.items.edges.map((edge) => edge.node) : [];
  const rank = read.ok ? rankOf(bandMapOf(rows), entry.id) : null;
  const counts: Partial<Record<Band, number>> = {};
  for (const row of rows) {
    const band = asBand(row.band);
    if (band !== null) counts[band] = (counts[band] ?? 0) + 1;
  }
  const band = asBand(entry.band);
  // The entry, as the write planners take it: the viewer's own (rankEntryOf).
  const own = [entry];

  const choose = async (next: Band) => {
    const plan = planBandChange(own, entry.id, rows, next);
    if (plan === null) return;
    const result = await reorderBandAction(plan.call, plan.tierListId);
    if (!result.success) {
      notify(result.error ?? "Couldn't move it. Try again.", {
        tone: "error",
      });
      return;
    }
    notify(`Moved to ${bandName(next)} · #${plan.rank} · ${subject}`);
    reexecute({ requestPolicy: "network-only" });
    refreshAfterWrite();
  };

  const remove = async () => {
    const plan = planRemove(own, entry.id);
    if (plan === null) return;
    setRemoving(true);
    const response = await removeRank({
      tierListId: plan.tierListId,
      id: plan.id,
    });
    setRemoving(false);
    const result = unwrapResult(
      response.data?.removeTierListItem ?? undefined,
      "RemovedTierListItem",
    );
    if (!result.ok) {
      notify(response.error?.message ?? result.error.message, {
        tone: "error",
      });
      return;
    }
    setMode(null);
    // F-198 (Cellars-Pour `band-removed`): "Removed from Wine shelf · Undo",
    // by the seq the removal itself returned (H5-187).
    const { seq } = result.data;
    notify(`Removed from ${list.name}`, {
      undo: () => void undoRemoval(seq),
      actionAriaLabel: `Undo removing ${subject} from ${list.name}`,
    });
    refreshAfterWrite();
  };

  const undoRemoval = async (seq: number) => {
    const undone = await undoAction(list.id, seq);
    if (!undone.success) {
      notify("Couldn’t undo that removal", {
        tone: "error",
        description: undone.error,
      });
      return;
    }
    reexecute({ requestPolicy: "network-only" });
    refreshAfterWrite();
  };

  const word = band === null ? "Unrated" : bandName(band);
  const label = `Your rank: ${rank === null ? "" : `#${rank} `}on ${list.name}, ${word}. Change band or remove`;
  const sheetOpen = (open: boolean) => setMode(open ? "band" : null);

  const row = (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={desktop ? mode === "band" : undefined}
      aria-label={label}
      data-slot="rank-row"
      onClick={() => {
        feedback("tick");
        setMode(mode === "band" && desktop ? null : "band");
      }}
      className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-act-ink focus-visible:-outline-offset-2 active:bg-raised"
    >
      <span
        aria-hidden
        data-band={band ?? 0}
        className={cn(
          "t-head tabular flex size-10 shrink-0 items-center justify-center rounded-sm",
          band === null
            ? "bg-raised text-ink-2"
            : cn(
                BAND_FILL[band],
                "text-on-band ring-1 ring-band-edge ring-inset",
              ),
        )}
      >
        {rank === null ? "–" : `#${rank}`}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="t-head truncate">{word}</span>
        <span className="t-cap tabular truncate text-ink-2">
          {`of ${total} · ${list.name}`}
        </span>
      </span>
    </button>
  );

  // DSA-95: from `md` the band is a popover under the row (Cellars-desktop
  // `item-band`), and Remove from list acts at once with Undo.
  if (desktop) {
    return (
      <BandPopover
        open={mode === "band"}
        onOpenChange={sheetOpen}
        trigger={row}
        subject={subject}
        listName={list.name}
        band={band}
        counts={counts}
        onChoose={(next) => void choose(next)}
        onExactPosition={() => navigate.push(`/tier-lists/${list.id}`)}
        onRemove={() => void remove()}
      />
    );
  }

  return (
    <>
      {row}
      {band !== null ? (
        <BandSheet
          open={mode === "band"}
          onOpenChange={sheetOpen}
          subject={subject}
          rank={rank ?? 0}
          band={band}
          listName={list.name}
          counts={counts}
          onChoose={(next) => void choose(next)}
          // H5-144: "Exact position…" opens the list (Cellars-Pour doors).
          onExactPosition={() => navigate.push(`/tier-lists/${list.id}`)}
          onRemove={() => setMode("remove")}
        />
      ) : (
        <UnratedBandSheet
          open={mode === "band"}
          onOpenChange={sheetOpen}
          subject={subject}
          rank={rank ?? 0}
          listName={list.name}
          counts={counts}
          onChoose={(next) => void choose(next)}
          onRemove={() => setMode("remove")}
        />
      )}
      <ConfirmSheet
        open={mode === "remove"}
        onOpenChange={(open) => setMode(open ? "remove" : null)}
        title={`Remove from ${list.name}?`}
        description={`${subject} comes off the list, with its place in it.`}
        confirmLabel="Remove"
        onConfirm={() => void remove()}
        pending={removing}
      />
    </>
  );
}

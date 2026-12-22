"use client";

import { ArrowRightToLine } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation, useQuery } from "urql";
import { Add, Close, Lists, Success } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  type FinishedFrom,
  finishedFrom,
  undoFinishInput,
} from "@/components/item/finish-bottle";
import {
  type TierListPick,
  useTierListActions,
} from "@/components/tier-list/actions";
import { tierListOptionsFor } from "@/components/tier-list/adapter";
import type { TierListEntityType } from "@/components/tier-list/constants";
import { bandForScore } from "@/components/tier-list/history";
import { useAllMyTierLists } from "@/components/tier-list/useAllMyTierLists";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import {
  CellarItemRowFragment,
  EmptyCellarItemMutation,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import {
  type ResultOf,
  readFragment,
  type VariablesOf,
} from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { NewCellarSheet } from "../CellarForm";
import { CellarCardFragment, GetCellarsQuery } from "../fragments";
import { formatCount } from "./model";

/**
 * The shelf's bulk bar (Cellars-desktop `select`, DSA-81): it takes the
 * filter bar's place while selecting. "N selected", Move to… (your other
 * cellars with their counts, then New cellar…), Finish, Add to a list…
 * (F-71; board order, F-212); Select all and Clear at the end. Move and Finish are client loops over the selection
 * (L30), one bottle at a time however many are ticked (CELLAR-5), and each
 * answers with a toast whose Undo puts back what changed.
 */
export function SelectBar({
  cellarId,
  canEdit,
  picked,
  all,
  onSelectAll,
  onClear,
}: {
  cellarId: string;
  canEdit: boolean;
  /** The ticked tiles, in shelf order. */
  picked: readonly BulkTile[];
  /**
   * Every tile on show. "Select all N" and "N selected" count their
   * bottles, a xN tile's N (F-259: tiles undercounted a shelf with a x2).
   */
  all: readonly BulkTile[];
  onSelectAll: () => void;
  onClear: () => void;
}) {
  const refresh = useBackgroundRefresh();
  const [, update] = useMutation(UpdateCellarItemMutation);
  const [, empty] = useMutation(EmptyCellarItemMutation);
  const [busy, setBusy] = useState(false);
  const [cellars] = useQuery({
    query: GetCellarsQuery,
    variables: { first: 50, section: "MINE" },
    pause: !canEdit,
  });
  const targets = useMemo(() => {
    const list = cellars.data?.myCellars;
    if (list?.__typename !== "CellarConnection") return [];
    return list.edges
      .map((edge) => readFragment(CellarCardFragment, edge.node))
      .filter((cellar) => cellar.id !== cellarId)
      .map((cellar) => ({
        id: cellar.id,
        name: cellar.name,
        count: cellar.itemCounts.total,
      }));
  }, [cellars.data, cellarId]);
  const count = bottleIdsOf(picked).length;
  const total = bottleIdsOf(all).length;
  const none = count === 0 || busy;
  const finishable = unfinishedIdsOf(picked).length;

  // F-70: New cellar… opens the New cellar dialog in place, then moves the
  // selection into the cellar it makes (L22: the URL does not change).
  const [creating, setCreating] = useState(false);

  const move = async (to: MoveTarget) => {
    setBusy(true);
    const result = await moveBottles(update, {
      cellarId,
      canEdit,
      bottles: picked,
      to: to.id,
      targets: targets.some((t) => t.id === to.id) ? targets : [...targets, to],
    });
    setBusy(false);
    if (!result.ok) {
      notify("Couldn't move them", {
        tone: "error",
        description: result.message,
      });
      return;
    }
    onClear();
    refresh();
    const moved = result.moved.length;
    if (moved === 0) {
      notify("Couldn't move them", { tone: "error" });
      return;
    }
    notify(`Moved ${formatCount(moved)} to ${to.name}`, {
      description:
        [
          result.failed.length > 0
            ? `${formatCount(result.failed.length)} couldn't move`
            : null,
          // CELLAR-4: a place in the old cellar means nothing in the new one.
          clearedNote(moved, result.unplaced),
        ]
          .filter((part) => part !== null)
          .join(" · ") || undefined,
      undo: () =>
        void result.undo().then((back) => {
          refresh();
          if (back.failed.length > 0) {
            notify("Couldn't move them all back", { tone: "error" });
          }
        }),
    });
  };

  const finish = async () => {
    feedback("press");
    setBusy(true);
    const result = await finishBottles(
      { empty, update },
      { cellarId, canEdit, bottles: picked },
    );
    setBusy(false);
    if (!result.ok) {
      notify("Couldn't finish them", {
        tone: "error",
        description: result.message,
      });
      return;
    }
    onClear();
    refresh();
    const done = result.moved.length;
    if (done === 0) {
      notify("Couldn't finish them", { tone: "error" });
      return;
    }
    notify(`Finished ${formatCount(done)}`, {
      description:
        [
          result.failed.length > 0
            ? `${formatCount(result.failed.length)} couldn't finish`
            : null,
          count > finishable
            ? `${formatCount(count - finishable)} already finished`
            : null,
        ]
          .filter((part) => part !== null)
          .join(" · ") || undefined,
      undo: () =>
        void result.undo().then((back) => {
          refresh();
          if (back.failed.length > 0) {
            notify("Couldn't put them all back", {
              tone: "error",
              description: `${formatCount(back.failed.length)} still finished`,
            });
          }
        }),
    });
  };

  // F-71: Add to a list — your lists of the selection's kind; each bottle
  // lands in its rating's band, and an unrated one is left out (Social-Lists
  // ruling 2: nothing lands unranked).
  const [listsOpen, setListsOpen] = useState(false);
  const { addItemsToTierListAction, undoAction } = useTierListActions();
  const myLists = useAllMyTierLists({ active: listsOpen, fresh: true });
  const plan = listPicks(picked);
  const listOptions =
    plan.kind === null
      ? []
      : tierListOptionsFor(myLists.lists, [], myLists.viewerId, plan.kind);

  const addToList = async (list: { id: string; name: string }) => {
    if (plan.picks.length === 0) {
      notify("Rate them first", {
        tone: "error",
        description: "A list ranks what you have rated",
      });
      return;
    }
    feedback("press");
    setBusy(true);
    const result = await addItemsToTierListAction(list.id, plan.picks);
    setBusy(false);
    if (!result.success) {
      notify("Couldn't add them", {
        tone: "error",
        description: result.error,
      });
      return;
    }
    onClear();
    const left = [
      result.skipped > 0
        ? `${formatCount(result.skipped)} already there`
        : null,
      plan.unrated > 0 ? `${formatCount(plan.unrated)} not rated` : null,
    ].filter((part): part is string => part !== null);
    const seq = result.editSeq;
    notify(`Added ${formatCount(result.added)} to ${list.name}`, {
      description: left.length > 0 ? left.join(" · ") : undefined,
      undo:
        seq === null
          ? undefined
          : () =>
              void undoAction(list.id, seq).then((undone) => {
                if (!undone.success) {
                  notify("Couldn't undo that", { tone: "error" });
                }
              }),
    });
  };

  return (
    <div
      role="toolbar"
      aria-label={`${formatCount(count)} selected`}
      data-slot="cellar-select-bar"
      className="flex min-h-13 items-center gap-2 rounded-md bg-card px-3 py-1"
    >
      <span
        aria-live="polite"
        className="t-head tabular shrink-0 border-edge border-r pr-3 text-ink"
      >
        {formatCount(count)} selected
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={none}>
          <Button variant="outline" data-slot="cellar-select-move">
            <ArrowRightToLine aria-hidden />
            Move to…
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-70">
          <DropdownMenuLabel className="t-cap text-ink-2">
            Move {formatCount(count)} to
          </DropdownMenuLabel>
          {targets.map((target) => (
            <DropdownMenuItem
              key={target.id}
              onSelect={() => void move(target)}
              className="flex min-h-11 justify-between gap-3"
            >
              <span className="truncate">{target.name}</span>
              <span className="t-cap tabular text-ink-2">
                {formatCount(target.count)}
              </span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => setCreating(true)}
            className="min-h-11"
            data-slot="cellar-select-new-cellar"
          >
            <Add aria-hidden />
            New cellar…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* F-212 (V2-fid-19): Move to, Finish, Add to a list, as the board. */}
      <Button
        variant="outline"
        disabled={none || finishable === 0}
        onClick={() => void finish()}
        data-slot="cellar-select-finish"
      >
        <Success aria-hidden />
        Finish
      </Button>
      <DropdownMenu open={listsOpen} onOpenChange={setListsOpen}>
        <DropdownMenuTrigger asChild disabled={none}>
          <Button variant="outline" data-slot="cellar-select-list">
            <Lists aria-hidden />
            Add to a list…
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-70">
          <DropdownMenuLabel className="t-cap text-ink-2">
            {plan.kind === null
              ? "Pick one kind to add to a list"
              : `Add ${formatCount(plan.picks.length)} to`}
          </DropdownMenuLabel>
          {plan.kind !== null &&
            myLists.loading &&
            listOptions.length === 0 && (
              <DropdownMenuItem disabled className="min-h-11">
                Loading your lists…
              </DropdownMenuItem>
            )}
          {plan.kind !== null &&
            !myLists.loading &&
            listOptions.length === 0 && (
              <DropdownMenuItem disabled className="min-h-11">
                No lists of this kind yet
              </DropdownMenuItem>
            )}
          {listOptions.map((list) => (
            <DropdownMenuItem
              key={list.id}
              onSelect={() => void addToList(list)}
              className="min-h-11"
              data-slot="cellar-select-list-target"
            >
              <span className="truncate">{list.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="flex-1" />
      <Button
        variant="outline"
        onClick={() => {
          feedback("tick");
          onSelectAll();
        }}
        data-slot="cellar-select-all"
        className="tabular"
      >
        Select all {formatCount(total)}
      </Button>
      <Button
        variant="outline"
        onClick={() => {
          feedback("tick");
          onClear();
        }}
        data-slot="cellar-select-clear"
      >
        <Close aria-hidden />
        Clear
      </Button>
      <NewCellarSheet
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          setCreating(false);
          void move({ id, name: "your new cellar" });
        }}
      />
    </div>
  );
}

/** What a move says about the locations it cleared; null when it had none. */
export const clearedNote = (moved: number, cleared: number): string | null =>
  cleared === 0
    ? null
    : moved === 1
      ? "Its location is cleared, Undo restores it"
      : cleared === 1
        ? "One location is cleared, Undo restores it"
        : `${formatCount(cleared)} locations are cleared, Undo restores them`;

type Exec<TDoc> = (
  variables: VariablesOf<TDoc>,
) => Promise<{ data?: ResultOf<TDoc> | null; error?: unknown }>;

export type BulkTile = {
  key: string;
  name: string;
  bottleIds?: readonly string[];
  /**
   * Each bottle's location, which a move clears and its Undo restores, and
   * whether it is finished already, which Finish leaves alone.
   */
  bottles?: readonly {
    id: string;
    location: string | null;
    finished?: boolean;
  }[];
  /** For Add to a list: the catalog item, its kind and your rating. */
  itemId?: string;
  type?: ApiItemType;
  rating?: number | null;
};

/**
 * Every bottle the tiles stand for, a ×N tile's N (F-69): what Move and
 * Finish write, and what the Move head counts (F-210).
 */
export function bottleIdsOf(tiles: readonly BulkTile[]): string[] {
  return tiles.flatMap((tile) => tile.bottleIds ?? [tile.key]);
}

/**
 * The bottles Finish acts on. The server answers an already finished one as a
 * success, and Undo would then put it back in the cellar and drop its date.
 */
export function unfinishedIdsOf(tiles: readonly BulkTile[]): string[] {
  const finished = new Set(
    tiles.flatMap((tile) =>
      (tile.bottles ?? []).flatMap((b) => (b.finished === true ? [b.id] : [])),
    ),
  );
  return bottleIdsOf(tiles).filter((id) => !finished.has(id));
}

/**
 * F-71: what Add to a list sends for a selection. A list ranks one kind, so
 * a mixed selection has no `kind`; each rated item lands in its rating's
 * band, once however many bottles stand for it; an unrated one is counted
 * and left out (Social-Lists ruling 2).
 */
export function listPicks(bottles: readonly BulkTile[]): {
  kind: TierListEntityType | null;
  picks: TierListPick[];
  unrated: number;
} {
  const kinds = new Set(bottles.map((b) => b.type));
  const only = kinds.size === 1 ? Array.from(kinds)[0] : undefined;
  const kind =
    only === undefined ? null : (only.toLowerCase() as TierListEntityType);
  if (kind === null) return { kind, picks: [], unrated: 0 };
  const seen = new Set<string>();
  const picks: TierListPick[] = [];
  let unrated = 0;
  for (const bottle of bottles) {
    const id = bottle.itemId;
    if (id === undefined || seen.has(id)) continue;
    seen.add(id);
    const rating = bottle.rating ?? null;
    if (rating === null) {
      unrated += 1;
      continue;
    }
    picks.push({ id, entityType: kind, band: bandForScore(rating) });
  }
  return { kind, picks, unrated };
}
export type MoveTarget = { id: string; name: string };
type Refused = { ok: false; message: string };
export type BulkResult =
  | Refused
  | {
      ok: true;
      moved: string[];
      failed: string[];
      undo: () => Promise<{ moved: string[]; failed: string[] }>;
    };

const refused = (message: string): Refused => ({ ok: false, message });

/** What every bulk write refuses before it sends anything. */
const guard = (canEdit: boolean, ids: readonly string[]): Refused | null => {
  if (!canEdit) return refused("Only the cellar's owners can change it");
  if (ids.length === 0) return refused("Nothing is selected");
  return null;
};

const loop = async (
  ids: readonly string[],
  send: (id: string) => Promise<boolean>,
): Promise<{ moved: string[]; failed: string[] }> => {
  const moved: string[] = [];
  const failed: string[] = [];
  for (const id of ids) {
    if (await send(id).catch(() => false)) moved.push(id);
    else failed.push(id);
  }
  return { moved, failed };
};

export async function moveBottles(
  update: Exec<typeof UpdateCellarItemMutation>,
  {
    cellarId,
    canEdit,
    bottles,
    to,
    targets,
  }: {
    cellarId: string;
    canEdit: boolean;
    bottles: readonly BulkTile[];
    to: string;
    targets: readonly MoveTarget[];
  },
): Promise<
  Refused | (Extract<BulkResult, { ok: true }> & { unplaced: number })
> {
  const ids = bottleIdsOf(bottles);
  const refusal = guard(canEdit, ids);
  if (refusal !== null) return refusal;
  if (to === cellarId) return refused("They are already here");
  if (!targets.some((target) => target.id === to && to !== cellarId)) {
    return refused("You can only move them to one of your cellars");
  }
  const places = new Map(
    bottles.flatMap((tile) =>
      (tile.bottles ?? []).flatMap((b) =>
        b.location === null ? [] : [[b.id, b.location] as const],
      ),
    ),
  );
  const send = async (
    from: string,
    id: string,
    input: { cellarId: string; location?: string },
  ) => {
    const response = await update({ cellarId: from, cellarItemId: id, input });
    return (
      response.error === undefined &&
      unwrapResult(response.data?.updateCellarItem, "CellarItem").ok
    );
  };
  const { moved, failed } = await loop(ids, (id) =>
    send(cellarId, id, { cellarId: to }),
  );
  return {
    ok: true,
    moved,
    failed,
    unplaced: moved.filter((id) => places.has(id)).length,
    // CELLAR-4: one write puts it back in the cellar and in its place.
    undo: () =>
      loop(moved, (id) => {
        const location = places.get(id);
        return send(to, id, {
          cellarId,
          ...(location === undefined ? {} : { location }),
        });
      }),
  };
}

export async function finishBottles(
  deps: {
    empty: Exec<typeof EmptyCellarItemMutation>;
    update: Exec<typeof UpdateCellarItemMutation>;
  },
  {
    cellarId,
    canEdit,
    bottles,
  }: { cellarId: string; canEdit: boolean; bottles: readonly BulkTile[] },
): Promise<BulkResult> {
  // F-69: every bottle a ×N tile stands for, as Move moves them all.
  const refusal = guard(canEdit, bottleIdsOf(bottles));
  if (refusal !== null) return refusal;
  const ids = unfinishedIdsOf(bottles);
  if (ids.length === 0) return refused("They are already finished");
  // F-67: a sealed bottle is stamped opened as it is finished (the server
  // sets `openAt` to the same instant as `emptyAt`), so Undo clears that
  // `openAt` again; the server restores the level it was finished at, and
  // Undo names a 0 (R-255).
  const from = new Map<string, FinishedFrom>();
  const { moved, failed } = await loop(ids, async (id) => {
    const response = await deps.empty({ cellarId, cellarItemId: id });
    const result = unwrapResult(response.data?.emptyCellarItem, "CellarItem");
    if (response.error !== undefined || !result.ok) return false;
    from.set(
      id,
      finishedFrom(
        readFragment(CellarItemRowFragment, result.data),
        result.data.levelBeforeEmpty,
      ),
    );
    return true;
  });
  return {
    ok: true,
    moved,
    failed,
    undo: () =>
      loop(moved, async (id) => {
        const response = await deps.update({
          cellarId,
          cellarItemId: id,
          input: undoFinishInput(from.get(id) ?? { sealed: false }),
        });
        return (
          response.error === undefined &&
          unwrapResult(response.data?.updateCellarItem, "CellarItem").ok
        );
      }),
  };
}

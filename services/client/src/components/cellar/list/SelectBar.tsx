"use client";

import { ArrowRightToLine } from "lucide-react";
import { useMemo, useState } from "react";
import { useMutation, useQuery } from "urql";
import { Add, Close, Success } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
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
 * cellars with their counts, then New cellar…), Finish; Select all and
 * Clear at the end. Move and Finish are client loops over the selection
 * (L30), at most {@link MAX_BULK} bottles, and each answers with a toast
 * whose Undo puts back what changed.
 */
export function SelectBar({
  cellarId,
  canEdit,
  picked,
  total,
  onSelectAll,
  onClear,
}: {
  cellarId: string;
  canEdit: boolean;
  /** The ticked tiles, in shelf order. */
  picked: readonly BulkTile[];
  /** Tiles on show: "Select all N". */
  total: number;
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
  const count = picked.length;
  const none = count === 0 || busy;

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
        result.failed.length > 0
          ? `${formatCount(result.failed.length)} couldn't move`
          : undefined,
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
        result.failed.length > 0
          ? `${formatCount(result.failed.length)} couldn't finish`
          : undefined,
      undo: () =>
        void result.undo().then(() => {
          refresh();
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
      <Button
        variant="outline"
        disabled={none}
        onClick={() => void finish()}
        data-slot="cellar-select-finish"
      >
        <Success aria-hidden />
        Finish
      </Button>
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

export const MAX_BULK = 100;

type Exec<TDoc> = (
  variables: VariablesOf<TDoc>,
) => Promise<{ data?: ResultOf<TDoc> | null; error?: unknown }>;

export type BulkTile = {
  key: string;
  name: string;
  bottleIds?: readonly string[];
};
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
  if (ids.length > MAX_BULK) {
    return refused(`At most ${MAX_BULK} bottles at a time`);
  }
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
): Promise<BulkResult> {
  const ids = bottles.flatMap((b) => b.bottleIds ?? [b.key]);
  const refusal = guard(canEdit, ids);
  if (refusal !== null) return refusal;
  if (to === cellarId) return refused("They are already here");
  if (!targets.some((target) => target.id === to && to !== cellarId)) {
    return refused("You can only move them to one of your cellars");
  }
  const send = (from: string, into: string) => async (id: string) => {
    const response = await update({
      cellarId: from,
      cellarItemId: id,
      input: { cellarId: into },
    });
    return (
      response.error === undefined &&
      unwrapResult(response.data?.updateCellarItem, "CellarItem").ok
    );
  };
  const { moved, failed } = await loop(ids, send(cellarId, to));
  return {
    ok: true,
    moved,
    failed,
    undo: () => loop(moved, send(to, cellarId)),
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
  const ids = bottles.flatMap((b) => b.bottleIds ?? [b.key]);
  const refusal = guard(canEdit, ids);
  if (refusal !== null) return refusal;
  // F-67: a sealed bottle is stamped opened as it is finished (the server
  // sets `openAt` to the same instant as `emptyAt`), so Undo clears that
  // `openAt` again; the server restores the level it was finished at.
  const sealed = new Set<string>();
  const { moved, failed } = await loop(ids, async (id) => {
    const response = await deps.empty({ cellarId, cellarItemId: id });
    const result = unwrapResult(response.data?.emptyCellarItem, "CellarItem");
    if (response.error !== undefined || !result.ok) return false;
    const { openAt, emptyAt } = readFragment(
      CellarItemRowFragment,
      result.data,
    );
    if (openAt !== undefined && openAt !== null && openAt === emptyAt) {
      sealed.add(id);
    }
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
          input: sealed.has(id)
            ? { emptyAt: null, openAt: null }
            : { emptyAt: null },
        });
        return (
          response.error === undefined &&
          unwrapResult(response.data?.updateCellarItem, "CellarItem").ok
        );
      }),
  };
}

"use client";

import { ArrowRightToLine } from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { useQuery } from "urql";
import { Add, Lists, Star, Success, Undo } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { AnchoredSheet } from "@/components/app/overlays/AnchoredSheet";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { itemTypeTokens } from "@/components/app/TypeChip";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { tierListOptionsFor } from "@/components/tier-list/adapter";
import {
  defaultListName,
  TierListForm,
} from "@/components/tier-list/TierListForm";
import { useAllMyTierLists } from "@/components/tier-list/useAllMyTierLists";
import { Button } from "@/components/ui/button";
import { readFragment } from "@/lib/api/graphql";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { NewCellarSheet, openAfterClose } from "../CellarForm";
import { CellarCardFragment, GetCellarsQuery } from "../fragments";
import { RateSheet } from "./ListTile";
import { formatCount, type ListBottle } from "./model";
import { type KindPicks, listPicks, type Pick } from "./picks";
import type { ListTo } from "./useListAdd";
import type { MoveTarget, SelectAction } from "./useSelectActs";

/** A row of either sheet: its name, what it says beside it, its count. */
function ChoiceRow({
  slot,
  name,
  note,
  count,
  icon,
  onClick,
}: {
  slot: string;
  name: string;
  note?: string | null;
  count?: number;
  icon?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-slot={slot}
      onClick={onClick}
      className="t-body flex min-h-12 w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised [@media(hover:hover)]:hover:bg-raised"
    >
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="wrap-break-word">{name}</span>
        {note != null && <span className="t-cap text-ink-2">{note}</span>}
      </span>
      {count !== undefined && (
        <span className="t-cap tabular shrink-0 text-ink-2">
          {formatCount(count)}
        </span>
      )}
    </button>
  );
}

const Said = ({ children }: { children: ReactNode }) => (
  <p className="t-cap m-0 px-2 py-3 text-ink-2">{children}</p>
);

/** "Move to" (`move-to`): your cellars, then a new one. A tap writes. */
function MoveChoices({
  picked,
  onMove,
  onNew,
}: {
  picked: readonly Pick[];
  onMove: (to: MoveTarget) => void;
  onNew: () => void;
}) {
  const [{ data, fetching, error }] = useQuery({
    query: GetCellarsQuery,
    variables: { first: 50, section: "MINE" },
  });
  const list = data?.myCellars;
  const cellars = useMemo(() => {
    if (list?.__typename !== "CellarConnection") return [];
    const inEach = new Map<string, number>();
    for (const { cellarId } of picked) {
      if (cellarId !== null)
        inEach.set(cellarId, (inEach.get(cellarId) ?? 0) + 1);
    }
    return list.edges
      .map((edge) => readFragment(CellarCardFragment, edge.node))
      .map((cellar) => ({
        id: cellar.id,
        name: cellar.name,
        count: cellar.itemCounts.total,
        there: inEach.get(cellar.id) ?? 0,
      }))
      .filter((cellar) => cellar.there < picked.length);
  }, [list, picked]);
  return (
    <div data-slot="cellar-select-move-sheet" className="flex flex-col pb-2">
      {cellars.map((cellar) => (
        <ChoiceRow
          key={cellar.id}
          slot="cellar-select-target"
          name={cellar.name}
          note={
            cellar.there > 0
              ? `${formatCount(cellar.there)} already there`
              : null
          }
          count={cellar.count}
          onClick={() => onMove({ id: cellar.id, name: cellar.name })}
        />
      ))}
      {data === undefined && fetching && <Said>Loading your cellars…</Said>}
      {!fetching &&
        (error !== undefined || list?.__typename !== "CellarConnection") && (
          <Said>Couldn’t load your cellars. Close this and try again.</Said>
        )}
      <ChoiceRow
        slot="cellar-select-new-cellar"
        name="New cellar"
        icon={<Add aria-hidden className="size-5 shrink-0" />}
        onClick={onNew}
      />
    </div>
  );
}

/** "Wine · 2 go in, 1 isn’t rated". */
const kindWords = ({ kind, picks, unrated }: KindPicks): string => {
  const goes =
    picks.length > 0
      ? `${formatCount(picks.length)} ${picks.length === 1 ? "goes" : "go"} in`
      : null;
  const not =
    unrated > 0
      ? `${formatCount(unrated)} ${unrated === 1 ? "isn’t" : "aren’t"} rated`
      : null;
  return `${itemTypeTokens[kind.toUpperCase() as ApiItemType].label} · ${[goes, not].filter(Boolean).join(", ")}`;
};

/** The first of these the page has a tile of: it can be rated from here. */
const firstOnShelf = (
  picks: readonly Pick[],
  shelf: readonly ListBottle[],
): ListBottle | undefined => {
  for (const { itemId } of picks) {
    const bottle = shelf.find((b) => b.itemId === itemId);
    if (bottle !== undefined) return bottle;
  }
  return undefined;
};

/** "Add to list" (`to-list`): your lists under each ticked kind. */
function ListChoices({
  picked,
  shelf,
  onAdd,
  onRate,
  onNew,
}: {
  picked: readonly Pick[];
  shelf: readonly ListBottle[];
  onAdd: (list: ListTo, kind: KindPicks) => void;
  /** With nothing of the kind rated: rates one of them (R-615). */
  onRate: (bottle: ListBottle) => void;
  /** Makes one for them (YB-12), under those there are (R-626). */
  onNew: (kind: KindPicks) => void;
}) {
  const mine = useAllMyTierLists({ active: true, fresh: true });
  const counts = new Map(mine.lists.map((list) => [list.id, list.itemCount]));
  return (
    <div
      data-slot="cellar-select-list-sheet"
      className="flex flex-col gap-3 pb-2"
    >
      {listPicks(picked).map((kind) => {
        const lists = tierListOptionsFor(
          mine.lists,
          [],
          mine.viewerId,
          kind.kind,
        );
        const toRate =
          kind.picks.length > 0
            ? undefined
            : firstOnShelf(
                picked.filter((p) => p.type.toLowerCase() === kind.kind),
                shelf,
              );
        const newList = (
          <ChoiceRow
            slot="cellar-select-new-list"
            name="New list"
            icon={<Add aria-hidden className="size-5 shrink-0" />}
            onClick={() => onNew(kind)}
          />
        );
        return (
          <section key={kind.kind} aria-label={kindWords(kind)}>
            <h3 className="t-cap tabular m-0 px-2 py-1 text-ink-2">
              {kindWords(kind)}
            </h3>
            {kind.picks.length === 0 ? (
              <>
                <Said>A list ranks what you have rated.</Said>
                {toRate !== undefined && (
                  <ChoiceRow
                    slot="cellar-select-rate"
                    name={`Rate ${toRate.name}`}
                    icon={<Star aria-hidden className="size-5 shrink-0" />}
                    onClick={() => onRate(toRate)}
                  />
                )}
              </>
            ) : lists.length > 0 ? (
              <>
                {lists.map((list) => (
                  <ChoiceRow
                    key={list.id}
                    slot="cellar-select-list-target"
                    name={list.name}
                    count={counts.get(list.id) ?? undefined}
                    onClick={() => onAdd(list, kind)}
                  />
                ))}
                {newList}
              </>
            ) : mine.error !== null || mine.loading ? (
              <Said>
                {mine.error !== null
                  ? "Couldn’t load your lists. Close this and try again."
                  : "Loading your lists…"}
              </Said>
            ) : (
              newList
            )}
          </section>
        );
      })}
    </div>
  );
}

/** The list made from Add to list: the bottles go on it as it is made. */
function NewListFor({
  kind,
  onClose,
  onMade,
}: {
  /** Null while it is closed. */
  kind: KindPicks | null;
  onClose: () => void;
  onMade: (list: ListTo & { kind: string }) => void;
}) {
  const typed = useRef<{
    name: string;
    description: string;
    privacy: string;
    list_type: string;
  } | null>(null);
  return (
    <ResponsiveDialog
      open={kind !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="New list"
      className="md:max-w-[560px]"
    >
      {kind !== null && (
        <TierListForm
          defaults={{
            name: "",
            description: "",
            privacy: "PRIVATE",
            list_type: kind.kind,
          }}
          onValuesChange={(values) => {
            typed.current = values;
          }}
          onCancel={onClose}
          onSubmitted={(id) => {
            const of = typed.current?.list_type ?? kind.kind;
            const name = typed.current?.name.trim() || defaultListName(of);
            const made = {
              description: typed.current?.description.trim() ?? "",
              privacy: typed.current?.privacy ?? "PRIVATE",
            };
            typed.current = null;
            onMade({ id, name, made, kind: of });
          }}
        />
      )}
    </ResponsiveDialog>
  );
}

/**
 * What the ticked bottles can do, on the phone's bar and the desk's
 * (Select-phone `some`, A392): Move, Add to list, then after a wider gap
 * Finish; the Finished diary puts back instead. Each number is what the tap
 * writes, and each tap writes at once.
 */
export function SelectActions({
  picked,
  finishedView,
  disabled,
  tooMany,
  phone = false,
  shelf,
  onRun,
  onAdd,
}: {
  picked: readonly Pick[];
  finishedView: boolean;
  /** An act is under way, or there is no connection. */
  disabled: boolean;
  /** More are ticked than one act takes. */
  tooMany: boolean;
  /** The buttons share the bar's width. */
  phone?: boolean;
  /** The page's tiles, as they are rated now. */
  shelf: readonly ListBottle[];
  onRun: (
    action: SelectAction,
    picks: readonly Pick[],
    to?: MoveTarget,
  ) => void;
  onAdd: (list: ListTo, kind: KindPicks) => void;
}) {
  const [moving, setMoving] = useState(false);
  const [listing, setListing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [rating, setRating] = useState(false);
  const [toRate, setToRate] = useState<ListBottle | null>(null);
  const [listFor, setListFor] = useState<KindPicks | null>(null);
  const finished = picked.filter((p) => p.finished);
  const unfinished = picked.filter((p) => !p.finished);
  const off = disabled || picked.length === 0;
  const look = cn(
    "tabular",
    phone && "h-auto min-h-11 min-w-0 flex-1 whitespace-normal px-1.5 py-1",
  );
  const count = (n: number) => (n > 0 ? ` ${formatCount(n)}` : "");
  return (
    <>
      {!finishedView && (
        <AnchoredSheet
          open={moving}
          onOpenChange={setMoving}
          title="Move to"
          trigger={
            <Button
              variant="outline"
              disabled={off || tooMany}
              data-slot="cellar-select-move"
              className={look}
            >
              {!phone && <ArrowRightToLine aria-hidden />}
              Move{count(picked.length)}
            </Button>
          }
        >
          <MoveChoices
            picked={picked}
            onMove={(to) => {
              feedback("press");
              setMoving(false);
              onRun("MOVE", picked, to);
            }}
            onNew={() => {
              feedback("tick");
              openAfterClose(
                () => setMoving(false),
                () => setCreating(true),
              );
            }}
          />
        </AnchoredSheet>
      )}
      {finishedView && (
        <Button
          variant="outline"
          disabled={off || tooMany || finished.length === 0}
          data-slot="cellar-select-put-back"
          className={look}
          onClick={() => {
            feedback("primary");
            onRun("PUT_BACK", finished);
          }}
        >
          {!phone && <Undo aria-hidden />}
          Put back{count(finished.length)}
        </Button>
      )}
      <AnchoredSheet
        open={listing}
        onOpenChange={setListing}
        title="Add to list"
        trigger={
          <Button
            variant="outline"
            disabled={off}
            data-slot="cellar-select-list"
            className={look}
          >
            {!phone && <Lists aria-hidden />}
            Add to list
          </Button>
        }
      >
        {listing && (
          <ListChoices
            picked={picked}
            shelf={shelf}
            onRate={(bottle) => {
              feedback("tick");
              openAfterClose(
                () => setListing(false),
                () => {
                  setToRate(bottle);
                  setRating(true);
                },
              );
            }}
            onAdd={(list, kind) => {
              feedback("press");
              setListing(false);
              onAdd(list, kind);
            }}
            onNew={(kind) => {
              feedback("tick");
              openAfterClose(
                () => setListing(false),
                () => setListFor(kind),
              );
            }}
          />
        )}
      </AnchoredSheet>
      {!finishedView && (
        <Button
          variant="outline"
          disabled={off || tooMany || unfinished.length === 0}
          data-slot="cellar-select-finish"
          // Apart from the two that lose nothing.
          className={cn(look, "ml-2")}
          onClick={() => {
            feedback("primary");
            onRun("FINISH", unfinished);
          }}
        >
          {!phone && <Success aria-hidden />}
          Finish{count(unfinished.length)}
        </Button>
      )}
      {toRate !== null && (
        <RateSheet
          bottle={toRate}
          open={rating}
          onOpenChange={setRating}
          // Back to the lists it can go on now.
          onRated={() =>
            openAfterClose(
              () => setRating(false),
              () => setListing(true),
            )
          }
        />
      )}
      <NewListFor
        kind={listFor}
        onClose={() => setListFor(null)}
        onMade={({ kind, ...list }) => {
          setListFor(null);
          const goes = listPicks(picked).find(
            (k) => k.kind === kind && k.picks.length > 0,
          );
          if (goes !== undefined) onAdd(list, goes);
          // Made of another kind than any that is ticked.
          else notify(`${list.name} made`);
        }}
      />
      <NewCellarSheet
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          setCreating(false);
          onRun("MOVE", picked, { id, name: null });
        }}
      />
    </>
  );
}

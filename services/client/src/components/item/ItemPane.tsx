"use client";

import { useCallback, useEffect, useState } from "react";
import { useClient, useQuery } from "urql";
import { IconButton } from "@/components/app/IconButton";
import { ChevronRight, More } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { GlassDisc } from "@/components/app/overlays/GlassDisc";
import { blockNoun } from "@/components/cellar/bottle-state";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { RatePourProvider } from "@/components/pour/rate-pour";
import { Button } from "@/components/ui/button";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { useReread } from "@/hooks/useReread";
import {
  failureFromTransport,
  SIGNED_OUT_MESSAGE,
  signInAgainHref,
} from "@/lib/api/result";
import { cn } from "@/lib/utils";
import { itemPageHref } from "./adapter";
import { ItemPageQuery } from "./fragments";
import { ItemPageView } from "./ItemPageView";
import { heldCount, menuNextUp } from "./item-page-model";
import { ItemMenu } from "./parts/ItemMenu";
import { type ItemPageData, loadItemPageData } from "./parts/load-item-page";
import { PaneRefreshProvider, paneQuery } from "./parts/pane-refresh";
import { useServerAnswer } from "./parts/server-answer";

export type ItemPaneProps = {
  itemId: string;
  itemType: ApiItemType;
  /** The cellar the pane opened from, when it opened from one. */
  cellarId?: string;
  /**
   * H-115: the item's read, when the pane's owner lifted it (so `⋯` in the
   * desktop pane's own glass discs, `ItemPaneMenu`, shares it). Without one
   * the pane reads for itself and draws its own `⋯` row above the body.
   */
  source?: ItemPaneSource;
  /**
   * F-256 (Cellars-desktop `shelf-pane`): the page the pane stands for.
   * Given, the body ends with an "Open the page" row to it, as the shelf's
   * pane draws; search's quick look has its own page link and passes none.
   */
  pageHref?: string;
};

/** What the pane reads: its state, and the re-run a write calls. */
export type ItemPaneSource = {
  state: State;
  refresh: () => void;
  /** H-169: an answer kept from before is on screen: nothing acts on it. */
  waiting?: boolean;
  /** H-173: it has waited long enough to say so. */
  slow?: boolean;
};

type State =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; data: ItemPageData };

const LOADING: State = { phase: "loading" };

/** H-173: a wait longer than this is drawn; a quicker answer never shows it. */
const WAIT_SHOWN_AFTER_MS = 500;

/**
 * The body's controls drawn off, as the kit's own disabled ones are (40%).
 * Opacity only, so nothing moves; one inside another is dimmed once.
 */
const CONTROLS_OFF =
  "[&_:is(button,a,input,textarea,[role=slider]):not(:is(button,a,[role=slider])_*)]:opacity-40";

/**
 * True once `waiting` has lasted; false again at once when it ends. Counted
 * for each `key`: the next bottle's wait is its own (R-366).
 */
function useSlow(waiting: boolean, key: string): boolean {
  const [slow, setSlow] = useState<string | null>(null);
  if (!waiting && slow !== null) setSlow(null);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(key), WAIT_SHOWN_AFTER_MS);
    return () => clearTimeout(timer);
  }, [waiting, key]);
  return waiting && slow === key;
}

/**
 * The item's read for the pane, lifted so a menu beside the pane can use it
 * (H-115). `pause` keeps a pane that was handed a source from reading twice.
 */
export function useItemPaneSource(
  itemId: string,
  itemType: ApiItemType,
  pause = false,
): ItemPaneSource {
  // urql's own hook, so only the answer for the current item lands (the
  // no-to-promise rule). F-156: the lists then read past their first 100
  // through the same client (`paneQuery`; a stale answer is dropped by
  // `live` below), and a write in the pane's sections re-runs this query
  // (`PaneRefreshProvider`), since `router.refresh()` never reaches it.
  const client = useClient();
  const variables = { itemId, type: itemType };
  const [result] = useQuery({
    query: ItemPageQuery,
    variables,
    requestPolicy: "cache-and-network",
    pause,
  });
  // H-169: what is held says whose it is, so the item before this one is
  // never drawn, or written to, as this one.
  const key = `${itemType}:${itemId}`;
  const [held, setHeld] = useState({ key, state: LOADING, answered: false });
  const { state, answered } =
    held.key === key ? held : { state: LOADING, answered: false };
  const reread = useReread(ItemPageQuery, variables);
  const refresh = useCallback(() => void reread(), [reread]);
  // `useQuery` keeps its last answer through a change of item.
  const asked = result.operation?.variables;
  const own =
    asked === undefined || (asked.itemId === itemId && asked.type === itemType);
  const data = own ? result.data : undefined;
  const error = own ? result.error : undefined;
  // Once per showing: has the server answered, or is this the cache's?
  const fresh =
    useServerAnswer(ItemPageQuery, variables, {
      showing: key,
      pause,
      requestPolicy: "cache-and-network",
    }) !== null;

  useEffect(() => {
    const setState = (state: State) => setHeld({ key, state, answered: fresh });
    setHeld((was) =>
      was.key === key ? was : { key, state: LOADING, answered: false },
    );
    if (error !== undefined && data === undefined) {
      setState({
        phase: "error",
        message: failureFromTransport(error).message,
      });
      return;
    }
    if (data === undefined) {
      setState(LOADING);
      return;
    }
    let live = true;
    loadItemPageData(paneQuery(client), itemType, itemId, data).then(
      (loaded) => {
        if (!live) return;
        setState(
          loaded.ok
            ? { phase: "ready", data: loaded.data }
            : {
                phase: "error",
                // XB-3: the refusal reads as server text; nobody's read has
                // no `me`.
                message:
                  data.me === null ? SIGNED_OUT_MESSAGE : loaded.error.message,
              },
        );
      },
      () => {
        if (live) setState({ phase: "error", message: "It didn’t load." });
      },
    );
    return () => {
      live = false;
    };
  }, [client, data, error, fresh, itemId, itemType, key]);

  const waiting = !answered;
  const slow = useSlow(waiting && !pause, key);
  return { state, refresh, waiting, slow };
}

/**
 * The item's body inside the desktop pane (MC-panes, L32): the item page's
 * own sections (`ItemPageView`, `pane`) at pane width — no bar and no bleed,
 * the menu as a plain `⋯` — read in the browser with urql's `useQuery` and
 * the page's own loader (`loadItemPageData`), so the pane and the page never
 * disagree. C1 mounts it in F2a's `DesktopPane`.
 */
export function ItemPane(props: ItemPaneProps) {
  // H-174: the pane stays through Next, so a pour's "Rate it" opens here.
  return (
    <RatePourProvider>
      <PaneContent {...props} />
    </RatePourProvider>
  );
}

function PaneContent({
  itemId,
  itemType,
  cellarId,
  source,
  pageHref,
}: ItemPaneProps) {
  const own = useItemPaneSource(itemId, itemType, source !== undefined);
  const { state, refresh, waiting = false, slow = false } = source ?? own;
  if (state.phase === "ready") {
    return (
      <PaneRefreshProvider value={refresh}>
        <div data-testid="item-pane">
          {source === undefined && (
            // H-136: no menu in the pane's discs, so the pane draws its own.
            <div className="flex justify-end px-4 pt-4">
              <ItemPaneMenu source={own} cellarId={cellarId} plain />
            </div>
          )}
          {/* H-169: an answer kept from before can be read, not acted on. */}
          <div
            inert={waiting}
            aria-busy={waiting || undefined}
            className={cn(slow && CONTROLS_OFF)}
          >
            <ItemPageView
              {...state.data}
              selected={null}
              cellarId={cellarId ?? null}
              parent={
                cellarId === undefined ? "/" : `/cellars/${cellarId}/items`
              }
              pane
              // F-201 (Home-desktop `search`): the pane with no disc chrome is
              // search's quick look, which leads with Check in and Add to a
              // list under the title; the shelf's pane (a `source`) keeps the
              // bottle block's order (Cellars-desktop `shelf-pane`).
              paneLead={source === undefined}
            />
          </div>
          {pageHref !== undefined && (
            <Link
              href={pageHref}
              underline="none"
              data-slot="pane-page-row"
              className="t-body flex min-h-11 items-center justify-between gap-2 px-4 text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
            >
              Open the page
              <ChevronRight aria-hidden className="size-5 text-ink-2" />
            </Link>
          )}
        </div>
      </PaneRefreshProvider>
    );
  }
  return (
    <div
      data-testid="item-pane"
      aria-busy={state.phase === "loading" || undefined}
      className="flex flex-col gap-4 p-4"
    >
      {state.phase === "loading" ? (
        <>
          <span className="aspect-square w-40 animate-pulse rounded-lg bg-skel" />
          <span className="h-7 w-3/4 animate-pulse rounded-md bg-skel" />
          <span className="h-5 w-1/2 animate-pulse rounded-md bg-skel" />
        </>
      ) : state.message === SIGNED_OUT_MESSAGE ? (
        <>
          <p role="alert" className="t-body text-ink">
            {state.message}
          </p>
          <Button
            variant="outline"
            className="self-start"
            // A whole page load: the next person's session starts clean.
            onClick={() => window.location.assign(signInAgainHref())}
          >
            Sign in
          </Button>
        </>
      ) : (
        <>
          <p role="alert" className="t-body text-ink">
            Can’t open this drink · {state.message}
          </p>
          <Link
            href={itemPageHref(itemType, itemId)}
            underline="none"
            className="t-head inline-flex min-h-11 items-center self-start rounded-md border border-edge-2 px-3 text-act-ink"
          >
            Open the full page
          </Link>
        </>
      )}
    </div>
  );
}

/**
 * H-115: the item's `⋯` as a glass disc for `DesktopPane`'s `more` slot,
 * with the item's menu, from the read the pane's owner lifted.
 */
export function ItemPaneMenu({
  source,
  cellarId = null,
  plain = false,
}: {
  source: ItemPaneSource;
  /**
   * H5-40 / F-123: the cellar the pane opened from, so the menu's add opens
   * on it (ITM-14) rather than on the cellar used last.
   */
  cellarId?: string | null;
  /** A plain icon button, for a pane whose chrome has no `more` slot. */
  plain?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { state, refresh, waiting = false, slow = false } = source;
  const data = state.phase === "ready" ? state.data : null;
  // H-169: one item's menu never comes up again on the next.
  if (data === null && open) setOpen(false);
  // R-543: from md a menu at its button, as on the item's page.
  const desktop = useMediaQuery(breakpointUp("md"));
  const popover = desktop && data !== null;
  const Trigger = plain ? IconButton : GlassDisc;
  const trigger = (
    <Trigger
      aria-label="More actions"
      aria-haspopup={desktop ? "menu" : "dialog"}
      disabled={data === null || waiting}
      // H-173: off at once, and drawn so only when the wait is long.
      className={cn(waiting && !slow && "disabled:opacity-100")}
      // The menu's own trigger opens and closes it.
      onClick={popover ? undefined : () => setOpen(true)}
    >
      <More aria-hidden />
    </Trigger>
  );
  return (
    <>
      {!popover && trigger}
      {data !== null && (
        <PaneRefreshProvider value={refresh}>
          <ItemMenu
            trigger={popover ? trigger : undefined}
            keys={false}
            open={open}
            onOpenChange={setOpen}
            itemId={data.item.itemId}
            itemType={data.item.type}
            itemName={data.item.name}
            editHref={data.editHref}
            cellarId={cellarId}
            addableCellars={data.addableCellars}
            held={heldCount(data.bottles)}
            selected={null}
            nextUp={menuNextUp(data.item.type, data.bottles)}
            noun={blockNoun(data.item.type).one}
            myReview={data.item.myReview}
          />
        </PaneRefreshProvider>
      )}
    </>
  );
}

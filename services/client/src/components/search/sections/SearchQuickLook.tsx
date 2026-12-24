"use client";

import {
  lazy,
  type MouseEvent,
  type ReactNode,
  Suspense,
  useEffect,
  useRef,
} from "react";
import { Place } from "@/components/app/icons";
import { DesktopPane } from "@/components/app/overlays/DesktopPane";
import {
  rowFocusTarget,
  useListSelection,
} from "@/components/app/overlays/list-selection";
import { Photo } from "@/components/app/parts/Photo";
import { TypeGlyph } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import { RatePourProvider } from "@/components/pour/rate-pour";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { getNextPlaceholder } from "@/utilities";
import type { LookRow } from "../search-quick-look";

// The pane bodies load when a pane first opens: a phone never needs them.
const ItemPane = lazy(() =>
  import("@/components/item/ItemPane").then((m) => ({ default: m.ItemPane })),
);
const PlacePane = lazy(() =>
  import("@/components/map/places/PlacePane").then((m) => ({
    default: m.PlacePane,
  })),
);

/** The pane's 320 photo: the row's own, or the kit's no-photo plate. */
function PanePhoto({ row }: { row: LookRow }) {
  const image = row.thumb.kind === "image" ? row.thumb : null;
  return (
    <Photo
      url={image?.url}
      fallback={
        <span className="flex size-full items-center justify-center text-glyph">
          {row.look?.kind === "place" ? (
            <Place aria-hidden strokeWidth={1.25} className="size-16" />
          ) : row.look?.kind === "item" ? (
            <TypeGlyph type={row.look.itemType} className="size-16" />
          ) : null}
        </span>
      }
      sizes="440px"
      placeholder={getNextPlaceholder(image?.placeholder)}
      className="object-cover"
    />
  );
}

/**
 * The row of the same drink: a catalog row you added comes back as your
 * bottle's row, and your last bottle's as the catalog row.
 */
const sameDrink = (
  rows: readonly LookRow[],
  gone: LookRow,
): LookRow | undefined => {
  const was = gone.look;
  if (was?.kind !== "item") return undefined;
  return rows.find(
    ({ look }) =>
      look?.kind === "item" &&
      look.itemId === was.itemId &&
      look.itemType === was.itemType,
  );
};

/** Whether a click is a plain one the pane may take over (no new tab). */
const plainClick = (event: MouseEvent) =>
  event.button === 0 &&
  !event.metaKey &&
  !event.ctrlKey &&
  !event.shiftKey &&
  !event.altKey;

const rowKeyOf = (target: EventTarget | null): string | null => {
  if (!(target instanceof Element)) return null;
  // A row's own control (Add friend, Accept) keeps its click.
  if (target.closest("button") !== null) return null;
  return (
    target.closest("[data-search-row]")?.getAttribute("data-search-row") ?? null
  );
};

/**
 * The results' list and preview (Home-desktop `search`, DSA-30; MC-sel):
 * from `md` up the first result arrives selected, and from `lg` shown in the
 * 440 pane beside the one column of results; below `lg` the pane has no
 * room of its own, so it waits to be opened (DESK-23) and the rows shrink. J and K move the selection and the pane
 * follows; Enter opens the pane, or the page when the pane is already on it;
 * O opens the page; Esc closes the pane, then clears the selection
 * (`useListSelection`). A plain click on a drink's or a place's row shows it
 * in the pane, a double-click goes to its page. A row with no pane body (a
 * recipe, a list, a maker) closes the pane when the selection reaches it,
 * and Enter or a click goes to its page. On a phone the rows are plain links.
 */
export function SearchQuickLook({
  search,
  rows,
  children,
}: {
  /** What was searched for: the words, and the kind when one is opened. */
  search: string;
  /** The rows in the order the page shows them (`lookOrder`). */
  rows: readonly LookRow[];
  children: ReactNode;
}) {
  const desktop = useMediaQuery(breakpointUp("md"));
  const roomy = useMediaQuery(breakpointUp("lg"));
  const navigate = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  // Whether the pane was open before this open: J onto a row with no pane
  // closes it, Enter or a click on one goes to its page.
  const paneWasOpen = useRef(false);

  const selection = useListSelection<LookRow>({
    items: rows,
    getId: (row) => row.key,
    enabled: desktop,
    // DESK-22: focus moves with the ring, as on the other lists.
    rowElement: (id) =>
      box.current?.querySelector<HTMLElement>(
        `[data-search-row="${CSS.escape(id)}"]`,
      ) ?? null,
    onOpen: (row) => {
      if (row.look !== undefined) return;
      selectionRef.current?.closePane();
      if (!paneWasOpen.current) navigate.push(row.href);
    },
    onOpenPage: (row) => navigate.push(row.href),
  });
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  paneWasOpen.current = selection.paneOpen;

  const { selectedId, selected: selectedRow, openPane, select } = selection;
  const paneRow =
    desktop && selection.paneOpen && selectedRow?.look !== undefined
      ? selectedRow
      : undefined;

  // Board `search`: a new search arrives with its first row selected, and
  // shown in the pane when it has one.
  const first = rows[0];
  const firstKey = first?.key ?? null;
  const firstHasPane = first?.look !== undefined;
  // Both effects run again when Back shows the page again (it stays mounted,
  // hidden): the refs keep the row you were on and your place (R-52). The
  // words tell a new search from the same one with other rows, as after you
  // add a bottle: there your row stays (or the same drink's), or nothing is
  // picked once it is gone.
  const arrived = useRef<string | null>(null);
  const shown = useRef<string | null>(null);
  // The row picked last and whether its pane was open, kept while that row is
  // gone from the rows (`useListSelection` lets go of it), not once you
  // clear the selection yourself.
  const picked = useRef<{ row: LookRow; pane: boolean } | null>(null);
  const kept = useRef<string | null>(null);
  const last = picked.current?.row.key;
  if (selectedRow !== undefined)
    picked.current = { row: selectedRow, pane: selection.paneOpen };
  else if (rows.some((row) => row.key === last)) picked.current = null;
  // Before the next effect: another search picks its own first row.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only other rows can take the picked one away.
  useEffect(() => {
    if (!desktop || arrived.current !== search) return;
    const gone = picked.current;
    if (selectedRow !== undefined || gone === null) return;
    picked.current = null;
    const same = sameDrink(rows, gone.row);
    if (same === undefined) return;
    // The row you were on, so the page stays where it is.
    kept.current = same.key;
    if (gone.pane) openPane(same.key);
    else select(same.key);
  }, [desktop, rows, search]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new search, its first rows, or the width, re-selects.
  useEffect(() => {
    const arrival = desktop && firstKey !== null ? search : null;
    if (arrived.current === arrival) return;
    arrived.current = arrival;
    if (firstKey === null || arrival === null) return;
    // Already the picked row: the effect below sees no change to show.
    if (selectedId === firstKey) shown.current = null;
    if (firstHasPane && roomy) openPane(firstKey);
    else select(firstKey);
  }, [desktop, firstKey, search]);

  // The selection is drawn on the row the server rendered.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new search shows its first row again.
  useEffect(() => {
    const root = box.current;
    if (root === null) return;
    root
      .querySelectorAll<HTMLElement>("[data-search-selected]")
      .forEach((element) => {
        element.removeAttribute("data-search-selected");
        rowFocusTarget(element).removeAttribute("aria-current");
      });
    if (!desktop || selectedId === null) {
      shown.current = null;
      return;
    }
    const element = root.querySelector<HTMLElement>(
      `[data-search-row="${CSS.escape(selectedId)}"]`,
    );
    if (element === null) return;
    element.setAttribute("data-search-selected", "");
    rowFocusTarget(element).setAttribute("aria-current", "true");
    const still = shown.current === selectedId || kept.current === selectedId;
    kept.current = null;
    shown.current = selectedId;
    if (still) return;
    element.scrollIntoView?.({ block: "nearest" });
  }, [desktop, selectedId, search]);

  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!desktop || !plainClick(event)) return;
    const key = rowKeyOf(event.target);
    const row = rows.find((candidate) => candidate.key === key);
    if (row?.look === undefined) return;
    // Enter on the focused row (a click with no pointer) with the pane
    // already on it: the page, as Enter does from anywhere else.
    if (event.detail === 0 && paneRow?.key === row.key) return;
    event.preventDefault();
    feedback("press");
    openPane(row.key);
  };

  const onDoubleClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!desktop) return;
    const key = rowKeyOf(event.target);
    const row = rows.find((candidate) => candidate.key === key);
    if (row === undefined) return;
    event.preventDefault();
    navigate.push(row.href);
  };

  const at = paneRow === undefined ? -1 : rows.indexOf(paneRow);

  return (
    <div
      className={cn(
        "flex items-start gap-10",
        paneRow !== undefined && "max-lg:pr-110",
      )}
    >
      <div
        ref={box}
        onClickCapture={onClickCapture}
        onDoubleClickCapture={onDoubleClickCapture}
        className={cn(
          "min-w-0 flex-1 md:max-w-180",
          "[&_[data-search-selected]]:outline-2 [&_[data-search-selected]]:-outline-offset-2 [&_[data-search-selected]]:outline-act-ink",
        )}
      >
        {children}
      </div>
      {desktop && (
        // Home-desktop `search`: the pane runs from under the header to the
        // bottom, flush right, beside the 720 column.
        <div className="fixed top-19 right-0 bottom-0 z-10 empty:hidden">
          {/* Around the pane, so what a bottle's Finished or a pour left up
              outlives Next, and its row (R-367, R-446). */}
          <RatePourProvider>
            <DesktopPane
              open={paneRow !== undefined}
              onClose={selection.closePane}
              title={paneRow?.title ?? ""}
              photo={paneRow === undefined ? null : <PanePhoto row={paneRow} />}
              // F-146: the board's bar head, "Item page ›" and ×, the photo
              // below with no discs.
              pageLink={
                paneRow?.look?.kind === "place" ? "Place page" : "Item page"
              }
              onPrevious={at > 0 ? selection.previous : undefined}
              onNext={
                at >= 0 && at < rows.length - 1 ? selection.next : undefined
              }
              onExpand={
                paneRow === undefined
                  ? undefined
                  : () => navigate.push(paneRow.href)
              }
            >
              {paneRow?.look !== undefined && (
                <Suspense fallback={null}>
                  {paneRow.look.kind === "item" ? (
                    <ItemPane
                      key={paneRow.key}
                      itemId={paneRow.look.itemId}
                      itemType={paneRow.look.itemType}
                      cellarId={paneRow.look.cellarId}
                    />
                  ) : (
                    <PlacePane
                      key={paneRow.key}
                      placeId={paneRow.look.placeId}
                    />
                  )}
                </Suspense>
              )}
            </DesktopPane>
          </RatePourProvider>
        </div>
      )}
    </div>
  );
}

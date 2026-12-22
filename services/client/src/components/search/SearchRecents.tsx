"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { notify } from "@/components/app/notify";
import { pressFeedback } from "@/components/app/overlays/press";
import { useSession } from "@/lib/api/auth-client";
import { feedback } from "@/lib/feedback";
import {
  type RecentEntry,
  readRecents,
  recentFromRow,
  withRecent,
  writeRecents,
} from "./search-recents";
import { Plate, SearchListRow } from "./sections/ResultRow";
import type { SearchKind, SearchRow } from "./universal-search";

/** The signed-in account's id, or null until the session says whose. */
const useViewerId = (): string | null => {
  const { session } = useSession();
  return session?.user.id ?? null;
};

/**
 * Wraps a result row: opening it (a tap, Enter on its link) puts it first in
 * Recent. Capture, so the row's own link still navigates as it did.
 */
export function RecentOnOpen({
  section,
  row,
  children,
}: {
  section: SearchKind;
  row: SearchRow;
  children: ReactNode;
}) {
  const viewerId = useViewerId();
  const entry = recentFromRow(section, row);
  if (entry === null) return children;
  const remember = () =>
    writeRecents(viewerId, withRecent(readRecents(viewerId), entry));
  return (
    <div
      className="contents"
      onClickCapture={remember}
      onKeyDownCapture={(event) => {
        if (event.key === "Enter") remember();
      }}
    >
      {children}
    </div>
  );
}

/**
 * This account's Recent, read after mount (the store is this browser's,
 * never the server's): `reload` reads it again (the header popover, on
 * open), `remember` puts one first, `clear` empties it with Undo. Search's
 * landing and the header popover (Home-desktop search-pop) share it.
 */
export function useSearchRecents() {
  const viewerId = useViewerId();
  const [recents, setRecents] = useState<readonly RecentEntry[]>([]);
  // Whether the account's own recents were read, so "none" is known.
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(() => {
    setRecents(readRecents(viewerId));
    setLoaded(viewerId !== null);
  }, [viewerId]);
  useEffect(reload, [reload]);

  const save = useCallback(
    (next: readonly RecentEntry[]) => {
      writeRecents(viewerId, next);
      setRecents(next);
    },
    [viewerId],
  );
  const remember = useCallback(
    (entry: RecentEntry) => save(withRecent(readRecents(viewerId), entry)),
    [save, viewerId],
  );
  const clear = useCallback(() => {
    const kept = readRecents(viewerId);
    feedback("tick");
    save([]);
    notify("Recent cleared", { undo: () => save(kept) });
  }, [save, viewerId]);
  return { recents, loaded, reload, remember, clear };
}

/**
 * Search's landing (HOM-27, Shell-Home "Search"): "Recent" with Clear, and
 * the things you last opened from a search in one grouped card. Clear takes
 * them all away with Undo. Nothing kept: a line on what search finds
 * (HOME-16); from `md` the field's own landing says it.
 */
export function SearchRecents() {
  const { recents, loaded, clear } = useSearchRecents();
  const press = pressFeedback();
  if (recents.length === 0) {
    return loaded ? (
      <p data-search-hint className="t-body m-0 text-ink-2 md:hidden">
        Find items, places, lists, recipes and people.
      </p>
    ) : null;
  }

  return (
    <section aria-labelledby="search-recent" className="flex flex-col gap-2">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h2 id="search-recent" className="t-cap m-0 text-ink-2">
          Recent
        </h2>
        <button
          type="button"
          onClick={clear}
          {...press}
          className="t-head inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-edge-2 px-3 text-act-ink active:opacity-60"
        >
          Clear
          <span className="sr-only"> recent</span>
        </button>
      </div>
      <ul className="m-0 flex list-none flex-col overflow-hidden rounded-md bg-card p-0">
        {recents.map((entry) => (
          <li key={entry.key} className="list-none">
            <SearchListRow
              rowKey={entry.key}
              lead={<Plate thumb={entry.thumb} />}
              title={entry.title}
              href={entry.href}
              line={
                <span className="t-cap min-w-0 truncate text-ink-2">
                  {entry.line}
                </span>
              }
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

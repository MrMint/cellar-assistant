"use client";

import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { cn } from "@/lib/utils";
import { ResponsiveDialog } from "../ResponsiveDialog";
import { useNavigate } from "../useNavigate";
import {
  ANYWHERE_KEYS,
  type AppKeyEvent,
  type ChordState,
  handleAppKey,
  type KeyGroup,
  type KeyRow,
  type ShellKeyActions,
  sheetGroups,
  usePageKeyGroups,
} from "./app-keys";
import { Kbd } from "./Kbd";

/** The Anywhere column's rows (RA-20), as every desktop board draws them. */
export const KEYS_DIALOG_ROWS: readonly KeyRow[] = ANYWHERE_KEYS.rows;

/**
 * The keys dialog (`?`; DSA-3, DSB-28, DSB-79): 560 wide on a desktop, two
 * columns, Anywhere and then the groups the screen on show lists with
 * `usePageKeys` ("On Home", "In Edit order"). A plain × closes it (DSB-29).
 */
export function KeysDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // F-255: ResponsiveDialog draws the boards' 44 × at the title's end
  // (DSB-29) and hands focus back on close; a second Close of our own beside
  // it read as two "Close" buttons.
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Keys"
      className="px-6 pt-5 pb-6 sm:max-w-[560px]"
    >
      <KeysList />
    </ResponsiveDialog>
  );
}

/** One titled column group: its heading, then a row per key. */
function KeyGroupList({ group }: { group: KeyGroup }) {
  return (
    <section data-slot="keys-group" className="flex flex-col">
      <h3 className="t-cap text-ink-2">{group.title || "On this page"}</h3>
      <dl className="mt-1 flex flex-col">
        {group.rows.map((row) => (
          <div
            key={`${row.keys}-${row.does}`}
            className="flex min-h-9 items-center gap-3 border-hair border-b"
          >
            <dt className="w-18 shrink-0">
              <Kbd keys={row.keys} />
            </dt>
            <dd className="t-body text-ink">{row.does}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * The dialog's columns, drawn alone for the kit gallery: Anywhere first,
 * then the screen's groups stacked in the second column. With no screen
 * group, Anywhere stands alone.
 */
export function KeysList({
  groups: given,
}: {
  /** The screen's groups; defaults to those the mounted screens list. */
  groups?: readonly KeyGroup[];
}) {
  const listed = usePageKeyGroups();
  const groups = sheetGroups(given ?? listed);
  return (
    <div
      data-slot="keys-list"
      className={cn(
        "grid gap-6",
        groups.length > 0 ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1",
      )}
    >
      <KeyGroupList group={ANYWHERE_KEYS} />
      {groups.length > 0 && (
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <KeyGroupList key={group.title} group={group} />
          ))}
        </div>
      )}
    </div>
  );
}

const SEARCH_SELECTOR = "[data-app-search] input, input[type='search']";

/**
 * The shell's keys, for the app element's `onKeyDown` (never the document:
 * a key typed into a field, a dialog or another app on the page is not
 * ours). `?` closes the open sheet again (DESK-36): its focus is in the
 * dialog, where no other key is the shell's. Returns the handler and the keys
 * dialog's state.
 */
export function useShellKeys(): {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  keysOpen: boolean;
  setKeysOpen: (open: boolean) => void;
} {
  const navigate = useNavigate();
  const [keysOpen, setKeysOpen] = useState(false);
  const chord = useRef<ChordState>({ armed: false });

  const actions: ShellKeyActions = {
    navigate: (href) => navigate.push(href),
    openKeys: () => setKeysOpen(true),
    focusSearch: () => {
      // The header field comes first in the document; a hidden one (the
      // header below md) is skipped for the next on show.
      const field = Array.from(
        document.querySelectorAll<HTMLInputElement>(SEARCH_SELECTOR),
      ).find((el) => el.getClientRects().length > 0);
      if (field === undefined) return false;
      field.focus();
      return true;
    },
  };
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const openRef = useRef(keysOpen);
  openRef.current = keysOpen;
  const handle = useCallback((event: AppKeyEvent): boolean => {
    if (openRef.current && event.key === "?") {
      setKeysOpen(false);
      return true;
    }
    return handleAppKey(event, actionsRef.current, chord.current);
  }, []);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (handle(event)) event.preventDefault();
    },
    [handle],
  );

  // L42: with nothing focused (a page just loaded, a click on bare content)
  // the key lands on <body>, outside the app element; that one is ours too.
  // Any other target bubbles through the app element or is not ours.
  useEffect(() => {
    const onBodyKey = (event: globalThis.KeyboardEvent) => {
      if (event.target !== document.body) return;
      if (handle(event)) event.preventDefault();
    };
    document.addEventListener("keydown", onBodyKey);
    return () => document.removeEventListener("keydown", onBodyKey);
  }, [handle]);

  return { onKeyDown, keysOpen, setKeysOpen };
}

"use client";

import { useRouter } from "next/navigation";
import {
  type MouseEvent as ReactMouseEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type OperationContext, useClient, useMutation, useQuery } from "urql";
import { AppBar } from "@/components/app/AppBar";
import { EmptyState, ErrorState } from "@/components/app/EmptyState";
import {
  Add,
  ChevronDown,
  ErrorIcon,
  Keyboard,
  Success,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { type NotifyOptions, notify } from "@/components/app/notify";
import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { openLayers } from "@/components/app/overlays/layers";
import { useListSelection } from "@/components/app/overlays/list-selection";
import { useOnline } from "@/components/app/overlays/OfflineStrip";
import { Page } from "@/components/app/Page";
import { ShowMore } from "@/components/app/ShowMore";
import { TypeGlyph } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import { BatchLine } from "@/components/batch/BatchLine";
import { BatchPanel } from "@/components/batch/BatchPanel";
import { batchState } from "@/components/batch/batch-words";
import { captureDrafts } from "@/components/capture/drafts";
import { useTakeBack } from "@/components/capture/import/take-back";
import { undoNewCheckIn } from "@/components/capture/which-one/add-batch";
import type { FiledCandidate } from "@/components/capture/which-one/file-candidate";
import { KindSheet } from "@/components/capture/which-one/KindSheet";
import { readsSoon } from "@/components/capture/which-one/read-soon";
import {
  cellarParam,
  failedDraftDoors,
} from "@/components/capture/which-one/resume-failed";
import { SteadyTaps } from "@/components/capture/which-one/SteadyTaps";
import {
  keepCode,
  readUnsaved,
  sayUnsaved,
} from "@/components/capture/which-one/unsaved";
import { useUndoAdd } from "@/components/capture/which-one/use-undo-add";
import { WhichOneSheet } from "@/components/capture/which-one/WhichOneSheet";
import type { WhichOneRow } from "@/components/capture/which-one/which-one-rows";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import {
  closeSettled,
  sendClose,
} from "@/components/common/OnboardingWizard/actors/closeOnboarding";
import { finishedHref } from "@/components/common/OnboardingWizard/adapter";
import {
  AlreadyAddedError,
  addRefusedWords,
  findAlreadyAdded,
  readDraftNow,
} from "@/components/common/OnboardingWizard/draft-bottles";
import {
  bringDraftBack,
  neverADraft,
  type UndoProgress,
  UndoUnfinished,
} from "@/components/common/OnboardingWizard/undo-file";
import { useAlreadyAdded } from "@/components/common/OnboardingWizard/use-already-added";
import { DeleteDrinkLogMutation } from "@/components/drink-log/queries";
import { DesktopBack } from "@/components/shell/DesktopBack";
import { DesktopHeaderContent } from "@/components/shell/DesktopHeader";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { ReopenDraftMutation } from "@/lib/api/items";
import {
  SIGNED_OUT_MESSAGE,
  signInAgain,
  unwrapResult,
} from "@/lib/api/result";
import { now as clockNow } from "@/lib/clock";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { DraftThumb } from "./DraftThumb";
import {
  AddToSheet,
  blockedWords,
  type DraftCellar,
  FinishOneSheet,
} from "./FinishOneSheet";
import {
  ANY_NEED,
  type ChipKey,
  catalogWords,
  chipsOf,
  chosenTitle,
  drinks,
  type NeedChip,
  PICK_WORDS,
  type PickOf,
} from "./finish-many";
import { MenuGlyph } from "./glyphs";
import { takeLeftForLater } from "./left-for-later";
import type { FinishManyLoad, LoadedDraft } from "./load";
import { NeedChips, NeedHead } from "./NeedChips";
import {
  addedWords,
  asksKind,
  changedInput,
  confirmInput,
  countLine,
  type Draft,
  type DraftRow,
  draftAs,
  draftCellarId,
  draftOf,
  drinksLine,
  type Edits,
  finishPlan,
  hasEdits,
  type MenuMatch,
  menuMatchAria,
  menuMatchHref,
  menuMatchTitle,
  orderRows,
  rowAria,
  rowOf,
  statusLine,
  sureKind,
  type Typed,
  typedOf,
  verbAria,
  waitsToRead,
  whenLabel,
  withTyped,
} from "./needs";
import { type Answer, PickSheet } from "./PickSheets";
import {
  ConfirmNeedsDetailsDraftMutation,
  DiscardNeedsDetailsDraftMutation,
  NeedsDetailsDraftQuery,
  NeedsDetailsQuery,
  SaveNeedsDetailsDraftMutation,
} from "./queries";
import { ChooserPane, ChooserSheet } from "./ReadyChooser";
import {
  AddNoteLine,
  AddReady,
  ReadyCard,
  ReadyPanel,
  ReadyPhotos,
} from "./ReadyPanel";
import { RefusedDrafts } from "./RefusedDrafts";
import { StayedDialog } from "./StayedDialog";
import { ToFinishPane } from "./ToFinishPane";
import { useFinishCheckIn } from "./useFinishCheckIn";
import { useFinishMany } from "./useFinishMany";

type Row = DraftRow & { imageUrl?: string | null };

/** A label still being read on this device (the capture store). */
type Reading = { readonly id: string; readonly photo: string | null };

/** Why Undo couldn't finish, and whether trying again could. */
type Stuck = { readonly words: string; readonly again: boolean };

/** How an add or a delete came out. */
type Landing<T> =
  | { readonly done: T }
  /** R-98: finished elsewhere already; nothing here to undo. */
  | { readonly finished: string }
  | {
      readonly refused: string;
      readonly again?: Pick<
        NotifyOptions,
        "undo" | "actionLabel" | "keepOnAction"
      >;
      /** No answer came, so it may have landed all the same. */
      readonly unknown?: boolean;
    };

const SAVE_TOAST = "to-finish-save";
/** A typed count settles before it is saved ("1", then "12"). */
const TYPED_SAVE_MS = 600;

const NO_CHIPS: readonly NeedChip[] = [];

/** When a draft last changed, to tell a newer read from an older one. */
const since = ({ updatedAt }: Draft): number =>
  Date.parse(updatedAt ?? "") || 0;

const rowId = (row: Row): string => row.draft.id;

const rowWith = (draft: Draft, imageUrl?: string | null): Row => ({
  ...rowOf(draft),
  imageUrl,
});

/** The capture store's reads still in flight, newest first. */
const readingNow = (): Reading[] =>
  captureDrafts
    .list()
    .filter((draft) => draft.settled.state === "reading")
    .map((draft) => ({ id: draft.id, photo: draft.meta.photo ?? null }));

/**
 * C-2 (FR-17): the viewer's clock, read in the browser after mount (the
 * fixture day under board-shot). Null on the server and the first render, so
 * both print no day and agree.
 */
const useMountedNow = (): number | null => {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(clockNow()), []);
  return now;
};

/**
 * The camera, for `Retake` and `Add an item`: into the draft's cellar. A
 * retake names the draft it `replaces`; the camera drops that draft once the
 * new shot exists (F-178), so closing it without a shot keeps the draft.
 */
export const cameraHref = (
  cellarId: string | null | undefined,
  replaces?: string,
): string => {
  const query = new URLSearchParams();
  if (cellarId != null) query.set("cellar", cellarId);
  if (replaces !== undefined) query.set("replaces", replaces);
  const search = query.toString();
  return search === "" ? "/add" : `/add?${search}`;
};

const ROW_BODY =
  "flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2.5 pl-3 text-left outline-none focus-visible:bg-raised";
const ROW_LI =
  "relative flex items-stretch transition-colors before:absolute before:top-0 before:right-0 before:left-[74px] before:h-px before:bg-edge first:before:hidden has-[[data-slot=draft-row]:active]:bg-raised has-[[data-slot=draft-row]:active]:before:hidden has-[[data-slot=draft-row]:active]:[&+li]:before:hidden";
/**
 * Add-desktop `keys`, "On To finish": the keys dialog's group while the
 * desktop list is up. It stands in for MC-sel's own (F-34).
 */
export const TO_FINISH_KEYS: KeyGroup = {
  title: "On To finish",
  rows: [
    { keys: "J K", does: "Next, previous row" },
    { keys: "Enter", does: "Into the pane" },
    { keys: "1–6", does: "Pick a kind or a match" },
    { keys: "⌘ Enter", does: "Add it" },
  ],
};

/**
 * A phone row's verb (W-a-18, F-35): teal words in a 3:1 outline, so it reads
 * as a control and not as text. 36 tall in the row; the row (or the button's
 * own hit area) is the 44 target.
 */
const VERB = cn(
  buttonVariants({ variant: "quiet-outline" }),
  "h-9 self-center px-3",
);

/**
 * `/to-finish` (J-8; RA-1, RA-11; Add-bottle `to-finish`): what blocks
 * landing, one row per draft with its reason (H-14, FI-6, W-5): `Which one?`
 * first, then drafts (`What is it?`, `New`) newest first, then failed
 * photos, then labels still reading on this device. Each row is a status
 * line (`status · when`) and one verb: `Finish` opens the draft sheet, `Add
 * new` lands a named draft as it is, `Retake` goes back to the camera. Adding
 * says `Added <name> · Undo`: the bottle is filed at once, and Undo takes it
 * back out and lists the draft again.
 *
 * Over every cellar (`many`) it is Finish-many's (P6): what is ready goes in
 * from one panel, and the list holds the rest, a chip per thing missing.
 */
export function NeedsDetailsScreen({
  cellar,
  cellars = [],
  count: initialCount,
  drafts,
  endCursor,
  failed,
  menuMatches = [],
  many = null,
}: {
  cellar: { id: string; name: string } | null;
  /** The viewer's cellars a draft can go into (the sheet's `Add to`). */
  cellars?: readonly DraftCellar[];
  count: number;
  drafts: readonly LoadedDraft[];
  endCursor: string | null;
  failed: boolean;
  /** L73: the viewer's scans with matches to confirm (every-cellar view). */
  menuMatches?: readonly MenuMatch[];
  /** Null lists the ready drafts with the rest (`NeedsDetailsLoad.many`). */
  many?: FinishManyLoad | null;
}) {
  const now = useMountedNow();
  const client = useClient();
  const alreadyAdded = useAlreadyAdded();
  const [, runSave] = useMutation(SaveNeedsDetailsDraftMutation);
  const [, runConfirm] = useMutation(ConfirmNeedsDetailsDraftMutation);
  const [, runDiscard] = useMutation(DiscardNeedsDetailsDraftMutation);
  const [, runReopen] = useMutation(ReopenDraftMutation);
  const [, removeCheckIn] = useMutation(DeleteDrinkLogMutation);
  const takeBack = useTakeBack();
  const undoAdd = useUndoAdd();
  const router = useRouter();
  const navigate = useNavigate();
  // V1-10: every page's "N to finish", not only this list. A ref: a new
  // router object must not re-run the reads-in-flight effect.
  const refresh = useBackgroundRefresh();
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const [rows, setRows] = useState<Row[]>(() =>
    orderRows(drafts.map((draft) => rowWith(draft, draft.imageUrl))),
  );
  const [count, setCount] = useState(initialCount);
  const [reading, setReading] = useState<Reading[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  // H5-3: a `Which one?` row opens MC-whichone-sheet over the list.
  const [whichId, setWhichId] = useState<string | null>(null);
  // F-4 (W1-4): a `What is it?` row asks only the kind first.
  const [kindId, setKindId] = useState<string | null>(null);
  // R-1: Add on a draft with no cellar asks where first.
  const [placing, setPlacing] = useState<{ row: Row; edits: Edits } | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  // R-104: what is wrong, and the draft it is about.
  const [error, setError] = useState<{ id: string; words: string } | null>(
    null,
  );
  const errorOf = (row: Row | null): string | null =>
    row !== null && error?.id === row.draft.id ? error.words : null;
  const clearError = (id: string) =>
    setError((now) => (now?.id === id ? null : now));
  // R-35: where a draft with no cellar was told to go; null is "none", picked.
  const [placed, setPlaced] = useState<ReadonlyMap<string, string | null>>(
    new Map(),
  );
  const place = (id: string, into: string | null | undefined) =>
    setPlaced((now) => {
      const next = new Map(now);
      if (into === undefined) next.delete(id);
      else next.set(id, into);
      return next;
    });
  // R-100: a cellar that refused an add is none of theirs any more, though
  // the list it came in still names it.
  const [refusedCellars, setRefusedCellars] = useState<ReadonlySet<string>>(
    new Set(),
  );
  useEffect(() => {
    if (cellars.length === 0) return;
    const named = new Set(cellars.map(({ id }) => id));
    setRefusedCellars((now) =>
      [...now].every((id) => named.has(id))
        ? now
        : new Set([...now].filter((id) => named.has(id))),
    );
  }, [cellars]);
  const refuseCellar = (id: string) =>
    setRefusedCellars((now) => new Set(now).add(id));
  const addable = cellars.filter(({ id }) => !refusedCellars.has(id));
  /** The draft's own cellar, when it can still go there. */
  const ownCellar = ({ cellarId }: Draft): string | null =>
    cellarId !== null && refusedCellars.has(cellarId)
      ? null
      : draftCellarId({ cellarId }, cellars);
  const intoOf = ({ draft }: Row): string | null | undefined =>
    ownCellar(draft) ??
    (placed.has(draft.id)
      ? placed.get(draft.id)
      : draft.noCellar === true
        ? null
        : undefined);
  const [cursor, setCursor] = useState(endCursor);
  // "Show more" asks for the page after this cursor; null when not asking.
  const [after, setAfter] = useState<string | null>(null);
  const loadingMore = after !== null;

  // Add-desktop `to-finish` (DSA-48, MC-sel): from `md` up the list keeps a
  // selection and the 440 pane beside it, in place of the phone's sheets.
  const desktop = useMediaQuery(breakpointUp("md"));

  const online = useOnline();
  // The chooser: the phone's sheet, or the desktop's pane while its card is
  // the current one (it is, to begin with).
  const [sheetOpen, setSheetOpen] = useState(false);
  const [cardOn, setCardOn] = useState(true);
  const finish = useFinishMany({
    many,
    choosing: desktop || sheetOpen,
    cellars,
    refresh,
  });
  const { summary, showReady } = finish;
  const [seeing, setSeeing] = useState<string | null>(null);
  const chips = useMemo(
    () => (summary === null ? NO_CHIPS : chipsOf(summary.needs, drafts)),
    [summary, drafts],
  );
  const [pressed, setPressed] = useState<ChipKey | null>(null);
  const chip = chips.find(({ key }) => key === pressed) ?? null;
  // What one pick is for: a chip's drinks, or one row.
  const [picking, setPicking] = useState<{
    pick: PickOf;
    which: NeedChip | Row;
  } | null>(null);
  // Ready drafts that are open here all the same: from the chooser, or made
  // ready in their own sheet. They go back to the panel when it closes.
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  /** Counts the saves answered: a draft closed before its own waits for it. */
  const [landed, setLanded] = useState(0);

  // The desktop's current row stays under its chip whatever a save makes of
  // it (R-347), until another row or another chip is picked.
  const [current, setCurrent] = useState<{
    id: string;
    under: ChipKey | null;
  } | null>(null);
  const stays = current?.under === pressed ? current.id : null;

  const shownRows = useMemo(
    () =>
      rows.filter(({ draft }) =>
        held.has(draft.id)
          ? desktop
          : chip === null ||
            (desktop && draft.id === stays) ||
            (draft.need != null && chip.needs.includes(draft.need)),
      ),
    [rows, held, desktop, chip, stays],
  );
  const asking = useMemo(
    () => shownRows.filter((row) => row.kind !== "failed"),
    [shownRows],
  );
  const failedRows = useMemo(
    () => shownRows.filter((row) => row.kind === "failed"),
    [shownRows],
  );
  // The rows J and K walk, in the order they are drawn (menu matches are
  // links to their scan, not drafts, so they are passed over).
  const listed = useMemo(
    () => [...asking, ...failedRows],
    [asking, failedRows],
  );
  // C-add-5 (F-34): a draft has no page, so O is not ours, and Enter only
  // ever opens: it shows the row in the pane and takes focus into it, never
  // the row's verb (Add new would file the bottle on a key press).
  const keysOn = desktop && listed.length > 0;
  const sel = useListSelection<Row>({
    items: listed,
    getId: rowId,
    enabled: keysOn,
    keys: null,
  });
  usePageKeys(keysOn ? TO_FINISH_KEYS : null);
  useAppKey("Enter", () => {
    const id = sel.selectedId;
    if (!keysOn || id === null || openLayers() > (sel.paneOpen ? 1 : 0)) {
      return false;
    }
    intoPane(id);
  });
  // The selection ring: `act-ink` moved by keyboard, `ink` when clicked.
  // A move this page made itself (a click, the first row, the next row after
  // one leaves) is `pointed`; any other move came from J or K.
  const [byKeyboard, setByKeyboard] = useState(false);
  const pointed = useRef(false);
  const selectedId = sel.selectedId;
  const currentId = sel.selected?.draft.id ?? null;
  useEffect(() => {
    setCurrent(currentId === null ? null : { id: currentId, under: pressed });
  }, [currentId, pressed]);
  useEffect(() => {
    if (selectedId === null) return;
    setByKeyboard(!pointed.current);
    pointed.current = false;
  }, [selectedId]);
  const pointAt = (id: string) => {
    setCardOn(false);
    if (id !== sel.selectedId) pointed.current = true;
    setByKeyboard(false);
  };
  // Two panes from the first paint: the first row is selected and shown.
  const opened = useRef(false);
  const { openPane } = sel;
  useEffect(() => {
    if (!desktop || opened.current || showReady) return;
    const first = listed[0];
    if (first === undefined) return;
    opened.current = true;
    pointed.current = true;
    openPane(first.draft.id);
  }, [desktop, listed, openPane, showReady]);
  // J or K off the card is a row's, and the card gone is not current.
  useEffect(() => {
    if (selectedId !== null) setCardOn(false);
  }, [selectedId]);
  useEffect(() => {
    if (!showReady) {
      setCardOn(false);
      setSheetOpen(false);
    }
  }, [showReady]);
  const cardCurrent = showReady && (cardOn || selectedId === null);
  // A row that leaves (added, deleted, answered) hands the pane to the next.
  const [follow, setFollow] = useState<string | null>(null);
  useEffect(() => {
    if (follow === null) return;
    setFollow(null);
    if (!listed.some((row) => row.draft.id === follow)) return;
    pointed.current = true;
    setCardOn(false);
    openPane(follow);
  }, [follow, listed, openPane]);
  const followFrom = (id: string) => {
    if (!desktop || sel.selectedId !== id) return;
    const at = listed.findIndex((row) => row.draft.id === id);
    const next = listed[at + 1] ?? listed[at - 1];
    setFollow(next === undefined ? null : next.draft.id);
  };
  // R-625: shown again (an effect of a kept page runs again then), it goes on
  // from the draft whose form was just left for later.
  const latestFollowFrom = useRef(followFrom);
  latestFollowFrom.current = followFrom;
  useEffect(() => {
    const id = takeLeftForLater();
    if (id !== null) latestFollowFrom.current(id);
  }, []);

  const openRow = rows.find((row) => row.draft.id === openId) ?? null;
  const whichRow = rows.find((row) => row.draft.id === whichId) ?? null;
  const kindRow = rows.find((row) => row.draft.id === kindId) ?? null;

  // Reads in flight on this device: listed after the rest, and gone once
  // they settle (a settled read is a draft the server lists after refresh).
  useEffect(() => {
    let live = true;
    setReading(readingNow());
    for (const entry of captureDrafts.list()) {
      if (entry.settled.state !== "reading") continue;
      void entry.promise
        .catch(() => undefined)
        .then(() => {
          if (!live) return;
          setReading(readingNow());
          refreshRef.current();
        });
    }
    return () => {
      live = false;
    };
  }, []);

  // A fresh read of the list: a draft it now has (one back from Undo on its
  // cellar) is listed, and one changed since says what it holds now (R-95). A row added or
  // deleted here stays off, whatever a read from before that write says.
  const off = useRef(new Set<string>());
  /** Rows put back by an Undo the server hasn't answered yet. */
  const undoing = useRef(new Set<string>());
  const read = useRef(drafts);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a fresh read runs it, against the rows and sheets as they are then.
  useEffect(() => {
    if (read.current === drafts) return;
    read.current = drafts;
    // R-32: finished or deleted somewhere else, a row goes. Only a row this
    // page of the list would hold: a later page's isn't in it, and one whose
    // Undo is on its way is still finished there.
    const last = drafts.at(-1)?.updatedAt ?? null;
    const listedNow = new Set(drafts.map(({ id }) => id));
    const gone = rows.filter(
      ({ draft }) =>
        // A read that failed lists nothing, and says nothing of any row.
        !failed &&
        !listedNow.has(draft.id) &&
        !undoing.current.has(draft.id) &&
        !held.has(draft.id) &&
        ((many === null ? drafts.length >= initialCount : endCursor === null) ||
          (last !== null &&
            draft.updatedAt != null &&
            Date.parse(draft.updatedAt) > Date.parse(last))),
    );
    // Off this list is not always gone: it may be ready now. One open here, or
    // holding something typed, stays while the server is asked.
    const asked =
      many === null
        ? []
        : gone.filter(
            ({ draft }) =>
              unsaved.current.has(draft.id) || openHere().has(draft.id),
          );
    if (asked.length > 0) {
      setHeld(
        (now) => new Set([...now, ...asked.map(({ draft }) => draft.id)]),
      );
      for (const row of asked) void askHeld(row);
    }
    // Listed again, it isn't ready after all.
    setHeld((now) =>
      [...now].some((id) => listedNow.has(id))
        ? new Set([...now].filter((id) => !listedNow.has(id)))
        : now,
    );
    const left = gone.filter((row) => !asked.includes(row));
    const goneIds = new Set(left.map(({ draft }) => draft.id));
    for (const { draft, title } of left) {
      window.clearTimeout(unsaved.current.get(draft.id)?.timer);
      unsaved.current.delete(draft.id);
      followFrom(draft.id);
      if ([openId, whichId, kindId, placing?.row.draft.id].includes(draft.id)) {
        setPlacing(null);
        notify(`${title} was already finished or deleted`);
      }
    }
    setRows((rowsNow) => {
      const current = rowsNow.filter(({ draft }) => !goneIds.has(draft.id));
      const known = new Set(current.map((row) => row.draft.id));
      const now = new Map(drafts.map((draft) => [draft.id, draft]));
      const added = drafts.filter(
        ({ id }) => !known.has(id) && !off.current.has(id),
      );
      const moved = (row: Row) => {
        const draft = now.get(row.draft.id);
        if (draft === undefined || undoing.current.has(draft.id)) return row;
        const newer = since(draft) - since(row.draft);
        if (
          newer < 0 ||
          (newer === 0 &&
            draft.cellarId === row.draft.cellarId &&
            draft.need === row.draft.need)
        )
          return row;
        const fresh =
          newer === 0
            ? { ...row.draft, cellarId: draft.cellarId, need: draft.need }
            : draft;
        return rowWith(
          withTyped(fresh, typedSince(draft.id)),
          draft.imageUrl ?? row.imageUrl,
        );
      };
      return orderRows([
        ...current.map(moved),
        ...added.map((draft) => rowWith(draft, draft.imageUrl)),
      ]);
    });
    for (const waiting of unsaved.current.values()) {
      const draft = drafts.find(({ id }) => id === waiting.draft.id);
      if (draft === undefined) continue;
      waiting.draft =
        since(draft) > since(waiting.draft)
          ? withTyped(draft, waiting.typed)
          : { ...waiting.draft, cellarId: draft.cellarId };
    }
    setCount(
      initialCount - drafts.filter(({ id }) => off.current.has(id)).length,
    );
  }, [drafts, initialCount]);

  /** The drafts a sheet or the pane has open. */
  const openHere = (): Set<string> =>
    new Set(
      [
        openId,
        whichId,
        kindId,
        // On its way into the pane.
        follow,
        placing?.row.draft.id ?? null,
        desktop && !cardOn ? sel.selectedId : null,
      ].filter((id) => id !== null),
    );
  const openedHere = [...openHere()].join(" ");

  /** A held draft as the server has it: ready now, or finished elsewhere. */
  const askHeld = async (row: Row) => {
    const { id } = row.draft;
    const { data } = await client
      .query(
        NeedsDetailsDraftQuery,
        { onboardingId: id },
        { requestPolicy: "network-only" },
      )
      .toPromise();
    const found = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
    if (found.ok && found.data.toFinishReason !== null) {
      take(id, draftOf(found.data), row.imageUrl);
      return;
    }
    // No answer says nothing of it.
    if (!found.ok && found.error.code === "TRANSPORT") return;
    if (off.current.has(id)) return;
    window.clearTimeout(unsaved.current.get(id)?.timer);
    unsaved.current.delete(id);
    setHeld((now) => new Set([...now].filter((each) => each !== id)));
    setRows((now) => now.filter(({ draft }) => draft.id !== id));
    setPlacing(null);
    notify(`${row.title} was already finished or deleted`);
  };

  // Closed, a ready draft is the panel's again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only what is open, and what is held, says so.
  useEffect(() => {
    if (held.size === 0) return;
    const open = openHere();
    const done = [...held].filter(
      (id) =>
        !open.has(id) && !unsaved.current.has(id) && !onItsWay.current.has(id),
    );
    if (done.length === 0) return;
    setHeld((now) => new Set([...now].filter((id) => !done.includes(id))));
    setRows((now) => now.filter(({ draft }) => !done.includes(draft.id)));
    refresh();
  }, [openedHere, held, landed]);

  /** The chooser's row: its own draft, over the list or in the pane. */
  const openReady = (draft: LoadedDraft) => {
    setHeld((now) => new Set(now).add(draft.id));
    setRows((now) =>
      now.some((row) => row.draft.id === draft.id)
        ? now
        : orderRows([...now, rowWith(draft, draft.imageUrl)]),
    );
    if (desktop) {
      setCardOn(false);
      setFollow(draft.id);
    } else setOpenId(draft.id);
  };

  /** A row's own press on the phone: what it asks, else its sheet. */
  const openAsked = (row: Row) => {
    feedback("press");
    if (row.kind === "which") setWhichId(row.draft.id);
    else if (row.kind === "failed") retake(row);
    else if (asksKind(row.draft)) setKindId(row.draft.id);
    else setOpenId(row.draft.id);
  };
  /** One the batch couldn't add (R-404): ready all the same, or a row here. */
  const openRefused = (draft: LoadedDraft) => {
    if (draft.need == null) {
      openReady(draft);
      return;
    }
    const row = rowWith(draft, draft.imageUrl);
    setPressed(null);
    setRows((now) =>
      now.some(({ draft: { id } }) => id === draft.id)
        ? now
        : orderRows([...now, row]),
    );
    if (desktop) {
      setCardOn(false);
      setFollow(draft.id);
    } else openAsked(row);
  };

  // A chip's drinks past the page that is loaded are read when it is pressed.
  const [chipPage, setChipPage] = useState<{
    of: string;
    next: string | null;
    busy: boolean;
  } | null>(null);
  const loadChip = async (of: NeedChip, from: string | null) => {
    setChipPage({ of: of.key, next: from, busy: true });
    // Another chip pressed meanwhile keeps its own place.
    const settle = (next: string | null) =>
      setChipPage((now) =>
        now?.of === of.key ? { of: of.key, next, busy: false } : now,
      );
    const { data } = await client
      .query(
        NeedsDetailsQuery,
        { cellarId: null, needs: [...of.needs], first: 100, after: from },
        { requestPolicy: "network-only" },
      )
      .toPromise();
    const page = unwrapResult(data?.toFinish, "ToFinishConnection");
    if (!page.ok) {
      notify("Couldn't load more", { tone: "error" });
      settle(from ?? "");
      return;
    }
    const { edges, pageInfo } = page.data;
    setRows((now) => {
      const seen = new Set(now.map((row) => row.draft.id));
      return orderRows([
        ...now,
        ...edges
          .filter(({ node }) => !seen.has(node.id) && !off.current.has(node.id))
          .map(({ node }) => rowWith(draftOf(node), node.imageUrl ?? null)),
      ]);
    });
    settle(pageInfo.hasNextPage ? (pageInfo.endCursor ?? null) : null);
  };
  const pressChip = (key: ChipKey | null) => {
    setPressed(key);
    const next = chips.find((each) => each.key === key);
    if (next !== undefined && cursor !== null && chipPage?.of !== key) {
      void loadChip(next, null);
    }
  };
  const chipMore =
    chip !== null && chipPage?.of === chip.key && chipPage.next !== null
      ? chipPage
      : null;

  /**
   * The count and the name typed here that no answer holds yet: still waiting,
   * or in a save on its way. They stand over what the server says (R-370).
   */
  const typedSince = (id: string): Typed =>
    Object.assign(
      {},
      ...(onItsWay.current.get(id) ?? []),
      unsaved.current.get(id)?.typed,
    );

  /** The server's own answer for a listed draft, in its row. */
  const take = (id: string, draft: LoadedDraft, imageUrl?: string | null) => {
    const now = withTyped(draft, typedSince(id));
    setRows((current) =>
      orderRows(
        current.map((r) =>
          r.draft.id === id
            ? rowWith(now, imageUrl ?? draft.imageUrl ?? r.imageUrl)
            : r,
        ),
      ),
    );
  };

  const drop = (id: string) => {
    setRows((current) => current.filter((r) => r.draft.id !== id));
    setCount((n) => Math.max(0, n - 1));
  };

  /** Whose toast is up: the draft added or deleted last. */
  const lastSaid = useRef<string | null>(null);

  /**
   * Add or delete a draft: its row leaves the list and the write goes at
   * once, so a reload or a link away never loses it (F-7, RESILIENCE-6).
   * `keepalive` lets the browser finish it after the page has gone. A
   * refusal puts the row back; so does Undo, which waits for the write to
   * land, so it can't be overtaken by it, then reverses it. One toast says it
   * all: what came of the write takes the place of what was said (R-99).
   */
  const takeOff = <T,>(
    row: Row,
    act: {
      said: string;
      /** Where the toast's View goes, beside Undo. */
      view?: string;
      write: (context: Partial<OperationContext>) => Promise<Landing<T>>;
      /** The draft as it comes back, when not as it was. */
      returns?: Row;
      /** What to say when it couldn't be reversed, else null. */
      reverse: (done: T, progress: UndoProgress) => Promise<Stuck | null>;
    },
  ) => {
    const id = row.draft.id;
    clearError(id);
    followFrom(id);
    const index = rows.findIndex((r) => r.draft.id === id);
    off.current.add(id);
    drop(id);
    setOpenId(null);
    // Whether the row is back on the list (Undo, or a refusal).
    let back = false;
    const restore = () => {
      if (back) return;
      back = true;
      off.current.delete(id);
      setRows((current) => {
        if (current.some((r) => r.draft.id === id)) return current;
        const next = [...current];
        next.splice(Math.min(index, next.length), 0, act.returns ?? row);
        return next;
      });
      setCount((n) => n + 1);
    };
    /** In this write's own toast, unless another one has taken its place. */
    const say = (words: string, options: NotifyOptions) =>
      notify(words, {
        ...options,
        ...(lastSaid.current === id ? { id: SAVE_TOAST } : {}),
      });
    const sent = act
      .write({ fetchOptions: { keepalive: true } })
      .then((landing) => {
        const undone = back;
        if ("refused" in landing) {
          restore();
          // Undone meanwhile, what never landed needs no word.
          if (!undone) {
            say(landing.refused, { tone: "error", ...landing.again });
          } else if (landing.unknown) {
            say(`${row.title} may still have been added`, { tone: "error" });
          }
        } else if ("finished" in landing) {
          const { finished } = landing;
          if (undone) {
            off.current.add(id);
            drop(id);
          }
          say(`${row.title} was already finished`, {
            actionLabel: "View",
            undo: () => navigate.push(finished),
          });
        }
        // The list and the count come from the server: read them again.
        refreshRef.current();
        return "done" in landing ? landing : null;
      });
    const { view } = act;
    // XA-4: how far Undo got, so that trying again finishes it.
    const progress: UndoProgress = {};
    const undo = () => {
      if (back) return;
      restore();
      undoing.current.add(id);
      void sent.then(async (done) => {
        const stuck =
          done === null ? null : await act.reverse(done.done, progress);
        undoing.current.delete(id);
        if (done === null) return;
        if (stuck !== null) {
          back = false;
          off.current.add(id);
          drop(id);
          notify(stuck.words, {
            tone: "error",
            ...(stuck.again ? { actionLabel: "Try again", undo } : {}),
          });
        }
        refreshRef.current();
      });
    };
    lastSaid.current = id;
    notify(act.said, {
      id: SAVE_TOAST,
      ...(view === undefined
        ? {}
        : {
            secondAction: {
              label: "View",
              onClick: () => navigate.push(view),
            },
          }),
      undo,
    });
  };

  const reopen = async (onboardingId: string): Promise<boolean> => {
    const { data } = await runReopen({ onboardingId });
    const reopened = unwrapResult(data?.reopenDraft, "ItemOnboarding");
    // R-308: a read whose close never landed is still on the list.
    return reopened.ok || neverADraft(reopened);
  };

  /**
   * CAPTURE-13: a new count, or a name typed in the pane, shows at once and is
   * kept a moment later, so it is still there whichever way the draft is left.
   * `Add` and the draft's other writes carry both themselves, so they drop one
   * still waiting.
   */
  const unsaved = useRef(
    new Map<string, { timer: number; draft: Draft; typed: Typed }>(),
  );
  const keeping = useRef<Promise<unknown>>(Promise.resolve());
  /** What each draft's saves not answered yet hold, the oldest first. */
  const onItsWay = useRef(new Map<string, readonly Typed[]>());
  const heldClosed = useRef((_id: string): boolean => false);
  heldClosed.current = (id) => held.has(id) && !openHere().has(id);
  const keepTyped = (id: string) => {
    const waiting = unsaved.current.get(id);
    if (waiting === undefined) return;
    window.clearTimeout(waiting.timer);
    unsaved.current.delete(id);
    const { typed } = waiting;
    onItsWay.current.set(id, [...(onItsWay.current.get(id) ?? []), typed]);
    const answered = () => {
      const left = (onItsWay.current.get(id) ?? []).filter((t) => t !== typed);
      if (left.length === 0) onItsWay.current.delete(id);
      else onItsWay.current.set(id, left);
    };
    keeping.current = keeping.current
      .then(() =>
        runSave(
          {
            input: changedInput(waiting.draft, {
              quantity: typed.quantity,
            }),
          },
          { fetchOptions: { keepalive: true } },
        ),
      )
      .then((result) => {
        answered();
        const saved = unwrapResult(result.data?.saveDraft, "ItemOnboarding");
        if (saved.ok) {
          take(id, draftOf(saved.data));
          // Ready, or not any more: the panel's numbers are the server's. A
          // draft closed meanwhile goes back to the panel, which reads them.
          if (
            many !== null &&
            (saved.data.need === null ||
              saved.data.need !== waiting.draft.need) &&
            !heldClosed.current(id)
          ) {
            refreshRef.current();
          }
          return;
        }
        const { name, quantity } = typed;
        notify(
          name === undefined
            ? "The count isn’t saved. Change it again."
            : quantity === undefined
              ? "The name isn’t saved. Change it again."
              : "The name and the count aren’t saved. Change them again.",
          { tone: "error" },
        );
      })
      .finally(() => {
        answered();
        setLanded((n) => n + 1);
      });
  };
  const dropTyped = (id: string) => {
    window.clearTimeout(unsaved.current.get(id)?.timer);
    unsaved.current.delete(id);
    return keeping.current;
  };
  const latestKeep = useRef(keepTyped);
  latestKeep.current = keepTyped;
  /** Names typed in the pane that the person isn't done with (R-347). */
  const naming = useRef(new Map<string, string>());
  /** Done with it: the name as it stands is theirs, and is saved so. */
  const nameDone = (id: string) => {
    const name = naming.current.get(id);
    if (name === undefined) return;
    naming.current.delete(id);
    const row = rows.find(({ draft }) => draft.id === id);
    if (row === undefined || off.current.has(id)) return;
    // Cleared, given another somewhere else, or confirmed with a kind.
    if (
      name.trim() !== "" &&
      name.trim() === row.fields.name &&
      !row.draft.confirmedFields.includes("name")
    ) {
      change(row, { name, nameDone: true });
    }
    keepTyped(id);
  };
  const latestDone = useRef(nameDone);
  latestDone.current = nameDone;
  // Closing the pane, or moving it on, leaves the name box too.
  const inPane = desktop && sel.paneOpen && !cardCurrent ? currentId : null;
  useEffect(
    () => () => {
      if (inPane !== null) latestDone.current(inPane);
    },
    [inPane],
  );
  useEffect(() => {
    const waiting = unsaved.current;
    return () => {
      for (const id of [...waiting.keys()]) latestKeep.current(id);
    };
  }, []);
  const change = (row: Row, now: Typed) => {
    const id = row.draft.id;
    const typed = { ...unsaved.current.get(id)?.typed, ...now };
    const draft: Draft = withTyped(row.draft, typed);
    setRows((current) =>
      current.map((r) => (r.draft.id === id ? rowWith(draft, r.imageUrl) : r)),
    );
    window.clearTimeout(unsaved.current.get(id)?.timer);
    unsaved.current.set(id, {
      draft,
      typed,
      timer: window.setTimeout(() => keepTyped(id), TYPED_SAVE_MS),
    });
  };
  const changeCount = (row: Row, quantity: number) => change(row, { quantity });

  /**
   * A finished draft comes back with its bottles out ({@link bringDraftBack}).
   * What to say when it couldn't, else null.
   */
  const comeBack = async (
    row: Row,
    cellarItemIds: readonly string[],
    awaitFiling: boolean,
    /** Where the bottles went. */
    cellarId: string | null = row.draft.cellarId,
    progress: UndoProgress = {},
    /** The batch they went in as: it takes them all out, named or not. */
    batchId?: string,
  ): Promise<Stuck | null> => {
    const { id } = row.draft;
    const reopenRow = async () => {
      if (!(await reopen(id))) {
        throw new UndoUnfinished(
          `${row.title} is out, but isn't back in To finish`,
        );
      }
    };
    try {
      if (
        cellarId === null ||
        (cellarItemIds.length === 0 && batchId === undefined)
      ) {
        // No bottles, but the drink it made goes with the batch.
        if (batchId !== undefined && (await undoAdd(batchId)) === null) {
          throw new UndoUnfinished("Not sure it came back out. Try again.");
        }
        await reopenRow();
        return null;
      }
      const stayed = await bringDraftBack({
        ...(batchId === undefined ? {} : { batchId }),
        takeBack: () =>
          batchId === undefined
            ? takeBack(cellarId, cellarItemIds, { awaitFiling })
            : undoAdd(batchId),
        reopen: reopenRow,
        keepCount: (quantity) => {
          // Shown now; a save that fails says so itself.
          changeCount(row, quantity);
          return true;
        },
        progress,
      });
      if (stayed !== null) notify(stayed);
      return null;
    } catch (error) {
      return {
        words:
          error instanceof Error
            ? error.message
            : `Couldn't take ${row.title} back out`,
        again: error instanceof UndoUnfinished,
      };
    }
  };

  /**
   * Land a draft (the sheet's `Add a bottle`, a row's `Add new`): one confirm
   * carries the edits and the count, onto the draft's own cellar. A draft with
   * none asks where first: `into` is the answer, null for no cellar, and then
   * no bottle is claimed (R-1). Undo takes those bottles back out and reopens
   * the draft. Something still blocking is refused in words.
   */
  /** R-98: adds of ours whose answer never came: a retry finds its own. */
  const unheard = useRef(new Set<string>());
  const add = (row: Row, edits: Edits, picked?: string | null) => {
    const plan = finishPlan(row.draft, edits);
    if (!plan.complete) {
      feedback("refuse");
      setError({
        id: row.draft.id,
        words: blockedWords(plan.needs, row.draft.itemType),
      });
      if (!desktop) setOpenId(row.draft.id);
      return;
    }
    const id = row.draft.id;
    // R-35: the answer to where stands for a retry, whose bottles may be in
    // there already.
    const into = picked === undefined ? intoOf(row) : picked;
    if (into === undefined) {
      feedback("press");
      setPlacing({ row, edits });
      return;
    }
    place(id, into);
    feedback("success");
    // What was typed and picked comes back with it, whatever came of the add.
    const { fields, confirmedFields, vintageAnswer } = plan.save;
    const returns = rowWith(
      {
        ...row.draft,
        draftFields: fields,
        confirmedFields,
        vintageAnswer,
        cellarId: into ?? row.draft.cellarId,
        noCellar: into === null,
        nameTyped: plan.nameTyped,
        detailsTyped: row.draft.detailsTyped === true || hasEdits(edits),
      },
      row.imageUrl,
    );
    const name = fields.name ?? row.title;
    takeOff<{
      readonly cellarItemIds: readonly string[];
      readonly batchId?: string | null;
    }>(row, {
      said: addedWords(name, into !== null, row.draft),
      returns,
      write: async (context) => {
        await dropTyped(id);
        const confirm = async () => {
          const result = await runConfirm(
            { onboardingId: id, input: confirmInput(plan, into) },
            context,
          );
          return unwrapResult(
            result.data?.confirmItemOnboarding,
            "ConfirmedItemOnboarding",
          );
        };
        let filed = await confirm();
        if (!filed.ok && filed.error.code === "TRANSPORT") {
          // R-96: it may have landed. Asked again it files nothing twice,
          // and says what it filed.
          unheard.current.add(id);
          filed = await confirm();
        }
        if (filed.ok) {
          const ours = unheard.current.delete(id);
          const { itemType, itemId, alreadyFinished } = filed.data;
          if (alreadyFinished && !ours) {
            return { finished: finishedHref({ type: itemType, itemId }) };
          }
          // LB28: what the drink didn't take, when the catalog had it.
          void readUnsaved(client, {
            onboardingId: id,
            item: { id: itemId, type: itemType },
            typed: typedOf(row.draft, plan),
          }).then(
            (unsaved) => sayUnsaved(itemType, unsaved),
            () => {},
          );
          return { done: filed.data };
        }
        const { code, reason } = filed.error;
        if (code === "TRANSPORT") {
          return {
            refused: `No answer yet. ${name} may not be added.`,
            again: {
              actionLabel: "Try again",
              // The try says how it went in this same toast.
              keepOnAction: true,
              undo: () => latestAdd.current(returns, {}, into),
            },
            unknown: true,
          };
        }
        if (reason === "SIGNED_OUT") {
          return {
            refused: SIGNED_OUT_MESSAGE,
            again: signInAgain(SIGNED_OUT_MESSAGE),
          };
        }
        if (
          into !== null &&
          (code === "NOT_FOUND" || code === "FORBIDDEN") &&
          (await readDraftNow(client, id).catch(() => null)) !== null
        ) {
          const words = addRefusedWords(code);
          refuseCellar(into);
          place(id, undefined);
          setError({ id, words });
          return {
            refused: words,
            again: {
              actionLabel: "Pick a cellar",
              undo: () => setPlacing({ row: returns, edits: {} }),
            },
          };
        }
        if (code === "VALIDATION") {
          // R-191: the item can't be made from what the draft holds.
          const words = `Couldn't add ${name}. Check it in Edit details.`;
          setError({ id, words });
          return {
            refused: desktop
              ? words.replace("Edit details", "More fields")
              : words,
          };
        }
        const inAlready =
          code === "CONFLICT"
            ? await findAlreadyAdded(readsSoon(client), id)
            : null;
        if (inAlready !== null) {
          return {
            refused: inAlready.message,
            // XA-3: finished somewhere else, it is not this page's to undo.
            ...(inAlready instanceof AlreadyAddedError
              ? { again: { undo: () => void alreadyAdded.undo(inAlready) } }
              : {}),
          };
        }
        return { refused: `Couldn't add ${name}` };
      },
      reverse: ({ cellarItemIds, batchId }, progress) =>
        comeBack(
          returns,
          cellarItemIds,
          true,
          into,
          progress,
          batchId ?? undefined,
        ),
    });
  };

  // LB31: its check-in makes the drink and finishes the draft; Undo takes
  // both back, and the draft with them.
  const finishing = useFinishCheckIn((row, { entryId, batchId }, known) => {
    // R-469: it may have been filed as a drink the catalog had.
    void keepCode(client, {
      onboardingId: row.draft.id,
      ...(known === undefined ? {} : { item: known }),
    });
    // R-510: checked in as a drink the catalog has, its draft is still open.
    if (known !== undefined) {
      void sendClose(client, row.draft.id);
      setWhichId(null);
    }
    takeOff(rows.find((r) => r.draft.id === row.draft.id) ?? row, {
      said: "Checked in",
      write: async () => ({ done: null }),
      reverse: async () => {
        try {
          if (batchId !== undefined) await undoNewCheckIn(client, batchId);
          else {
            const { data } = await removeCheckIn({ id: entryId });
            const gone = unwrapResult(
              data?.deleteDrinkLog,
              "DeletedDrinkLogPayload",
            );
            if (!gone.ok && gone.error.code !== "NOT_FOUND") {
              throw new Error(
                "Couldn’t undo that. You’re still checked in. Try again.",
              );
            }
          }
          if (known !== undefined) {
            await closeSettled(row.draft.id);
            if (!(await reopen(row.draft.id))) {
              return {
                words: "The draft isn’t back on To finish. Try again.",
                again: true,
              };
            }
          }
          return null;
        } catch (error) {
          return {
            words:
              error instanceof Error
                ? error.message
                : "You’re still checked in.",
            again: true,
          };
        }
      },
    });
  });
  const checkIn = ({ draft: { id } }: DraftRow, edits: Edits) => {
    const row = rows.find((r) => r.draft.id === id);
    if (row === undefined) return;
    const plan = finishPlan(row.draft, edits);
    if (!plan.complete) {
      feedback("refuse");
      setError({ id, words: blockedWords(plan.needs, row.draft.itemType) });
      return;
    }
    clearError(id);
    // The count and the name typed here are kept, checked in or not.
    keepTyped(id);
    finishing.checkIn(row, plan, keeping.current);
  };

  const checkInKnown = ({ draft: { id } }: DraftRow, drink: WhichOneRow) => {
    const row = rows.find((r) => r.draft.id === id);
    if (row !== undefined) finishing.checkInKnown(row, drink);
  };

  const latestAdd = useRef(add);
  latestAdd.current = add;

  /**
   * `Finish later`, or the sheet closed any other way: the draft stays in To
   * finish as it is. The sheet has no form (F-177, RA-2), and its Kind and
   * `Add to` choices are written when they are made, so nothing is sent.
   */
  const later = () => {
    if (openId !== null) clearError(openId);
    setOpenId(null);
  };

  // Left for Edit details (or anywhere): Next keeps this page's state while it
  // is hidden, so coming back would find the old sheet open with its old error.
  // Cleared as the page hides, not in the link's click: closing the sheet pops
  // its history entry, which could undo the navigation the click just started.
  useEffect(
    () => () => {
      setOpenId(null);
      setError(null);
    },
    [],
  );

  /**
   * F-65, F-7 (WALK-B-1): delete a draft. Undo is `reopenDraft`, which takes
   * a discarded draft back to To finish as it was.
   */
  const discard = (row: Row) =>
    takeOff(row, {
      said: "Draft deleted",
      write: async (context) => {
        const result = await runDiscard(
          { onboardingId: row.draft.id },
          context,
        );
        return unwrapResult(result.data?.discardDraft, "ItemOnboarding").ok
          ? { done: true }
          : { refused: `Couldn't delete ${row.title}` };
      },
      reverse: async () =>
        (await reopen(row.draft.id))
          ? null
          : { words: `Couldn't bring back ${row.title}`, again: true },
    });

  /**
   * F-4 / C-1: the kind picked in `What is it?`, or a Kind chip in the draft
   * sheet (F-177). It is written at once (`saveDraft` with `itemType`, which
   * ends `UNKNOWN_KIND`), so Add files it as that kind; then the draft sheet
   * shows it.
   */
  const pickKind = (row: Row, kind: ApiItemType, name?: string) => {
    setKindId(null);
    return rewrite(row, { itemType: kind, name });
  };

  /** F-177: `Add to` moves the draft to another cellar, or to none. */
  const moveTo = async (row: Row, cellarId: string | null) => {
    clearError(row.draft.id);
    place(row.draft.id, cellarId ?? null);
    // VH-11: no cellar is kept as a pick, over one nobody chose too.
    if (
      cellarId === row.draft.cellarId &&
      (cellarId !== null || row.draft.noCellar === true)
    ) {
      return;
    }
    return rewrite(row, { cellarId });
  };

  /** Write the draft's kind or cellar now, and keep its sheet open. */
  const rewrite = async (
    row: Row,
    patch: { itemType?: ApiItemType; cellarId?: string | null; name?: string },
  ) => {
    clearError(row.draft.id);
    const waiting = unsaved.current.get(row.draft.id)?.typed;
    await dropTyped(row.draft.id);
    const kind = patch.itemType ?? row.draft.itemType;
    // The desktop kind ask carries the name typed beside it (to-finish-kind).
    const plan = finishPlan(
      draftAs(row.draft, kind),
      patch.name === undefined ? {} : { name: patch.name },
    );
    // A kind goes with the details as that kind; a cellar goes alone.
    const details = patch.itemType !== undefined || plan.nameTyped;
    const { fields, confirmedFields, vintageAnswer } = plan.save;
    setSaving(true);
    const result = await runSave({
      input: {
        ...changedInput(row.draft, {
          quantity: waiting?.quantity,
          cellarId: patch.cellarId,
        }),
        ...(details
          ? {
              fields: { ...fields, noneOfThese: false },
              confirmedFields,
              vintageAnswer,
            }
          : {}),
        ...(patch.itemType === undefined ? {} : { itemType: patch.itemType }),
      },
    });
    setSaving(false);
    const saved = unwrapResult(result.data?.saveDraft, "ItemOnboarding");
    if (!saved.ok) {
      feedback("refuse");
      notify(
        saved.error.code === "TRANSPORT"
          ? "Not saved. Check your connection and try again."
          : "Not saved. Try again.",
        { tone: "error" },
      );
      return;
    }
    refresh();
    take(row.draft.id, draftOf(saved.data), row.imageUrl);
    // The phone reopens the draft sheet as that kind; the pane just redraws.
    if (!desktop) setOpenId(row.draft.id);
  };

  /**
   * F-5 (W1-6): `Retake` goes back to the camera, into the draft's cellar.
   * F-178 (no surprise): nothing is dropped on the tap. The camera is told
   * which draft the shot `replaces`, and discards it only once that shot
   * exists; closing the camera without one keeps the failed draft listed.
   * CAPTURE-11: `Try again` reads the photo it already has.
   */
  const retake = (row: Row) => {
    feedback("press");
    const again = waitsToRead(row.draft)
      ? failedDraftDoors(row.draft).retryHref
      : undefined;
    navigate.push(again ?? cameraHref(cellarParam(row.draft), row.draft.id));
  };

  /** One answer for a chip's drinks or one row, over what is typed already. */
  const answerMany = async (which: NeedChip | Row, answer: Answer) => {
    for (const id of [...unsaved.current.keys()]) keepTyped(id);
    await keeping.current;
    await finish.answer(
      "count" in which
        ? which
        : { ...which.draft, imageUrl: which.imageUrl ?? null },
      answer,
    );
  };

  /** The row in the pane, and focus on the first control of its body. */
  const intoPane = (id: string) => {
    setCardOn(false);
    sel.openPane(id);
    requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(
          '[data-slot="to-finish-body"] :is(input, button):not([disabled])',
        )
        ?.focus();
    });
  };

  /**
   * Desktop: a row's verb button. Replace photo and Add new act; Finish shows
   * the row in the pane and takes focus into it.
   */
  const doVerb = (row: Row) => {
    if (row.kind === "failed") return retake(row);
    if (row.kind === "new" && row.verb === "Add new") {
      add(row, {});
      return;
    }
    feedback("press");
    intoPane(row.draft.id);
  };

  /** Which one? answered with a look-alike: its bottles are in. */
  const whichAdded = (
    row: Row,
    filed: FiledCandidate,
    /** Where they went: the draft's cellar, or the one picked for it. */
    cellarId: string | null,
  ) => {
    const { item, cellarItemId } = filed;
    takeOff(row, {
      // Its bottles can be in without their ids: that read got lost.
      said: addedWords(item.name, (filed.count ?? 0) > 0, {
        itemType: item.type,
        quantity: filed.count,
      }),
      view: finishedHref({
        type: item.type,
        itemId: item.id,
        ...(cellarId === null || cellarItemId === undefined
          ? {}
          : { cellarId, cellarItemId }),
      }),
      write: async () => ({ done: filed }),
      reverse: ({ cellarItemIds, cellarItemId, batchId }, progress) =>
        comeBack(
          row,
          cellarItemIds ?? (cellarItemId === undefined ? [] : [cellarItemId]),
          false,
          cellarId,
          progress,
          batchId,
        ),
    });
  };

  /** Which one? was answered somewhere else, so its row is done here too. */
  const whichFinished = (row: Row) => {
    const { id } = row.draft;
    followFrom(id);
    off.current.add(id);
    drop(id);
    refresh();
  };

  /**
   * None of these: the row stays, as a draft to finish, holding
   * what the server kept of the read (R-101).
   */
  const whichNone = async (row: Row) => {
    const { id, displayName } = row.draft;
    const answer = await client
      .query(
        NeedsDetailsDraftQuery,
        { onboardingId: id },
        { requestPolicy: "network-only" },
      )
      .toPromise();
    const found = unwrapResult(answer.data?.itemOnboarding, "ItemOnboarding");
    take(
      id,
      found.ok
        ? draftOf(found.data)
        : {
            ...row.draft,
            draftFields: {
              ...(displayName === null ? {} : { name: displayName }),
              ...row.fields,
            },
            reason: "UNFINISHED",
          },
      row.imageUrl,
    );
    // It asks something else now, or is ready: the counts are the server's.
    if (many !== null) refresh();
  };

  const [morePage] = useQuery({
    query: NeedsDetailsQuery,
    variables: {
      cellarId: cellar?.id ?? null,
      ...(many === null ? {} : { needs: [...ANY_NEED] }),
      first: 100,
      after,
    },
    pause: after === null,
    requestPolicy: "network-only",
  });
  useEffect(() => {
    if (after === null || morePage.fetching) return;
    if (morePage.data === undefined && morePage.error === undefined) return;
    setAfter(null);
    const page = unwrapResult(morePage.data?.toFinish, "ToFinishConnection");
    if (!page.ok) {
      notify("Couldn't load more", { tone: "error" });
      return;
    }
    const more = page.data.edges.map(({ node }) =>
      rowWith(draftOf(node), node.imageUrl ?? null),
    );
    setRows((current) => {
      const seen = new Set(current.map((row) => row.draft.id));
      return orderRows([
        ...current,
        ...more.filter((row) => !seen.has(row.draft.id)),
      ]);
    });
    setCursor(
      page.data.pageInfo.hasNextPage
        ? (page.data.pageInfo.endCursor ?? null)
        : null,
    );
  }, [after, morePage]);

  const loadMore = () => {
    if (cursor === null || after !== null) return;
    feedback("press");
    setAfter(cursor);
  };

  const parent = cellar === null ? "/" : `/cellars/${cellar.id}/items`;
  const backLabel = `Back to ${cellar?.name ?? "Home"}`;
  // What stands over the list: a batch, and what is ready beside it.
  const { batch, live, state, refused, stopped } = finish;
  const refusedList = refused !== null && refused.drafts.length > 0 && (
    <RefusedDrafts
      refused={refused}
      tried={live.batch !== null && "stuck" in live.batch}
      onOpen={openRefused}
    />
  );
  const batchLine =
    batch !== null &&
    (state === "undone" ||
      (state === "done" && (showReady || !finish.watched)));
  const listEmpty =
    shownRows.length === 0 &&
    (desktop || reading.length === 0) &&
    menuMatches.length === 0;
  const empty =
    rows.length === 0 &&
    reading.length === 0 &&
    menuMatches.length === 0 &&
    !showReady &&
    batch === null &&
    stopped.batch === null &&
    (summary === null || summary.total === 0);
  // Rows added here since are off it too, before the server is read again.
  const total =
    finish.left === null
      ? count
      : Math.max(0, finish.left - initialCount + count);
  // R-524: a scan with matches is a row here and one of Home's count, but no
  // drink. Without the summary the count has them already.
  const words =
    many === null || menuMatches.length > 0 ? countLine : drinksLine;
  const toFinish = total + (many === null ? 0 : menuMatches.length);
  const meta =
    !failed && !empty && toFinish > 0
      ? words(toFinish, reading.length)
      : undefined;
  // The button pressed goes as the batch moves on: focus goes to what took
  // its place, unless the person has moved it since.
  const batchBox = useRef<HTMLDivElement>(null);
  const acted = useRef(false);
  useEffect(() => {
    if (!acted.current || state === null) return;
    const at = document.activeElement;
    if (at !== null && at !== document.body) return;
    batchBox.current?.focus({ preventScroll: true });
  }, [state]);
  const pressBatch = (act: () => Promise<void>) => {
    acted.current = true;
    void act();
  };
  const openCard = (byKeyboard: boolean) => {
    setCardOn(true);
    if (!byKeyboard) return;
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>('[data-slot="ready-pane"] button')
        ?.focus(),
    );
  };
  const addReady = async () => {
    acted.current = true;
    if (await finish.add()) setSheetOpen(false);
  };
  const none = finish.chosen.drinks === 0;
  const chooser = summary !== null && {
    title: chosenTitle(finish.chosen.drinks, summary.readyDrinks),
    none,
    onAll: () => finish.chooseAll(none),
    groups: finish.groups,
    failed: finish.groupsFailed,
    onRetry: finish.readGroups,
    cleared: new Set(finish.cleared.keys()),
    onSet: finish.choose,
    onOpen: openReady,
    note: <AddNoteLine note={finish.note} />,
    add: (
      <AddReady
        count={finish.chosen}
        busy={finish.adding}
        offline={!online}
        onAdd={() => void addReady()}
      />
    ),
  };
  /** The pick a row's own button asks for, under its pressed chip. */
  const pickOf = (row: Row): PickOf | null =>
    chip !== null && !held.has(row.draft.id) ? chip.pick : null;
  const sheetCellars =
    cellar === null || cellars.some((c) => c.id === cellar.id)
      ? cellars
      : [cellar, ...cellars];
  const paneRow =
    desktop && !failed && !cardCurrent ? (sel.selected ?? null) : null;

  const readingRow = (read: Reading) => (
    <li
      key={read.id}
      data-kind="reading"
      className="relative flex items-center gap-3 py-2.5 pr-3 pl-3 before:absolute before:top-0 before:right-0 before:left-[74px] before:h-px before:bg-edge first:before:hidden"
    >
      <DraftThumb
        imageUrl={read.photo}
        glyph={<Keyboard aria-hidden className="size-5 text-glyph" />}
        className="size-14 rounded-sm"
        sizes="56px"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="t-body truncate text-ink">Reading the label</span>
        <span className="t-cap text-ink-2">{whenLabel(null, now)}</span>
        <span
          role="progressbar"
          aria-label="Reading the label"
          className="relative block h-0.5 w-full overflow-hidden rounded-full bg-edge"
        >
          <span className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-ink-2 motion-safe:animate-pulse" />
        </span>
      </span>
    </li>
  );

  // R-421: a second tap where a row, a sheet's Add or the pane's stood is not
  // the next drink's. (Select's own `useSecondTap` is for a bar that gives way
  // to controls elsewhere on the page, which nothing here goes around.)
  const standing = [
    ...listed.map((row) => row.draft.id),
    paneRow?.draft.id,
    openId,
    whichId,
    kindId,
  ].join();

  return (
    <SteadyTaps layout={standing}>
      <div data-slot="to-finish" className="md:flex md:items-start">
        <Page data-slot="needs-details" className="md:mx-0 md:ml-4 md:min-w-0">
          {desktop && (
            <DesktopHeaderContent
              back={<DesktopBack href={parent} label={backLabel} />}
              title="To finish"
              meta={meta}
              actions={<CellarScope cellar={cellar} cellars={sheetCellars} />}
              search={{ placeholder: "Search To finish" }}
            />
          )}
          {!desktop && (
            <AppBar
              title="To finish"
              meta={meta}
              parent={parent}
              backLabel={backLabel}
              sticky
            />
          )}

          {failed ? (
            <ErrorState
              title="Couldn't load these"
              reason="Check your connection."
              action={
                <Button variant="ghost" onClick={() => router.refresh()}>
                  Try again
                </Button>
              }
            />
          ) : empty ? (
            <EmptyState
              illustration={
                <span className="flex size-24 items-center justify-center rounded-full bg-card">
                  <Success aria-hidden className="size-12" />
                </span>
              }
              title="Nothing to finish"
              // DSA-50: the desk board says it in three words and an outlined
              // Add; the phone keeps its line and the solid Add.
              {...(desktop
                ? {}
                : { description: "Everything you added has landed." })}
              action={
                <Button asChild variant={desktop ? "outline" : "default"}>
                  <Link href={cameraHref(cellar?.id)} underline="none">
                    {!desktop && <Add aria-hidden />}
                    Add an item
                  </Link>
                </Button>
              }
            />
          ) : (
            <>
              {batch !== null && (
                <div ref={batchBox} tabIndex={-1} className="outline-none">
                  {batchLine && (
                    <BatchLine
                      batch={batch}
                      busy={live.busy}
                      onUndo={() => pressBatch(live.undo)}
                      {...(batch.action === "CONFIRM_DRAFTS"
                        ? { onSee: () => setSeeing(batch.id) }
                        : {})}
                    />
                  )}
                  {!batchLine && (
                    <BatchPanel
                      batch={batch}
                      photos={
                        // The photos are the ready drafts', no import's.
                        finish.photos.length === 0 ||
                        batch.action !== "CONFIRM_DRAFTS" ? undefined : (
                          <ReadyPhotos
                            drafts={finish.photos}
                            total={batch.drinksTotal}
                          />
                        )
                      }
                      returned={finish.returned}
                      busy={live.busy}
                      problem={live.problem}
                      refused={refusedList || undefined}
                      onStop={() => pressBatch(live.stop)}
                      onUndo={() => pressBatch(live.undo)}
                      {...(finish.canRetry
                        ? { onResume: () => pressBatch(live.resume) }
                        : {})}
                      // LB44: a stopped one can be put away, last or not.
                      {...(state === "stopped"
                        ? { onDismiss: live.putAway }
                        : {})}
                      cellarHref={(id) => `/cellars/${id}/items`}
                    />
                  )}
                </div>
              )}
              {batchLine && refusedList && (
                <section
                  aria-label="Not added"
                  className="flex flex-col rounded-md bg-card px-4 py-2"
                >
                  <h2 className="t-head pt-2 text-ink">These didn’t go in</h2>
                  {refusedList}
                </section>
              )}
              {/* LB26: stopped before the last one, with some left. */}
              {stopped.batch !== null &&
                (batchState(stopped.batch) === "done" ||
                batchState(stopped.batch) === "undone" ? (
                  <BatchLine
                    batch={stopped.batch}
                    busy={stopped.busy}
                    onUndo={() => void stopped.undo()}
                    onDismiss={stopped.dismiss}
                    {...(stopped.batch.action === "CONFIRM_DRAFTS"
                      ? { onSee: () => setSeeing(stopped.batch?.id ?? null) }
                      : {})}
                  />
                ) : (
                  <BatchPanel
                    batch={stopped.batch}
                    earlier
                    returned
                    busy={stopped.busy}
                    problem={stopped.problem}
                    onStop={() => void stopped.stop()}
                    onUndo={() => void stopped.undo()}
                    {...(stopped.canResume
                      ? { onResume: () => void stopped.resume() }
                      : {})}
                    onDismiss={stopped.dismiss}
                    cellarHref={(id) => `/cellars/${id}/items`}
                  />
                ))}
              {batchLine && live.problem !== null && (
                <p role="alert" className="t-cap m-0 text-danger">
                  {live.problem}
                </p>
              )}
              {showReady &&
                summary !== null &&
                (desktop ? (
                  <ReadyCard
                    summary={summary}
                    chosen={finish.chosen}
                    photos={finish.photos}
                    selected={cardCurrent}
                    onOpen={openCard}
                  />
                ) : (
                  chip === null && (
                    <ReadyPanel
                      summary={summary}
                      chosen={finish.chosen}
                      cleared={finish.cleared}
                      photos={finish.photos}
                      busy={finish.adding}
                      offline={!online}
                      note={finish.note}
                      onChoose={() => {
                        feedback("press");
                        setSheetOpen(true);
                      }}
                      onAdd={() => void addReady()}
                    />
                  )
                ))}
              {chips.length > 0 && (
                <NeedChips
                  chips={chips}
                  pressed={chip?.key ?? null}
                  onPress={pressChip}
                />
              )}
              {chip !== null && (
                <NeedHead
                  chip={chip}
                  busy={finish.setting}
                  offline={!online}
                  onPick={() => {
                    if (chip.pick !== null) {
                      setPicking({ pick: chip.pick, which: chip });
                    }
                  }}
                />
              )}
              {/* `list-none` drops the list role in WebKit and in the outline;
                say it, so "To finish" stays a named list. */}
              {!listEmpty && (
                <ul
                  // biome-ignore lint/a11y/noRedundantRoles: see above
                  role="list"
                  aria-label="To finish"
                  className="m-0 flex list-none flex-col overflow-hidden rounded-lg bg-card p-0"
                >
                  {[...asking, null, ...failedRows].map((row) =>
                    row === null ? (
                      (chip === null ? menuMatches : []).map((match) => (
                        <li
                          key={`scan-${match.menuScanId}`}
                          data-kind="menu-matches"
                          className={ROW_LI}
                        >
                          <Link
                            href={menuMatchHref(match)}
                            underline="none"
                            data-slot="draft-row"
                            aria-label={menuMatchAria(
                              match,
                              whenLabel(match.latestAt, now),
                            )}
                            onClick={() => feedback("press")}
                            className={cn(ROW_BODY, "pr-3")}
                          >
                            <DraftThumb
                              glyph={
                                <MenuGlyph
                                  aria-hidden
                                  className="size-6 text-glyph"
                                />
                              }
                              className="size-14 rounded-sm"
                              sizes="56px"
                            />
                            <span className="flex min-w-0 flex-1 flex-col">
                              <span className="t-body line-clamp-2 text-ink">
                                {menuMatchTitle(match)}
                              </span>
                              <span
                                data-slot="draft-status"
                                className="t-cap font-semibold text-ink"
                              >
                                {statusLine(
                                  "Menu",
                                  whenLabel(match.latestAt, now),
                                )}
                              </span>
                            </span>
                            <span
                              aria-hidden
                              className={
                                desktop
                                  ? // FR-1: on the desk every row's verb is outlined.
                                    cn(
                                      buttonVariants({ variant: "outline" }),
                                      "h-11 shrink-0 px-3.5",
                                    )
                                  : VERB
                              }
                            >
                              Confirm
                            </span>
                          </Link>
                        </li>
                      ))
                    ) : (
                      <li
                        key={row.draft.id}
                        data-kind={row.kind}
                        data-selected={
                          desktop &&
                          !cardCurrent &&
                          sel.selectedId === row.draft.id
                            ? byKeyboard
                              ? "keyboard"
                              : "pointer"
                            : undefined
                        }
                        className={cn(
                          ROW_LI,
                          desktop && "hover:bg-raised",
                          "data-selected:z-10 data-selected:bg-raised data-selected:before:hidden",
                          // DESK-21: drawn over the row, whose own button fills when focused.
                          "data-selected:after:pointer-events-none data-selected:after:absolute data-selected:after:inset-0 data-selected:after:rounded-[inherit] data-selected:after:ring-2 data-selected:after:ring-ink data-selected:after:ring-inset data-[selected=keyboard]:after:ring-act-ink",
                        )}
                      >
                        <RowBody
                          row={row}
                          now={now}
                          desktop={desktop}
                          picked={pickOf(row) !== null}
                          {...(desktop
                            ? {
                                selected:
                                  !cardCurrent &&
                                  sel.selectedId === row.draft.id,
                                rowRef: sel.rowProps(row.draft.id).ref,
                              }
                            : {})}
                          onOpen={(event) => {
                            if (desktop) {
                              // DESK-20: J leaves focus on the row, so Enter is
                              // this button's own click, with no pointer.
                              if (event.detail === 0) {
                                intoPane(row.draft.id);
                                return;
                              }
                              pointAt(row.draft.id);
                              sel.openPane(row.draft.id);
                              return;
                            }
                            openAsked(row);
                          }}
                        />
                        {pickOf(row) !== null ? (
                          <Button
                            variant="outline"
                            data-slot="draft-pick"
                            aria-haspopup="dialog"
                            aria-label={`${PICK_WORDS[pickOf(row) ?? "year"]} for ${row.title}`}
                            disabled={!online || finish.setting}
                            onClick={() => {
                              feedback("press");
                              const pick = pickOf(row);
                              if (pick !== null)
                                setPicking({ pick, which: row });
                            }}
                            className="my-auto mr-3 px-2.5"
                          >
                            {PICK_WORDS[pickOf(row) ?? "year"]}
                            <ChevronDown aria-hidden />
                          </Button>
                        ) : desktop ? (
                          // Add-desktop `to-finish`: every row carries its verb,
                          // outlined (FR-1); Replace photo for a failed one (A89).
                          <Button
                            variant="outline"
                            data-slot="draft-verb"
                            aria-label={deskVerbAria(row)}
                            onClick={() => {
                              pointAt(row.draft.id);
                              doVerb(row);
                            }}
                            className="my-auto mr-2 h-11 shrink-0 px-3.5"
                          >
                            {deskVerb(row)}
                          </Button>
                        ) : (
                          row.kind === "new" &&
                          row.verb === "Add new" && (
                            <button
                              type="button"
                              data-slot="draft-verb"
                              aria-label={verbAria(row)}
                              onClick={() => add(row, {})}
                              className={cn(VERB, "mr-3")}
                            >
                              Add new
                            </button>
                          )
                        )}
                      </li>
                    ),
                  )}
                  {!desktop && chip === null && reading.map(readingRow)}
                </ul>
              )}

              {chip === null
                ? cursor !== null && (
                    <ShowMore pending={loadingMore} onClick={loadMore} />
                  )
                : chipMore !== null && (
                    <ShowMore
                      pending={chipMore.busy}
                      onClick={() => {
                        if (chipMore.busy) return;
                        feedback("press");
                        void loadChip(chip, chipMore.next || null);
                      }}
                    />
                  )}

              {/* Add-desktop `to-finish`: the reads in flight, apart. */}
              {desktop && reading.length > 0 && (
                <section
                  aria-labelledby="to-finish-reading"
                  className="flex flex-col gap-2"
                >
                  <h2
                    id="to-finish-reading"
                    className="t-cap m-0 flex gap-2 font-semibold text-ink-2"
                  >
                    Reading
                    <span className="tabular">{reading.length}</span>
                  </h2>
                  <ul className="m-0 flex list-none flex-col overflow-hidden rounded-lg bg-card p-0">
                    {reading.map(readingRow)}
                  </ul>
                </section>
              )}
            </>
          )}
        </Page>

        {desktop && cardCurrent && chooser !== false && !failed && (
          <div className="sticky -top-4 -my-4 -mr-4 ml-auto h-[calc(100dvh-4.75rem)] shrink-0 pl-4">
            <ChooserPane
              {...chooser}
              sub={summary === null ? null : catalogWords(summary)}
            />
          </div>
        )}
        {!desktop && chooser !== false && (
          <ChooserSheet
            {...chooser}
            open={sheetOpen}
            onOpenChange={setSheetOpen}
          />
        )}
        {many !== null && (
          <PickSheet
            pick={picking?.pick ?? null}
            subject={
              picking === null
                ? ""
                : "count" in picking.which
                  ? drinks(picking.which.count)
                  : picking.which.title
            }
            sureKind={
              picking === null || "count" in picking.which
                ? null
                : sureKind(picking.which.draft)
            }
            cellars={addable}
            onOpenChange={(open) => {
              if (!open) setPicking(null);
            }}
            onAnswer={(answer) => {
              if (picking === null) return;
              const { which } = picking;
              setPicking(null);
              void answerMany(which, answer);
            }}
          />
        )}
        <StayedDialog batchId={seeing} onClose={() => setSeeing(null)} />

        {paneRow !== null && (
          // CAPTURE-49: up over the scroller's padding, which sticky keeps to.
          <div className="sticky -top-4 -my-4 -mr-4 ml-auto h-[calc(100dvh-4.75rem)] shrink-0 pl-4">
            <ToFinishPane
              row={paneRow}
              open={sel.paneOpen}
              onClose={sel.closePane}
              saving={saving}
              error={errorOf(paneRow)}
              onAdd={(row, edits) => {
                const target = rows.find((r) => r.draft.id === row.draft.id);
                if (target !== undefined) add(target, edits);
              }}
              onCheckIn={checkIn}
              onCheckInKnown={checkInKnown}
              onKind={(row, kind, name) => {
                const target = rows.find((r) => r.draft.id === row.draft.id);
                if (target !== undefined) void pickKind(target, kind, name);
              }}
              onRetake={(row) => retake(row)}
              onAdded={whichAdded}
              onFinished={whichFinished}
              onCellarRefused={refuseCellar}
              onNoneOfThese={whichNone}
              cellars={addable}
              into={intoOf(paneRow)}
              onCellar={(row, cellarId) => {
                const target = rows.find((r) => r.draft.id === row.draft.id);
                if (target !== undefined) void moveTo(target, cellarId);
              }}
              onCount={changeCount}
              onName={(row, name) => {
                naming.current.set(row.draft.id, name);
                change(row, { name, nameDone: false });
              }}
              onNameDone={(row) => nameDone(row.draft.id)}
              onDelete={(row) => {
                const target = rows.find((r) => r.draft.id === row.draft.id);
                if (target !== undefined) discard(target);
              }}
            />
          </div>
        )}

        {whichRow !== null && (
          <WhichOneSheet
            onboardingId={whichRow.draft.id}
            open
            onOpenChange={(open) => {
              if (!open && !finishing.up) setWhichId(null);
            }}
            cellarId={whichRow.draft.cellarId}
            {...(whichRow.imageUrl ? { photo: whichRow.imageUrl } : {})}
            // R-197: no cellar, already picked, isn't asked again.
            {...(whichRow.draft.noCellar === true ? {} : { cellars: addable })}
            onAdded={(filed, into) => whichAdded(whichRow, filed, into)}
            onFinished={() => whichFinished(whichRow)}
            {...(whichRow.draft.place?.waits === true
              ? { onCheckIn: (drink) => checkInKnown(whichRow, drink) }
              : {})}
            onCellarRefused={refuseCellar}
            onNoneOfThese={() => {
              // Back from its form finds it here still, as a draft to finish.
              void whichNone(whichRow);
              navigate.push(`/add?draft=${whichRow.draft.id}`);
            }}
            onDelete={() => {
              setWhichId(null);
              discard(whichRow);
            }}
          />
        )}

        {kindRow !== null && (
          <KindSheet
            open
            onOpenChange={(open) => {
              if (!open) setKindId(null);
            }}
            {...(kindRow.imageUrl ? { photo: kindRow.imageUrl } : {})}
            // An imported row had no label to read.
            {...(kindRow.draft.imageId === null ? { from: null } : {})}
            {...(kindRow.fields.name ? { name: kindRow.fields.name } : {})}
            onPick={(kind) => void pickKind(kindRow, kind)}
            onDelete={() => {
              setKindId(null);
              discard(kindRow);
            }}
          />
        )}

        <AddToSheet
          open={placing !== null}
          onOpenChange={(open) => {
            if (!open) setPlacing(null);
          }}
          cellars={cellars.length === 0 ? sheetCellars : addable}
          value={undefined}
          onPick={(cellarId) => {
            setPlacing(null);
            if (placing !== null) add(placing.row, placing.edits, cellarId);
          }}
        />

        <FinishOneSheet
          row={openRow}
          cellars={addable}
          into={openRow === null ? undefined : intoOf(openRow)}
          saving={saving}
          error={errorOf(openRow)}
          onAdd={(row, edits, into) => {
            const target = rows.find((r) => r.draft.id === row.draft.id);
            if (target !== undefined) add(target, edits, into);
          }}
          onCheckIn={checkIn}
          covered={finishing.up}
          onLater={later}
          onDelete={(row) => {
            const target = rows.find((r) => r.draft.id === row.draft.id);
            if (target !== undefined) discard(target);
          }}
          onKind={(row, kind) => {
            const target = rows.find((r) => r.draft.id === row.draft.id);
            if (target !== undefined) void pickKind(target, kind);
          }}
          onCount={changeCount}
          onCellar={(row, cellarId) => {
            const target = rows.find((r) => r.draft.id === row.draft.id);
            if (target !== undefined) void moveTo(target, cellarId);
          }}
        />
        {finishing.sheet}
      </div>
    </SteadyTaps>
  );
}

/** Desktop rows' verb: Replace photo for a failed read (A89). */
const deskVerb = (row: DraftRow): string =>
  row.kind === "failed" && !waitsToRead(row.draft) ? "Replace photo" : row.verb;

/** Its accessible name (Add-desktop Accessibility, "Row verb"). */
const deskVerbAria = (row: DraftRow): string =>
  waitsToRead(row.draft)
    ? verbAria(row)
    : row.kind === "failed"
      ? "Replace photo, too blurry to read"
      : row.verb === "Add new"
        ? `Add new · ${row.title}`
        : `Finish ${row.title}`;

/**
 * Add-desktop header's cellar scope (`Home Cellar ▾`): the cellar popover,
 * narrowing To finish to one cellar or none (`?cellar=`).
 */
function CellarScope({
  cellar,
  cellars,
}: {
  cellar: { id: string; name: string } | null;
  cellars: readonly DraftCellar[];
}) {
  const navigate = useNavigate();
  const ALL = "all";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          data-slot="to-finish-scope"
          aria-label={`${cellar?.name ?? "All cellars"}, change cellar`}
        >
          {cellar?.name ?? "All cellars"}
          <ChevronDown aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuRadioGroup
          value={cellar?.id ?? ALL}
          onValueChange={(value) => {
            feedback("detent");
            navigate.push(
              value === ALL
                ? "/to-finish"
                : `/to-finish?cellar=${encodeURIComponent(value)}`,
            );
          }}
        >
          <DropdownMenuRadioItem value={ALL}>All cellars</DropdownMenuRadioItem>
          {cellars.map((c) => (
            <DropdownMenuRadioItem key={c.id} value={c.id}>
              {c.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * One To finish row's body (Add-bottle `.frow`): a 56 px photo (a keyboard
 * glyph for a typed draft, blurred for a failed one), the name, one meta
 * line, the status line, and — on a row whose body does what its verb does —
 * the teal verb. On the phone every row opens a sheet (Retake goes to the
 * camera); from `md` up the body selects the row and the pane shows it, and
 * the verb is its own outlined button.
 */
function RowBody({
  row,
  now,
  desktop = false,
  picked = false,
  selected = false,
  rowRef,
  onOpen,
}: {
  row: Row;
  now: number | null;
  desktop?: boolean;
  /** Under a chip with a pick: the button beside it says what is missing. */
  picked?: boolean;
  selected?: boolean;
  rowRef?: (element: HTMLElement | null) => void;
  onOpen: (event: ReactMouseEvent) => void;
}) {
  const failed = row.kind === "failed";
  const bad = failed && !waitsToRead(row.draft);
  const verbInBody =
    !desktop && !picked && !(row.kind === "new" && row.verb === "Add new");
  const content = (
    <>
      <DraftThumb
        imageUrl={row.imageUrl}
        blurred={bad}
        glyph={
          row.draft.imageId === null ? (
            <Keyboard aria-hidden className="size-5 text-glyph" />
          ) : (
            <TypeGlyph
              type={row.draft.itemType}
              className="size-6 text-glyph"
            />
          )
        }
        className="size-14 rounded-sm"
        sizes="56px"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        {/* F-82: spaces between the spans, so the row's text reads "title New
            · 5 days ago", not "titleNew", for axe and voice control alike. */}
        <span className="t-body line-clamp-2 text-ink">{row.title}</span>{" "}
        {row.detail !== "" && (
          <>
            <span className="t-cap flex items-center gap-1 text-ink-2">
              {row.kindKnown && (
                <TypeGlyph
                  type={row.draft.itemType}
                  className="size-4 shrink-0 text-glyph"
                />
              )}
              <span className="min-w-0 truncate">{row.detail}</span>
            </span>{" "}
          </>
        )}
        <span
          data-slot="draft-status"
          className={cn(
            "t-cap flex items-center gap-1 font-semibold",
            bad ? "text-danger" : "text-ink",
          )}
        >
          {bad && <ErrorIcon aria-hidden className="size-3.5 shrink-0" />}
          {picked
            ? whenLabel(row.draft.updatedAt, now)
            : statusLine(row.status, whenLabel(row.draft.updatedAt, now))}
        </span>
      </span>{" "}
      {verbInBody && (
        <span aria-hidden className={VERB}>
          {row.verb}
        </span>
      )}
    </>
  );
  const className = cn(ROW_BODY, "pr-3");
  // W1-9 (FR-11): one name per row, in the board's words. Every row opens a
  // sheet (the kind ask, the draft, Which one?) except Retake, which goes to
  // the camera. On desktop the row is the list's selection (aria-current).
  return (
    <button
      ref={rowRef}
      type="button"
      data-slot="draft-row"
      aria-haspopup={failed || desktop ? undefined : "dialog"}
      aria-current={desktop && selected ? "true" : undefined}
      aria-label={rowAria(
        row,
        whenLabel(row.draft.updatedAt, now),
        verbInBody ? row.verb : undefined,
      )}
      onClick={onOpen}
      className={className}
    >
      {content}
    </button>
  );
}

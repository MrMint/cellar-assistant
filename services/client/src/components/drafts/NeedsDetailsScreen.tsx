"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { stringifyDocument, useMutation, useQuery } from "urql";
import { AppBar } from "@/components/app/AppBar";
import { EmptyState, ErrorState } from "@/components/app/EmptyState";
import {
  Add,
  ChevronDown,
  ChevronLeft,
  ErrorIcon,
  Keyboard,
  Success,
} from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import {
  type KeyGroup,
  useAppKey,
  usePageKeys,
} from "@/components/app/overlays/app-keys";
import { openLayers } from "@/components/app/overlays/layers";
import { useListSelection } from "@/components/app/overlays/list-selection";
import { Page } from "@/components/app/Page";
import { ShowMore } from "@/components/app/ShowMore";
import { TypeGlyph } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import { captureDrafts } from "@/components/capture/drafts";
import { KindSheet } from "@/components/capture/which-one/KindSheet";
import { WhichOneSheet } from "@/components/capture/which-one/WhichOneSheet";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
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
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { GRAPHQL_PROXY_PATH } from "@/lib/api/endpoints";
import { ReopenDraftMutation } from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { now as clockNow } from "@/lib/clock";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { DraftThumb } from "./DraftThumb";
import {
  blockedWords,
  type DraftCellar,
  FinishOneSheet,
} from "./FinishOneSheet";
import { MenuGlyph } from "./glyphs";
import type { LoadedDraft } from "./load";
import {
  confirmInput,
  countLine,
  type Draft,
  type DraftRow,
  type Edits,
  type FinishPlan,
  finishPlan,
  type MenuMatch,
  menuMatchAria,
  menuMatchHref,
  menuMatchTitle,
  orderRows,
  rowAria,
  rowOf,
  statusLine,
  verbAria,
  whenLabel,
} from "./needs";
import {
  ConfirmNeedsDetailsDraftMutation,
  DiscardNeedsDetailsDraftMutation,
  NeedsDetailsQuery,
  SaveNeedsDetailsDraftMutation,
} from "./queries";
import { ToFinishPane } from "./ToFinishPane";

type Row = DraftRow & { imageUrl?: string | null };

/**
 * An added draft waiting out its Undo before it is filed as a bottle. A
 * deleted one is not held: it is discarded at once (F-7).
 */
type Pending = {
  readonly row: Row;
  readonly plan: FinishPlan;
  readonly index: number;
};

/** A label still being read on this device (the capture store). */
type Reading = { readonly id: string; readonly photo: string | null };

const SAVE_TOAST = "to-finish-save";

/**
 * A pending add sent as the page goes, outside urql (its exchanges start the
 * request too late for an unloading page): a same-origin, cookie-authed POST,
 * as a beacon so the browser finishes it. Deletes never get here: F-7 sends
 * each one the moment it is made.
 */
const sendOnLeave = (id: string, plan: FinishPlan): void => {
  const body = JSON.stringify({
    query: stringifyDocument(ConfirmNeedsDetailsDraftMutation),
    operationName: "ConfirmNeedsDetailsDraft",
    variables: { onboardingId: id, input: confirmInput(plan) },
  });
  // A beacon is the browser's own way to send as the page goes; where it
  // is missing or refused, a `keepalive` fetch.
  const queued =
    typeof navigator.sendBeacon === "function" &&
    navigator.sendBeacon(
      GRAPHQL_PROXY_PATH,
      new Blob([body], { type: "application/json" }),
    );
  if (queued) return;
  void fetch(GRAPHQL_PROXY_PATH, {
    method: "POST",
    keepalive: true,
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body,
  }).catch(() => undefined);
};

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
  if (cellarId) query.set("cellar", cellarId);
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
 * says `Added <name> · Undo`; a draft is filed only when its Undo runs out, so
 * Undo never has to delete a bottle.
 */
export function NeedsDetailsScreen({
  cellar,
  cellars = [],
  count: initialCount,
  drafts,
  endCursor,
  failed,
  menuMatches = [],
}: {
  cellar: { id: string; name: string } | null;
  /** The viewer's cellars a draft can go into (the sheet's `Adding to`). */
  cellars?: readonly DraftCellar[];
  count: number;
  drafts: readonly LoadedDraft[];
  endCursor: string | null;
  failed: boolean;
  /** L73: the viewer's scans with matches to confirm (every-cellar view). */
  menuMatches?: readonly MenuMatch[];
}) {
  const now = useMountedNow();
  const [, runSave] = useMutation(SaveNeedsDetailsDraftMutation);
  const [, runConfirm] = useMutation(ConfirmNeedsDetailsDraftMutation);
  const [, runDiscard] = useMutation(DiscardNeedsDetailsDraftMutation);
  const [, runReopen] = useMutation(ReopenDraftMutation);
  const router = useRouter();
  const navigate = useNavigate();
  // A ref: a new router object must not re-run the leave-the-page effect.
  const routerRef = useRef(router);
  routerRef.current = router;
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(endCursor);
  // "Show more" asks for the page after this cursor; null when not asking.
  const [after, setAfter] = useState<string | null>(null);
  const loadingMore = after !== null;
  const pending = useRef(new Map<string, Pending>());

  // Add-desktop `to-finish` (DSA-48, MC-sel): from `md` up the list keeps a
  // selection and the 440 pane beside it, in place of the phone's sheets.
  const desktop = useMediaQuery(breakpointUp("md"));
  const asking = useMemo(
    () => rows.filter((row) => row.kind !== "failed"),
    [rows],
  );
  const failedRows = useMemo(
    () => rows.filter((row) => row.kind === "failed"),
    [rows],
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
  useEffect(() => {
    if (selectedId === null) return;
    setByKeyboard(!pointed.current);
    pointed.current = false;
  }, [selectedId]);
  const pointAt = (id: string) => {
    if (id !== sel.selectedId) pointed.current = true;
    setByKeyboard(false);
  };
  // Two panes from the first paint: the first row is selected and shown.
  const opened = useRef(false);
  const { openPane } = sel;
  useEffect(() => {
    if (!desktop || opened.current) return;
    const first = listed[0];
    if (first === undefined) return;
    opened.current = true;
    pointed.current = true;
    openPane(first.draft.id);
  }, [desktop, listed, openPane]);
  // A row that leaves (added, deleted, answered) hands the pane to the next.
  const [follow, setFollow] = useState<string | null>(null);
  useEffect(() => {
    if (follow === null) return;
    setFollow(null);
    if (!listed.some((row) => row.draft.id === follow)) return;
    pointed.current = true;
    openPane(follow);
  }, [follow, listed, openPane]);
  const followFrom = (id: string) => {
    if (!desktop || sel.selectedId !== id) return;
    const at = listed.findIndex((row) => row.draft.id === id);
    const next = listed[at + 1] ?? listed[at - 1];
    setFollow(next === undefined ? null : next.draft.id);
  };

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
          routerRef.current.refresh();
        });
    }
    return () => {
      live = false;
    };
  }, []);

  const putBack = useCallback((entry: Omit<Pending, "plan">) => {
    setRows((current) => {
      if (current.some((row) => row.draft.id === entry.row.draft.id)) {
        return current;
      }
      const next = [...current];
      next.splice(Math.min(entry.index, next.length), 0, entry.row);
      return next;
    });
    setCount((n) => n + 1);
  }, []);

  /**
   * File one added draft whose Undo ran out. A refusal puts its row back.
   */
  const confirm = useCallback(
    (id: string) => {
      const entry = pending.current.get(id);
      if (entry === undefined) return;
      pending.current.delete(id);
      const { plan } = entry;
      void runConfirm({
        onboardingId: id,
        input: confirmInput(plan),
      }).then((result) => {
        const filed = unwrapResult(
          result.data?.confirmItemOnboarding,
          "ConfirmedItemOnboarding",
        );
        if (!filed.ok) {
          putBack(entry);
          notify(`Couldn't add ${entry.row.title}`, { tone: "error" });
        }
      });
    },
    [runConfirm, putBack],
  );

  const confirmAll = useCallback(() => {
    for (const id of Array.from(pending.current.keys())) confirm(id);
  }, [confirm]);

  /**
   * The page is going (a reload, a link away, the tab shut) with an add's
   * Undo still running. A write through the urql client never left the page,
   * so each pending add is sent here, at once, as a beacon, which the browser
   * lets outlive the page. Deletes are not pending: see `discard`.
   */
  const flushOnLeave = useCallback(() => {
    for (const [id, entry] of Array.from(pending.current)) {
      pending.current.delete(id);
      sendOnLeave(id, entry.plan);
    }
  }, []);

  // Leaving the page (or the tab) never loses an added draft.
  useEffect(() => {
    window.addEventListener("pagehide", flushOnLeave);
    return () => {
      window.removeEventListener("pagehide", flushOnLeave);
      confirmAll();
    };
  }, [confirmAll, flushOnLeave]);

  /**
   * Take an added row off the list until its Undo runs out. One toast at a
   * time, so the last one's Undo ends here.
   */
  const setAside = (row: Row, plan: FinishPlan, message: string) => {
    confirmAll();
    followFrom(row.draft.id);
    const index = rows.findIndex((r) => r.draft.id === row.draft.id);
    pending.current.set(row.draft.id, { row, plan, index });
    setRows((current) => current.filter((r) => r.draft.id !== row.draft.id));
    setCount((n) => Math.max(0, n - 1));
    setOpenId(null);
    const id = row.draft.id;
    notify(message, {
      id: SAVE_TOAST,
      undo: () => {
        const entry = pending.current.get(id);
        pending.current.delete(id);
        if (entry !== undefined) putBack(entry);
      },
      onAutoClose: () => confirm(id),
      onClose: () => confirm(id),
    });
  };

  /**
   * Land a draft (the sheet's `Add a bottle`, a row's `Add new`). Nothing is
   * written until Undo runs out: then one confirm carries the edits, onto the
   * draft's own cellar. Something still blocking is refused in words.
   */
  const add = (row: Row, edits: Edits) => {
    const plan = finishPlan(row.draft, edits);
    if (!plan.complete) {
      feedback("refuse");
      setError(blockedWords(plan.needs));
      if (!desktop) setOpenId(row.draft.id);
      return;
    }
    feedback("success");
    setError(null);
    const name = plan.save.fields.name ?? row.title;
    setAside(row, plan, `Added ${name}`);
  };

  /**
   * `Finish later`, or the sheet closed any other way: the draft stays in To
   * finish as it is. The sheet has no form (F-177, RA-2), and its Kind and
   * `Adding to` choices are written when they are made, so nothing is sent.
   */
  const later = () => {
    setOpenId(null);
    setError(null);
  };

  /**
   * F-65, F-7 (WALK-B-1): delete a draft. `discardDraft` is sent the moment
   * the person deletes, so nothing is pending when the page goes (two quick
   * deletes and a reload used to lose the second, whose discard waited on its
   * toast). Undo is `reopenDraft`, which takes a discarded draft back to To
   * finish as it was; it waits for the discard to land, so it cannot be
   * overtaken by it.
   */
  const discard = (row: Row) => {
    // The sheet's Button gives the press cue.
    setError(null);
    // One toast at a time: an add whose Undo was running files now.
    confirmAll();
    followFrom(row.draft.id);
    const entry = {
      row,
      index: rows.findIndex((r) => r.draft.id === row.draft.id),
    };
    setRows((current) => current.filter((r) => r.draft.id !== row.draft.id));
    setCount((n) => Math.max(0, n - 1));
    setOpenId(null);
    const id = row.draft.id;
    // Whether the row is back on the list (Undo, or a refused delete).
    let back = false;
    const restore = () => {
      if (back) return;
      back = true;
      putBack(entry);
    };
    // `keepalive`: a reload right after the tap must not cancel it; the
    // request is already out, and the browser lets it outlive the page.
    const sent = runDiscard(
      { onboardingId: id },
      { fetchOptions: { keepalive: true } },
    ).then((result) => {
      const discarded = unwrapResult(
        result.data?.discardDraft,
        "ItemOnboarding",
      );
      if (!discarded.ok) {
        restore();
        notify(`Couldn't delete ${row.title}`, { tone: "error" });
        return false;
      }
      // The list and the count come from the server, so read them again.
      routerRef.current.refresh();
      return true;
    });
    notify("Draft deleted", {
      id: SAVE_TOAST,
      undo: () => {
        if (back) return;
        restore();
        void sent.then(async (deleted) => {
          if (!deleted) return;
          const result = await runReopen({ onboardingId: id });
          const reopened = unwrapResult(
            result.data?.reopenDraft,
            "ItemOnboarding",
          );
          if (!reopened.ok) {
            setRows((current) => current.filter((r) => r.draft.id !== id));
            setCount((n) => Math.max(0, n - 1));
            notify(`Couldn't bring back ${row.title}`, { tone: "error" });
            return;
          }
          routerRef.current.refresh();
        });
      },
    });
  };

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

  /** F-177: the sheet's `Adding to` moves the draft to another cellar. */
  const moveTo = (row: Row, cellarId: string) => rewrite(row, { cellarId });

  /** Write the draft's kind or cellar now, and keep its sheet open. */
  const rewrite = async (
    row: Row,
    patch: { itemType?: ApiItemType; cellarId?: string; name?: string },
  ) => {
    setError(null);
    const kind = patch.itemType ?? row.draft.itemType;
    // The desktop kind ask carries the name typed beside it (to-finish-kind).
    const plan = finishPlan(
      { ...row.draft, itemType: kind },
      patch.name === undefined ? {} : { name: patch.name },
    );
    setSaving(true);
    const result = await runSave({
      input: {
        onboardingId: row.draft.id,
        ...plan.save,
        ...(patch.cellarId === undefined ? {} : { cellarId: patch.cellarId }),
        ...(patch.itemType === undefined ? {} : { itemType: patch.itemType }),
      },
    });
    setSaving(false);
    const saved = unwrapResult(result.data?.saveDraft, "ItemOnboarding");
    if (!saved.ok) {
      feedback("refuse");
      notify(
        saved.error.code === "TRANSPORT"
          ? "Not saved. Offline · changes wait."
          : "Not saved. Try again.",
        { tone: "error" },
      );
      return;
    }
    const node = saved.data;
    const updated = rowWith(
      {
        id: node.id,
        itemType: node.itemType,
        cellarId: node.cellarId ?? null,
        displayName: node.displayName ?? null,
        displayMaker: node.displayMaker ?? null,
        draftFields: node.draftFields,
        confirmedFields: node.confirmedFields,
        vintageAnswer: node.vintageAnswer,
        imageId: node.imageId ?? null,
        reason: node.toFinishReason ?? "UNFINISHED",
        updatedAt: row.draft.updatedAt ?? null,
      },
      row.imageUrl,
    );
    setRows((current) =>
      current.map((r) => (r.draft.id === row.draft.id ? updated : r)),
    );
    // The phone reopens the draft sheet as that kind; the pane just redraws.
    if (!desktop) setOpenId(row.draft.id);
  };

  /**
   * F-5 (W1-6): `Retake` goes back to the camera, into the draft's cellar.
   * F-178 (no surprise): nothing is dropped on the tap. The camera is told
   * which draft the shot `replaces`, and discards it only once that shot
   * exists; closing the camera without one keeps the failed draft listed.
   */
  const retake = (row: Row) => {
    feedback("press");
    navigate.push(cameraHref(row.draft.cellarId, row.draft.id));
  };

  /** The row in the pane, and focus on the first control of its body. */
  const intoPane = (id: string) => {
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

  /** Which one? answered with a look-alike in the pane: it leaves. */
  const whichAdded = (row: Row, name: string) => {
    followFrom(row.draft.id);
    setRows((current) => current.filter((r) => r.draft.id !== row.draft.id));
    setCount((n) => Math.max(0, n - 1));
    notify(`Added ${name}`);
  };

  /** None of these in the pane: the row stays, as a draft to finish. */
  const whichNone = (row: Row) => {
    const draft: Draft = { ...row.draft, reason: "UNFINISHED" };
    setRows((current) =>
      orderRows(
        current.map((r) =>
          r.draft.id === row.draft.id ? rowWith(draft, row.imageUrl) : r,
        ),
      ),
    );
  };

  const [morePage] = useQuery({
    query: NeedsDetailsQuery,
    variables: { cellarId: cellar?.id ?? null, first: 100, after },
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
      rowWith(
        {
          id: node.id,
          itemType: node.itemType,
          cellarId: node.cellarId ?? null,
          displayName: node.displayName ?? null,
          displayMaker: node.displayMaker ?? null,
          draftFields: node.draftFields,
          confirmedFields: node.confirmedFields,
          vintageAnswer: node.vintageAnswer,
          imageId: node.imageId ?? null,
          reason: node.toFinishReason ?? null,
          readFailure: node.readFailure ?? null,
          updatedAt: node.updatedAt,
        },
        node.imageUrl ?? null,
      ),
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
  const empty =
    rows.length === 0 && reading.length === 0 && menuMatches.length === 0;
  const meta =
    !failed && !empty && count > 0
      ? countLine(count, reading.length)
      : undefined;
  const sheetCellars =
    cellar === null || cellars.some((c) => c.id === cellar.id)
      ? cellars
      : [cellar, ...cellars];
  const paneRow = desktop && !failed ? (sel.selected ?? null) : null;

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

  return (
    <div data-slot="to-finish" className="md:flex md:items-start">
      <Page data-slot="needs-details" className="md:mx-0 md:ml-4">
        {desktop && (
          <DesktopHeaderContent
            back={
              <Link
                href={parent}
                aria-label={cellar === null ? "Home" : cellar.name}
                className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-md text-ink outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink"
              >
                <ChevronLeft aria-hidden className="size-6" />
              </Link>
            }
            title="To finish"
            meta={meta}
            actions={<CellarScope cellar={cellar} cellars={sheetCellars} />}
            search={{ placeholder: "Search To finish" }}
          />
        )}
        {!desktop && (
          <div className="flex flex-col gap-1">
            <AppBar title="To finish" parent={parent} />
            {meta !== undefined && (
              <p className="t-cap tabular m-0 text-ink-2">{meta}</p>
            )}
          </div>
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
            {/* `list-none` drops the list role in WebKit and in the outline;
                say it, so "To finish" stays a named list. */}
            <ul
              // biome-ignore lint/a11y/noRedundantRoles: see above
              role="list"
              aria-label="To finish"
              className="m-0 flex list-none flex-col overflow-hidden rounded-lg bg-card p-0"
            >
              {[...asking, null, ...failedRows].map((row) =>
                row === null ? (
                  menuMatches.map((match) => (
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
                            {statusLine("Menu", whenLabel(match.latestAt, now))}
                          </span>
                        </span>
                        <span
                          aria-hidden
                          className={
                            desktop
                              ? // FR-1: on the desk every row's verb is outlined.
                                cn(
                                  buttonVariants({ variant: "outline" }),
                                  "h-10 shrink-0 px-3.5",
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
                      desktop && sel.selectedId === row.draft.id
                        ? byKeyboard
                          ? "keyboard"
                          : "pointer"
                        : undefined
                    }
                    className={cn(
                      ROW_LI,
                      desktop && "hover:bg-raised",
                      "data-selected:z-10 data-selected:bg-raised data-selected:ring-2 data-selected:ring-ink data-selected:ring-inset data-selected:before:hidden data-[selected=keyboard]:ring-act-ink",
                    )}
                  >
                    <RowBody
                      row={row}
                      now={now}
                      desktop={desktop}
                      {...(desktop
                        ? {
                            selected: sel.selectedId === row.draft.id,
                            rowRef: sel.rowProps(row.draft.id).ref,
                          }
                        : {})}
                      onOpen={() => {
                        if (desktop) {
                          pointAt(row.draft.id);
                          setError(null);
                          sel.openPane(row.draft.id);
                          return;
                        }
                        feedback("press");
                        setError(null);
                        if (row.kind === "which") setWhichId(row.draft.id);
                        else if (row.kind === "failed") retake(row);
                        else if (row.draft.reason === "UNKNOWN_KIND") {
                          setKindId(row.draft.id);
                        } else setOpenId(row.draft.id);
                      }}
                    />
                    {desktop ? (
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
                        className="my-auto mr-2 h-10 shrink-0 px-3.5"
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
                          className={VERB}
                        >
                          Add new
                        </button>
                      )
                    )}
                  </li>
                ),
              )}
              {!desktop && reading.map(readingRow)}
            </ul>

            {cursor !== null && (
              <ShowMore pending={loadingMore} onClick={loadMore} />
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

      {paneRow !== null && (
        <div className="sticky top-0 -my-4 -mr-4 ml-auto h-[calc(100dvh-4.75rem)] shrink-0 pl-4">
          <ToFinishPane
            row={paneRow}
            open={sel.paneOpen}
            onClose={sel.closePane}
            saving={saving}
            error={error}
            onAdd={(row, edits) => {
              const target = rows.find((r) => r.draft.id === row.draft.id);
              if (target !== undefined) add(target, edits);
            }}
            onKind={(row, kind, name) => {
              const target = rows.find((r) => r.draft.id === row.draft.id);
              if (target !== undefined) void pickKind(target, kind, name);
            }}
            onRetake={(row) => retake(row as Row)}
            onAdded={(row, name) => whichAdded(row as Row, name)}
            onNoneOfThese={(row) => whichNone(row as Row)}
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
            if (!open) setWhichId(null);
          }}
          cellarId={whichRow.draft.cellarId}
          {...(whichRow.imageUrl ? { photo: whichRow.imageUrl } : {})}
          onAnswered={() => {
            // Answered rows leave the list: added, or gone to the capture
            // page as a draft finished by hand.
            setRows((current) =>
              current.filter((r) => r.draft.id !== whichRow.draft.id),
            );
            setCount((n) => Math.max(0, n - 1));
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
          {...(kindRow.fields.name ? { name: kindRow.fields.name } : {})}
          onPick={(kind) => void pickKind(kindRow, kind)}
        />
      )}

      <FinishOneSheet
        row={openRow}
        cellars={sheetCellars}
        saving={saving}
        error={error}
        onAdd={(row, edits) => {
          const target = rows.find((r) => r.draft.id === row.draft.id);
          if (target !== undefined) add(target, edits);
        }}
        onLater={later}
        onDelete={(row) => {
          const target = rows.find((r) => r.draft.id === row.draft.id);
          if (target !== undefined) discard(target);
        }}
        onKind={(row, kind) => {
          const target = rows.find((r) => r.draft.id === row.draft.id);
          if (target !== undefined) void pickKind(target, kind);
        }}
        onCellar={(row, cellarId) => {
          const target = rows.find((r) => r.draft.id === row.draft.id);
          if (target !== undefined) void moveTo(target, cellarId);
        }}
      />
    </div>
  );
}

/** Desktop rows' verb: Replace photo for a failed read (A89). */
const deskVerb = (row: DraftRow): string =>
  row.kind === "failed" ? "Replace photo" : row.verb;

/** Its accessible name (Add-desktop Accessibility, "Row verb"). */
const deskVerbAria = (row: DraftRow): string =>
  row.kind === "failed"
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
  selected = false,
  rowRef,
  onOpen,
}: {
  row: Row;
  now: number | null;
  desktop?: boolean;
  selected?: boolean;
  rowRef?: (element: HTMLElement | null) => void;
  onOpen: () => void;
}) {
  const failed = row.kind === "failed";
  const verbInBody =
    !desktop && !(row.kind === "new" && row.verb === "Add new");
  const content = (
    <>
      <DraftThumb
        imageUrl={row.imageUrl}
        blurred={failed}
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
            <span className="t-cap truncate text-ink-2">{row.detail}</span>{" "}
          </>
        )}
        <span
          data-slot="draft-status"
          className={cn(
            "t-cap flex items-center gap-1 font-semibold",
            failed ? "text-danger" : "text-ink",
          )}
        >
          {failed && <ErrorIcon aria-hidden className="size-3.5 shrink-0" />}
          {statusLine(row.status, whenLabel(row.draft.updatedAt, now))}
        </span>
      </span>{" "}
      {verbInBody && (
        <span aria-hidden className={VERB}>
          {row.verb}
        </span>
      )}
    </>
  );
  const className = cn(ROW_BODY, verbInBody && "pr-3");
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

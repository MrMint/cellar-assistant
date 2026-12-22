"use client";

import { type ReactNode, useRef, useState } from "react";
import { useMutation } from "urql";
import { ChevronLeft } from "@/components/app/icons";
import { canGoBack } from "@/components/app/nav-history";
import { notify } from "@/components/app/notify";
import {
  afterHistorySettles,
  onOverlayEntry,
  useOverlayLayer,
} from "@/components/app/overlays/layers";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { expectPop } from "@/components/app/traverse-transition";
import { useNavigate } from "@/components/app/useNavigate";
import { DiscardNeedsDetailsDraftMutation } from "@/components/drafts/queries";
import { Button } from "@/components/ui/button";
import { useBackgroundRefresh } from "@/hooks/useBackgroundRefresh";
import { breakpointUp, useMediaQuery } from "@/hooks/useMediaQuery";
import { SIGNED_OUT_MESSAGE, unwrapResult } from "@/lib/api/result";
import { cn } from "@/lib/utils";
import { defaultAddCellar } from "../AddDialog";
import { reopenAddOnReturn } from "../add/cold-add";
import { landedHref } from "../batch/landing";
import type { AddableCellar } from "../CellarPicker";
import { useImportSender } from "./api";
import { IntoCellar } from "./IntoCellar";
import type { ImportMode } from "./mode";
import {
  capWarning,
  IMPORT_NAME_MAX,
  type Landed,
  landedWith,
  type Part,
  type Plan,
  partWords,
  restOf,
  rowsWords,
  runImport,
  type SentIn,
  type WriteRow,
} from "./plan";
import { SheetImport } from "./SheetImport";
import { SignInAgain } from "./SignInAgain";
import { TypeTable } from "./TypeTable";
import {
  importTakenBackWords,
  useTakeBack,
  useTakeBackDrafts,
} from "./take-back";

/** What the footer's commit does, and what it says. */
export type Commit = {
  plan: Plan;
  /** Rows not yet answered by the catalogue: commit waits. */
  waiting: boolean;
  /** Why commit is off, when it is ("Pick a kind for row 6"). */
  why: string | null;
  /** Type it's rows as drafts: what closing keeps (V2-1). */
  typed?: readonly WriteRow[];
  /** The file's rows with no name, which are left out. */
  noName?: number;
  /** The numbers of the rows whose name is too long, left out too (R-244). */
  tooLong?: readonly number[];
  /** The lead says so already, with the way back in. */
  signedOut?: boolean;
  /** R-123: drops what Type it keeps in this tab, once it is saved or left. */
  forget?: () => void;
};

const newImportId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

/**
 * "Add 34 to Basement Racks", as the board draws it, counting bottles
 * (V1-31, CAPTURE-14). With nothing to add and
 * rows going to To finish, "Send 3 to To finish": "Add 0" would not say what
 * the button does (FR-12). Rows with no kind are left out, and it says so
 * (VF-1); Type it adds nothing until every row has one, so `leavesOut` is
 * false there (R-160). A name too long to add is left out by both (R-244).
 */
export const commitWords = (
  plan: Plan,
  cellarName: string,
  leavesOut = true,
  tooLong = 0,
): string => {
  const words =
    plan.adds > 0
      ? `Add ${plan.bottles} to ${cellarName}`
      : plan.drafts > 0
        ? `Send ${plan.drafts} to To finish`
        : null;
  // Nothing typed or read yet: never "Add 0" (FR-12).
  if (words === null) return `Add to ${cellarName}`;
  const out = [
    ...(leavesOut && plan.noKind > 0 ? [`${plan.noKind} with no kind`] : []),
    ...(tooLong > 0
      ? [`${tooLong} with ${tooLong === 1 ? "a long name" : "long names"}`]
      : []),
  ];
  return out.length > 0 ? `${words}, leave out ${out.join(" and ")}` : words;
};

const othersIn = (plan: Plan | null): number =>
  (plan?.bottles ?? 0) + (plan?.drafts ?? 0);

const unsureWords = (rows: number): string =>
  rows === 1 ? "1 wasn’t confirmed" : `${rows} weren’t confirmed`;

/**
 * F-62 (FR-10): rows the cellar did not take on a resend of a sheet it had
 * already been sent (same import), such as a row edited after a failed try.
 */
export const missingRowsLine = (rows: number): string =>
  rows === 1
    ? "1 row wasn’t added: this sheet was already sent. Add it by hand."
    : `${rows} rows weren’t added: this sheet was already sent. Add them by hand.`;

/** What closing kept: the drafts made, and how many were in already. */
type Kept = { draftIds: readonly string[]; already: number };

const keptWords = ({ draftIds, already }: Kept, into: string) => ({
  title:
    draftIds.length > 0
      ? draftIds.length === 1
        ? "Kept in To finish"
        : `Kept ${draftIds.length} in To finish`
      : already === 1
        ? `Already in ${into}`
        : `All ${already} are already in ${into}`,
  description:
    draftIds.length > 0 && already > 0
      ? `${already} ${already === 1 ? "was" : "were"} already in ${into}.`
      : null,
});

/** The same as sentences under another toast's title (R-271). */
const keptLine = (kept: Kept | null, into: string): string | null => {
  if (kept === null || kept.draftIds.length + kept.already === 0) return null;
  const { title, description } = keptWords(kept, into);
  return [`${title}.`, ...(description === null ? [] : [description])].join(
    " ",
  );
};

/** What another toast says of the drafts kept, with their Discard. */
type Also = { line: string; discard?: () => void };

/**
 * The browser's Back takes the sheet's history entry off even when the sheet
 * then stays, so the next Back would leave the page without closing it
 * (R-268). This holds one for that Back.
 */
function BackEntry({ onBack }: { onBack: () => void }) {
  useOverlayLayer(true, onBack);
  return null;
}

/**
 * J-44 · Add-desktop's type table and `import-map`: the 880 dialog Add's
 * "Type it" and "Import a spreadsheet" open (`/add/import?mode=`). One
 * cellar per file (Q-30), the carried one by default, else the home cellar
 * (FR-27, the Add dialog's own `defaultAddCellar`), and only ever one the
 * viewer may add to. A finished import goes to that cellar's shelf with
 * `?landed=` (MC-landed).
 */
export function ImportScreen({
  mode,
  cellars,
  carriedCellarId,
  carriedName,
  onLeave,
  onEnd,
}: {
  mode: ImportMode;
  cellars: readonly AddableCellar[];
  carriedCellarId: string | undefined;
  /** Type it's carried name (`?name=` on the route). */
  carriedName?: string;
  /**
   * From `md` up the screen is a dialog over the page it was opened from,
   * held by the shell (F-205): leaving closes it there (`toAdd`: Back to
   * Add, which opens Add again) instead of stepping through history.
   */
  onLeave?: (toAdd: boolean) => void;
  /** This visit is over: added, kept or closed (R-158). */
  onEnd?: () => void;
}) {
  const navigate = useNavigate();
  const send = useImportSender();
  const takeBack = useTakeBack();
  const takeBackDrafts = useTakeBackDrafts();
  const refresh = useBackgroundRefresh();
  const [, discardDraft] = useMutation(DiscardNeedsDetailsDraftMutation);
  const desktop = useMediaQuery(breakpointUp("md"));
  const [cellarId, setCellarId] = useState<string | null>(() =>
    defaultAddCellar(cellars, carriedCellarId),
  );
  const [importId, setImportId] = useState(newImportId);
  const [sentIn, setSentIn] = useState<SentIn>(new Map());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // R-240: what a send that stopped part-way put in, until the rest goes in
  // too or it is undone. `again` is the import id rows go under after that.
  const [part, setPart] = useState<Part | null>(null);
  const [again, setAgain] = useState<ReadonlyMap<number, string>>(new Map());
  const [undoing, setUndoing] = useState(false);
  const rest = useRef<Plan | null>(null);
  // R-257, XB-1: how many rows a send never heard back about, none of them
  // known to be in. Said on leaving, until another send answers for them.
  const [unsure, setUnsure] = useState(0);
  const cellar = cellars.find((c) => c.id === cellarId);
  const title = mode === "type" ? "Type it" : "Import a spreadsheet";

  // F-28: a send is one cellar and one file. A new file or a new cellar is a
  // new import, so a retry after a partial failure never splits one import
  // across two cellars. A new column map or a kind is the same import: rows
  // that landed keep their ids, so none is added twice (R-159).
  const newImport = () => {
    if (part !== null && cellar !== undefined) tellPart(part, cellar);
    else if (unsure > 0 && cellar !== undefined) tellUnsure(unsure, cellar);
    setPart(null);
    setUnsure(0);
    setAgain(new Map());
    setImportId(newImportId());
    setSentIn(new Map());
    setFailed(null);
  };
  const changeCellar = (next: string) => {
    if (next !== cellarId) newImport();
    setCellarId(next);
  };

  // R-123: Type it opened on what was typed before goes on with the same
  // send, so a row that already landed is not sent twice. A cellar that can't
  // be added to any more leaves the one shown, and that is a new import.
  const reopen = (
    kept: { cellarId: string; importId: string; sentIn: SentIn } | null,
  ) => {
    if (kept !== null && cellars.some((c) => c.id === kept.cellarId)) {
      setFailed(null);
      setCellarId(kept.cellarId);
      setImportId(kept.importId);
      setSentIn(kept.sentIn);
    } else newImport();
  };

  // F-206 (V2-b-11): leaving is one step to the page Add was open over,
  // taken once. Each popstate on the way closes this dialog's layer again,
  // which would leave again: one more back per landing, past that page.
  // From the dialog's own entry the step is two entries (that entry and
  // this page's) in one traversal; after the browser's back has already
  // popped the dialog's entry, it is one. Back to Add asks for Add again
  // where it lands.
  const left = useRef(false);
  const page = useRef(
    typeof window === "undefined" ? null : window.location.pathname,
  );
  const leave = (toAdd: boolean, kept: Kept | null = null) => {
    if (left.current) return;
    left.current = true;
    // A send or an Undo still going says how it ended itself (R-256).
    if (cellar !== undefined && !busy && !undoing) {
      if (part !== null) tellPart(part, cellar, kept);
      else if (kept !== null) tellKept(kept, cellar);
      else if (unsure > 0) {
        // Type it's footer has just said so (R-242).
        if (!stay.current) tellUnsure(unsure, cellar);
        // They may have gone in since the answer was lost.
        refresh();
      }
    }
    onEnd?.();
    if (onLeave !== undefined) {
      onLeave(toAdd);
      return;
    }
    // Back passed this page by: it is left already.
    if (window.location.pathname !== page.current) return;
    if (toAdd) reopenAddOnReturn(cellar?.id);
    if (!canGoBack()) {
      navigate.replace(cellar === undefined ? "/" : landedHref(cellar.id, []));
    } else if (onOverlayEntry()) {
      expectPop("back");
      window.history.go(-2);
    } else navigate.back();
  };

  // V2-1 (L7): closing Type it any way at all (X, Escape, outside, either
  // Back) keeps what was typed: every named row goes to To finish, and the
  // toast can discard them. If they can't be kept the table stays and says
  // so, and closing again with the same rows leaves without them.
  const typed = useRef<readonly WriteRow[]>([]);
  const forget = useRef<(() => void) | undefined>(undefined);
  const keeping = useRef(false);
  const letGo = useRef<string | null>(null);
  // R-242: rows some of which may be in already stay in this tab's Type it.
  const stay = useRef(false);
  const tooLong = useRef<readonly number[]>([]);
  // The long names closing spoke of, said for as long as they are (R-270).
  const [toldLong, setToldLong] = useState<string | null>(null);
  const [entry, setEntry] = useState(0);
  const close = (toAdd: boolean) => {
    tryClose(toAdd);
    if (!left.current && !onOverlayEntry()) setEntry((n) => n + 1);
  };
  const tryClose = (toAdd: boolean) => {
    // Leaving lands on popstates that close this again (F-206).
    if (left.current) return;
    const rows = typed.current;
    const long = tooLong.current;
    if (rows.length === 0 && long.length === 0) {
      leave(toAdd);
      return;
    }
    if (busy || undoing || keeping.current) return;
    // R-244: a row that can't be kept is never dropped without a word.
    if (long.length > 0 && toldLong !== long.join()) {
      setToldLong(long.join());
      setFailed(null);
      return;
    }
    const what = JSON.stringify(rows);
    if (rows.length === 0 || letGo.current === what) {
      if (!stay.current) forget.current?.();
      leave(toAdd);
      return;
    }
    keeping.current = true;
    void keep(rows).then((kept) => {
      keeping.current = false;
      if (kept !== null) {
        forget.current?.();
        leave(toAdd, kept);
      } else letGo.current = what;
    });
  };

  /** Null when they weren't, which the footer says. */
  const keep = async (rows: readonly WriteRow[]): Promise<Kept | null> => {
    if (cellar === undefined) {
      setFailed("Pick a cellar to keep these, or close again to leave them.");
      return null;
    }
    setFailed(null);
    stay.current = false;
    // The same import as a send that failed, or whose answer was lost: the
    // cellar answers which rows it has, and keeps only the others (R-242).
    const sentBefore = sentIn.size > 0;
    const outcome = await runImport({
      cellarId: cellar.id,
      importId,
      again,
      rows,
      send,
      sentIn,
      onSend: setSentIn,
    });
    if (!outcome.ok) {
      // L9: signed out, they stay in Type it for after signing in.
      const signedOut = outcome.message === SIGNED_OUT_MESSAGE;
      stay.current = sentBefore || signedOut;
      setFailed(
        signedOut
          ? SIGNED_OUT_MESSAGE
          : sentBefore
            ? `Couldn’t check what was added. Some may be in ${cellar.name} already. Close again to leave, and these stay in Type it.`
            : "Not saved. Close again to leave without it.",
      );
      return null;
    }
    const { draftIds } = outcome;
    refresh();
    return {
      draftIds,
      // What `leave` tells of itself is not said twice.
      already:
        rows.length - draftIds.length - (part?.landed.firstIds.length ?? 0),
    };
  };

  const tellKept = (kept: Kept, into: AddableCellar) => {
    const { draftIds, already } = kept;
    if (draftIds.length + already === 0) return;
    const { title, description } = keptWords(kept, into.name);
    notify(title, {
      ...(description === null ? {} : { description }),
      ...(draftIds.length === 0
        ? {}
        : { actionLabel: "Discard", undo: () => void discardKept(draftIds) }),
    });
  };

  /** `also`: what the toast it was pressed on said besides, and its Undo. */
  const discardKept = async (
    draftIds: readonly string[],
    also?: { description?: string; undo?: () => void },
  ) => {
    const results = await Promise.all(
      draftIds.map((onboardingId) =>
        discardDraft({ onboardingId }).then(
          ({ data }) => unwrapResult(data?.discardDraft, "ItemOnboarding").ok,
          () => false,
        ),
      ),
    );
    refresh();
    const stuck = results.filter((ok) => !ok).length;
    if (stuck > 0) {
      notify(
        stuck === 1 && draftIds.length === 1
          ? "It’s still in To finish."
          : `${stuck} of ${draftIds.length} are still in To finish.`,
        { tone: "error", ...also },
      );
    } else if (also !== undefined) {
      notify(
        draftIds.length === 1
          ? "Draft discarded"
          : `${draftIds.length} drafts discarded`,
        also,
      );
    }
  };

  // VF-3: Undo takes back the whole import, its drafts too. Answers whether
  // all of it came back.
  const undoImport = async (
    into: AddableCellar,
    ids: readonly string[],
    draftIds: readonly string[],
    also: Also | null = null,
  ): Promise<"all" | "some" | "none"> => {
    const tell = (title: string, words: string[], tone?: "error") => {
      const description = [...words, ...(also === null ? [] : [also.line])];
      notify(title, {
        ...(tone === undefined ? {} : { tone }),
        ...(description.length === 0
          ? {}
          : { description: description.join(" ") }),
        ...(also?.discard === undefined
          ? {}
          : { actionLabel: "Discard", undo: also.discard }),
      });
    };
    const none = { removed: 0, kept: 0, missing: 0 };
    const back = ids.length === 0 ? none : await takeBack(into.id, ids);
    if (back === null) {
      tell(
        "Couldn’t take them back",
        [
          draftIds.length === 0
            ? `Remove them from ${into.name}.`
            : `Remove them from ${into.name}, and delete the drafts in To finish.`,
        ],
        "error",
      );
      return "none";
    }
    const drafts = await takeBackDrafts(draftIds);
    if (drafts === null) {
      tell(
        "Couldn’t take the drafts back",
        [
          ...(ids.length === 0 ? [] : [importTakenBackWords(back, none)]),
          "Delete the drafts in To finish.",
        ],
        "error",
      );
      return "none";
    }
    tell(importTakenBackWords(back, drafts), []);
    return back.kept + back.missing + drafts.kept + drafts.missing === 0
      ? "all"
      : "some";
  };

  // R-240: a send left part-way still says what it put in, and offers it back.
  // R-271: what closing kept is on the same toast, as a second would hide it
  // and go with it; taking either back leaves the other on offer.
  const tellPart = (
    { landed, lost }: Part,
    into: AddableCellar,
    kept: Kept | null = null,
    after: Plan | null = rest.current,
  ) => {
    const others = kept === null ? othersIn(after) : 0;
    const line = keptLine(kept, into.name);
    const draftIds = kept?.draftIds ?? [];
    const added =
      landed.added > 0
        ? `Added ${landed.added} to ${into.name}`
        : `${landed.toFinish} in To finish`;
    // The first send's drafts are among those kept: Undo takes them back too,
    // so only the others are left, and none of them once Discard has been used.
    const keptOnly = draftIds.filter((id) => !landed.draftIds.includes(id));
    const lineAfter = keptLine(
      kept === null ? null : { ...kept, draftIds: keptOnly },
      into.name,
    );
    // R-282: what Discard leaves of this send, which may be nothing.
    const draftsLeft = landed.draftIds.filter((id) => !draftIds.includes(id));
    const remains =
      landed.added > 0
        ? added
        : draftsLeft.length > 0
          ? `${draftsLeft.length} in To finish`
          : null;
    const undo = (offerDiscard: boolean) =>
      void undoImport(
        into,
        landed.cellarItemIds,
        offerDiscard ? landed.draftIds : draftsLeft,
        lineAfter === null || !offerDiscard
          ? null
          : {
              line: lineAfter,
              ...(keptOnly.length === 0
                ? {}
                : { discard: () => void discardKept(keptOnly) }),
            },
      ).then((back) => {
        // R-257: nor does this Undo reach the page nobody answered for.
        if (back !== "none" && lost && others > 0) tellUnsure(others, into);
      });
    const description =
      line ??
      (others === 0
        ? null
        : // The last page sent may be in: nobody answered for it.
          lost
          ? `The other ${others} weren’t confirmed.`
          : `The other ${others} weren’t added.`);
    notify(added, {
      undo: () => undo(true),
      ...(description === null ? {} : { description }),
      ...(draftIds.length === 0
        ? {}
        : {
            secondAction: {
              label: "Discard",
              ariaLabel: `Discard the ${draftIds.length} kept in To finish`,
              onClick: () =>
                void discardKept(
                  draftIds,
                  remains === null
                    ? {}
                    : { description: `${remains}.`, undo: () => undo(false) },
                ),
            },
          }),
    });
  };

  const tellUnsure = (rows: number, into: AddableCellar) =>
    notify(unsureWords(rows), {
      tone: "error",
      description: `Some may be in ${into.name} already.`,
    });

  const undoPart = async () => {
    if (part === null || cellar === undefined || busy || undoing) return;
    setUndoing(true);
    const back = await undoImport(
      cellar,
      part.landed.cellarItemIds,
      part.landed.draftIds,
    );
    setUndoing(false);
    if (back === "none") return;
    // Taken back, those rows can be added again, which the cellar would call a
    // repeat under the id they went in with. With some of them opened or moved
    // since, it is right to: those are not added twice.
    if (back === "all") {
      const id = newImportId();
      setAgain(
        new Map([...again, ...[...part.rows].map((row) => [row, id] as const)]),
      );
    }
    setPart(null);
    // R-257: the page nobody answered for was not taken back.
    const others = part.lost ? othersIn(rest.current) : 0;
    setUnsure(others);
    setFailed(
      others > 0
        ? `${unsureWords(others)}. Some may be in ${cellar.name} already.`
        : null,
    );
    if (left.current && others > 0) tellUnsure(others, cellar);
  };

  const commit = async ({ plan, noName = 0, tooLong: long = [] }: Commit) => {
    if (busy || undoing || left.current) return;
    if (cellar === undefined || plan.rows.length === 0) return;
    setBusy(true);
    setFailed(null);
    const outcome = await runImport({
      cellarId: cellar.id,
      importId,
      again,
      rows: plan.rows,
      send,
      sentIn,
      onSend: setSentIn,
    });
    setBusy(false);
    const all: Landed = landedWith(
      part?.landed,
      outcome.ok ? outcome : outcome.landed,
    );
    if (!outcome.ok) {
      setFailed(outcome.message);
      const lost = outcome.lost === true;
      const some = all.cellarItemIds.length + all.draftIds.length > 0;
      const stopped: Part = {
        landed: all,
        rows: new Set([...(part?.rows ?? []), ...outcome.rows]),
        lost,
      };
      if (some) {
        setPart(stopped);
        setUnsure(0);
      } else if (lost) setUnsure(othersIn(restOf(plan, stopped)));
      // Those are on the shelf behind this already, or may be (XB-1).
      if (some || lost) refresh();
      // R-256: left while it was sending, so nothing on screen says it.
      if (left.current) {
        const others = restOf(plan, stopped);
        if (some) tellPart(stopped, cellar, null, others);
        else if (lost || unsure > 0) tellUnsure(othersIn(others), cellar);
        else notify(`Nothing added to ${cellar.name}`, { tone: "error" });
      }
      return;
    }
    forget.current?.();
    // The toast counts bottles, as the button did, and Undo takes them all
    // back whatever each row brought (CAPTURE-15, V2-6). F-62, F-75 (FR-10): it counts
    // what landed, not what the button asked for. A resend of a page the
    // cellar already took writes nothing new, and the API then names a bottle
    // only for a row held as sent, and a draft only for a row it kept as one.
    // A row edited after a failed send (a match picked, changed or cleared, a
    // quantity changed) is said to be missing rather than claimed.
    const { adds } = plan;
    const bottles = outcome.added;
    const { cellarItemIds: ids, draftIds } = all;
    const landed = outcome.firstIds.length;
    const drafts = Math.min(plan.drafts, outcome.toFinish);
    const missing =
      Math.max(0, adds - landed) + Math.max(0, plan.drafts - drafts);
    const description = [
      landed > 0 && drafts > 0 ? `${drafts} kept in To finish` : null,
      missing > 0 ? missingRowsLine(missing) : null,
      // VF-1: no row goes without a word.
      plan.noKind > 0 ? `${plan.noKind} left out with no kind` : null,
      noName > 0 ? `${noName} left out with no name` : null,
      long.length > 0
        ? `${long.length} left out with a name over ${IMPORT_NAME_MAX} characters`
        : null,
    ]
      .filter((part) => part !== null)
      .join(" · ");
    const into = cellar;
    notify(
      landed > 0
        ? `Added ${bottles} to ${cellar.name}`
        : drafts > 0
          ? `${drafts} in To finish`
          : `Nothing added to ${cellar.name}`,
      {
        ...(description === "" ? {} : { description }),
        ...(ids.length + draftIds.length > 0
          ? { undo: () => void undoImport(into, ids, draftIds) }
          : {}),
        ...(ids.length === 0 && drafts > 0
          ? {
              secondAction: {
                label: "View",
                onClick: () => navigate.push("/to-finish"),
              },
            }
          : {}),
      },
    );
    // R-256: left already, and not to be taken off the page they went to.
    if (left.current) {
      refresh();
      return;
    }
    const landedAt = landedHref(cellar.id, outcome.firstIds);
    if (onLeave === undefined) {
      onEnd?.();
      left.current = true;
      const land = () => navigate.replace(landedAt);
      if (!onOverlayEntry()) {
        land();
        return;
      }
      // R-241: the shelf takes the place of this page, not only of the sheet's
      // own entry over it, or Back from there opens Type it again, new.
      window.addEventListener("popstate", () => afterHistorySettles(land), {
        once: true,
      });
      window.history.back();
      return;
    }
    // DESK-2: over a page, landing may be the page already there, so the
    // dialog closes itself, and goes once its history entry is off.
    left.current = true;
    onLeave(false);
    afterHistorySettles(() => {
      if (window.location.pathname === landedHref(cellar.id, []))
        navigate.replace(landedAt);
      else navigate.push(landedAt);
    });
  };

  const footer = (commitState: Commit, lead: ReactNode) => {
    typed.current = commitState.typed ?? [];
    forget.current = commitState.forget;
    // Only Type it keeps its rows on closing; a file is still a file.
    tooLong.current = mode === "type" ? (commitState.tooLong ?? []) : [];
    const toAdd = restOf(commitState.plan, part);
    rest.current = toAdd;
    // F-39: a sheet over the per-call cap goes in as more than one send.
    const overCap = capWarning(commitState.plan.rows);
    const long = tooLong.current;
    const said =
      (commitState.signedOut === true && failed === SIGNED_OUT_MESSAGE
        ? null
        : failed) ??
      (long.length > 0 && toldLong === long.join()
        ? `The name in ${rowsWords(long)} is over ${IMPORT_NAME_MAX} characters, so it can’t be kept. Shorten it, or close again to leave without it.`
        : null);
    return (
      <footer className="flex min-h-18 shrink-0 items-center gap-3 border-hair border-t px-6 pt-3 pb-5 max-md:flex-wrap max-md:px-4 max-md:pb-0">
        {/* A file's lead counts every row; `partWords` has what is left. */}
        {part !== null && mode === "import" ? null : lead}
        <span className="grow max-md:hidden" />
        {overCap !== null && said === null && (
          <span role="status" className="t-cap text-ink">
            {overCap}
          </span>
        )}
        {said !== null && (
          <span role="alert" className="t-cap tabular text-ink">
            {part !== null && cellar !== undefined
              ? `${said} ${partWords(part, toAdd, cellar.name)}`
              : said}
          </span>
        )}
        {said === SIGNED_OUT_MESSAGE && (
          <SignInAgain mode={mode} cellarId={cellarId} />
        )}
        {part !== null && (
          <Button
            variant="outline"
            className="shrink-0"
            aria-disabled={busy || undoing}
            onClick={() => void undoPart()}
          >
            {undoing ? "Undoing…" : "Undo"}
          </Button>
        )}
        <Button
          // The words can say what is left out too, so a phone wraps them.
          className="h-auto min-h-11 max-w-full shrink whitespace-normal py-2"
          aria-disabled={
            busy ||
            undoing ||
            cellar === undefined ||
            commitState.waiting ||
            commitState.why !== null ||
            commitState.plan.rows.length === 0
          }
          aria-describedby={
            commitState.why === null ? undefined : "import-commit-why"
          }
          onClick={() => {
            if (commitState.waiting || commitState.why !== null) return;
            void commit(commitState);
          }}
        >
          {busy
            ? "Adding…"
            : commitWords(
                toAdd,
                cellar?.name ?? "",
                mode === "import",
                commitState.tooLong?.length ?? 0,
              )}
        </Button>
        {commitState.why !== null && (
          <span id="import-commit-why" className="sr-only">
            {commitState.why}
          </span>
        )}
      </footer>
    );
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) close(false);
      }}
      title={title}
      hideTitle
      // CAPTURE-20: a phone gets the whole screen, still a sheet so its Back
      // and its swipe close it here.
      className={
        desktop
          ? "gap-0 p-0 sm:max-w-[880px]"
          : "h-dvh rounded-none data-[vaul-drawer-direction=bottom]:max-h-dvh"
      }
    >
      {entry > 0 && <BackEntry key={entry} onBack={() => close(false)} />}
      <div
        data-slot="import-screen"
        className={cn(
          "flex flex-col",
          // The sheet pads its body; this screen pads its own.
          desktop ? "max-h-[min(844px,calc(85dvh-2px))]" : "-mx-4 h-full",
        )}
      >
        {/* VF-7: neither end of the column gives way to the rows between. From
            md the right padding is the dialog's X (56 px) and a gap (R-122). */}
        <header className="flex min-h-18 shrink-0 items-center gap-1 pt-4 pr-18 pb-2 pl-3 max-md:pr-4">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back to Add"
            onClick={() => close(true)}
          >
            <ChevronLeft aria-hidden className="size-6" />
          </Button>
          <h2 className="t-title text-ink max-md:grow md:shrink-0">{title}</h2>
          {mode === "type" && (
            <span className="flex min-w-0 grow justify-end">
              <IntoCellar
                verb="Add to"
                cellars={cellars}
                value={cellar?.id ?? null}
                onValueChange={changeCellar}
              />
            </span>
          )}
        </header>
        {mode === "type" ? (
          <TypeTable
            cellarId={cellar?.id ?? null}
            importId={importId}
            sentIn={sentIn}
            onReopen={reopen}
            renderFooter={footer}
            {...(carriedName === undefined ? {} : { name: carriedName })}
          />
        ) : (
          <SheetImport
            cellars={cellars}
            cellarId={cellar?.id ?? null}
            onCellarChange={changeCellar}
            onNewImport={newImport}
            renderFooter={footer}
          />
        )}
      </div>
    </ResponsiveDialog>
  );
}

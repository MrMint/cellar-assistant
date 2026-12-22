"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { useMutation } from "urql";
import { ChevronLeft } from "@/components/app/icons";
import { canGoBack } from "@/components/app/nav-history";
import { notify } from "@/components/app/notify";
import {
  afterHistorySettles,
  onOverlayEntry,
} from "@/components/app/overlays/layers";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { expectPop } from "@/components/app/traverse-transition";
import { useNavigate } from "@/components/app/useNavigate";
import { undoFiledBottle } from "@/components/common/OnboardingWizard/undo-file";
import { Button } from "@/components/ui/button";
import { RemoveItemFromCellarMutation } from "@/lib/api/cellars";
import { defaultAddCellar } from "../AddDialog";
import { reopenAddOnReturn } from "../add/cold-add";
import { landedHref } from "../batch/landing";
import type { AddableCellar } from "../CellarPicker";
import { useImportSender } from "./api";
import type { ImportMode } from "./mode";
import { capWarning, type Plan, runImport } from "./plan";
import { SheetImport } from "./SheetImport";
import { TypeTable } from "./TypeTable";

/** What the footer's commit does, and what it says. */
export type Commit = {
  plan: Plan;
  /** Rows not yet answered by the catalogue: commit waits. */
  waiting: boolean;
  /** Why commit is off, when it is ("Pick a kind for row 6"). */
  why: string | null;
};

const newImportId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

/**
 * "Add 34 to Basement Racks", as the board draws it. With nothing to add and
 * rows going to To finish, "Send 3 to To finish": "Add 0" would not say what
 * the button does (FR-12).
 */
export const commitWords = (plan: Plan, cellarName: string): string =>
  plan.adds > 0
    ? `Add ${plan.adds} to ${cellarName}`
    : plan.drafts > 0
      ? `Send ${plan.drafts} to To finish`
      : // Nothing typed or read yet: never "Add 0" (FR-12).
        `Add to ${cellarName}`;

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * F-62 (FR-10): rows the cellar did not take on a resend of a sheet it had
 * already been sent (same import), such as a row edited after a failed try.
 */
export const missingRowsLine = (rows: number): string =>
  rows === 1
    ? "1 row wasn’t added: this sheet was already sent. Add it by hand."
    : `${rows} rows weren’t added: this sheet was already sent. Add them by hand.`;

/** The gesture that would drop typed rows, named in its warning. */
type Discard = "Back" | "Close";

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
}) {
  const navigate = useNavigate();
  const send = useImportSender();
  const [, removeBottle] = useMutation(RemoveItemFromCellarMutation);
  const [cellarId, setCellarId] = useState<string | null>(() =>
    defaultAddCellar(cellars, carriedCellarId),
  );
  const [importId, setImportId] = useState(newImportId);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const cellar = cellars.find((c) => c.id === cellarId);
  const title = mode === "type" ? "Type it" : "Import a spreadsheet";

  // F-28: a send is one cellar and one reading of the file. A new file, a
  // new cellar or a new column map is a new import, so a retry after a
  // partial failure never splits one import across two cellars.
  const newImport = () => {
    setImportId(newImportId());
    setFailed(null);
  };

  // F-206 (V2-b-11): leaving is one step to the page Add was open over,
  // taken once. Each popstate on the way closes this dialog's layer again,
  // which would leave again: one more back per landing, past that page.
  // From the dialog's own entry the step is two entries (that entry and
  // this page's) in one traversal; after the browser's back has already
  // popped the dialog's entry, it is one. Back to Add asks for Add again
  // where it lands.
  const left = useRef(false);
  const leave = (toAdd: boolean) => {
    if (left.current) return;
    left.current = true;
    if (onLeave !== undefined) {
      onLeave(toAdd);
      return;
    }
    if (toAdd) reopenAddOnReturn(cellar?.id);
    if (!canGoBack()) {
      navigate.replace(cellar === undefined ? "/" : landedHref(cellar.id, []));
    } else if (onOverlayEntry()) {
      expectPop("back");
      window.history.go(-2);
    } else navigate.back();
  };

  // F-134: with rows typed, Back, an outside click or Close only warns, and
  // the next one leaves. Escape keeps the table's own two steps (F-24), and
  // the browser's back has already popped the dialog's history entry, so
  // neither is asked a second time here. Any key or a press inside the
  // dialog takes the warning back.
  const typed = useRef(0);
  const [discard, setDiscard] = useState<Discard | null>(null);
  const passThrough = useRef(false);
  useEffect(() => {
    const onEvent = (event: Event) => {
      if (event instanceof KeyboardEvent) setDiscard(null);
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      passThrough.current = true;
      setTimeout(() => {
        passThrough.current = false;
      }, 0);
    };
    window.addEventListener("keydown", onEvent, { capture: true });
    window.addEventListener("popstate", onEvent, { capture: true });
    return () => {
      window.removeEventListener("keydown", onEvent, { capture: true });
      window.removeEventListener("popstate", onEvent, { capture: true });
    };
  }, []);
  const close = (by: Discard) => {
    if (passThrough.current || typed.current === 0 || discard !== null) {
      leave(by === "Back");
      return;
    }
    setDiscard(by);
  };

  const undoImport = async (into: AddableCellar, ids: readonly string[]) => {
    const results = await Promise.allSettled(
      ids.map((cellarItemId) =>
        undoFiledBottle(removeBottle, { cellarId: into.id, cellarItemId }),
      ),
    );
    const stuck = results.filter((r) => r.status === "rejected").length;
    if (stuck === 0) {
      notify(
        `Took ${plural(ids.length, "bottle", "bottles")} out of ${into.name}`,
      );
      return;
    }
    notify(`${plural(stuck, "bottle", "bottles")} couldn’t come out`, {
      tone: "error",
      description: "Remove them from the shelf.",
    });
  };

  const commit = async (plan: Plan) => {
    if (busy || cellar === undefined || plan.rows.length === 0) return;
    setBusy(true);
    setFailed(null);
    const outcome = await runImport({
      cellarId: cellar.id,
      importId,
      rows: plan.rows,
      send,
    });
    setBusy(false);
    if (!outcome.ok) {
      setFailed(outcome.message);
      return;
    }
    // F-30: the toast counts rows, names the bottles when a row brought more
    // than one, and takes them back on Undo. F-62, F-75 (FR-10): it counts
    // what landed, not what the button asked for. A resend of a page the
    // cellar already took writes nothing new, and the API then names a bottle
    // only for a row held as sent, and a draft only for a row it kept as one.
    // A row edited after a failed send (a match picked, changed or cleared, a
    // quantity changed) is said to be missing rather than claimed.
    const { adds } = plan;
    const bottles = outcome.added;
    const ids = outcome.cellarItemIds;
    const landed = ids.length;
    const drafts = Math.min(plan.drafts, outcome.toFinish);
    const missing =
      Math.max(0, adds - landed) + Math.max(0, plan.drafts - drafts);
    const description = [
      landed > 0 && bottles !== landed
        ? plural(bottles, "bottle", "bottles")
        : null,
      landed > 0 && drafts > 0 ? `${drafts} kept in To finish` : null,
      missing > 0 ? missingRowsLine(missing) : null,
    ]
      .filter((part) => part !== null)
      .join(" · ");
    // Undo only when every bottle that landed is named: the API names each
    // row's first bottle, so a row of two cannot be taken back whole yet.
    const undoable = landed > 0 && bottles > 0 && ids.length === bottles;
    const into = cellar;
    notify(
      landed > 0
        ? `Added ${landed} to ${cellar.name}`
        : drafts > 0
          ? `${drafts} in To finish`
          : `Nothing added to ${cellar.name}`,
      {
        ...(description === "" ? {} : { description }),
        ...(undoable
          ? { undo: () => void undoImport(into, ids) }
          : drafts > 0
            ? { actionLabel: "View", undo: () => navigate.push("/to-finish") }
            : {}),
      },
    );
    const landedAt = landedHref(cellar.id, outcome.cellarItemIds);
    if (onLeave === undefined) {
      navigate.replace(landedAt);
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
    const rowsTyped =
      mode === "type"
        ? commitState.plan.rows.length + commitState.plan.held
        : 0;
    typed.current = rowsTyped;
    // F-39: a sheet over the per-call cap goes in as more than one send.
    const overCap = capWarning(commitState.plan.rows);
    return (
      <footer className="flex min-h-18 items-center gap-3 border-hair border-t px-6 pt-3 pb-5">
        {discard !== null && rowsTyped > 0 && (
          <span role="status" className="t-cap text-ink">
            {`${discard} again discards ${plural(rowsTyped, "row", "rows")}`}
          </span>
        )}
        {lead}
        <span className="grow" />
        {overCap !== null && failed === null && (
          <span role="status" className="t-cap text-ink">
            {overCap}
          </span>
        )}
        {failed !== null && (
          <span role="alert" className="t-cap text-ink">
            {failed}
          </span>
        )}
        <Button
          aria-disabled={
            busy ||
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
            void commit(commitState.plan);
          }}
        >
          {busy ? "Adding…" : commitWords(commitState.plan, cellar?.name ?? "")}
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
        if (!open) close("Close");
      }}
      title={title}
      hideTitle
      className="gap-0 p-0 sm:max-w-[880px]"
    >
      <div
        data-slot="import-screen"
        className="flex max-h-[min(844px,calc(85dvh-2px))] flex-col"
        onPointerDownCapture={(event) => {
          if (
            event.target instanceof Element &&
            event.target.closest("[data-discard-back]") !== null
          )
            return;
          setDiscard(null);
        }}
      >
        <header className="flex min-h-18 items-center gap-1 pt-4 pr-14 pb-2 pl-3">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Back to Add"
            data-discard-back
            onClick={() => close("Back")}
          >
            <ChevronLeft aria-hidden className="size-6" />
          </Button>
          <h2 className="t-title line-clamp-1 text-ink">{title}</h2>
        </header>
        {mode === "type" ? (
          <TypeTable
            cellarId={cellar?.id ?? null}
            renderFooter={footer}
            {...(carriedName === undefined ? {} : { name: carriedName })}
          />
        ) : (
          <SheetImport
            cellars={cellars}
            cellarId={cellar?.id ?? null}
            onCellarChange={(next) => {
              if (next !== cellarId) newImport();
              setCellarId(next);
            }}
            onNewImport={newImport}
            renderFooter={footer}
          />
        )}
      </div>
    </ResponsiveDialog>
  );
}

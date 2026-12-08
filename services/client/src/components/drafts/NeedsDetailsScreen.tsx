"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "urql";
import { AppBar } from "@/components/app/AppBar";
import { EmptyState, ErrorState } from "@/components/app/EmptyState";
import { Add, ErrorIcon, Keyboard, Success } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { Page } from "@/components/app/Page";
import { ShowMore } from "@/components/app/ShowMore";
import { TypeGlyph } from "@/components/app/TypeChip";
import { useNavigate } from "@/components/app/useNavigate";
import { captureDrafts } from "@/components/capture/drafts";
import { KindSheet } from "@/components/capture/which-one/KindSheet";
import { WhichOneSheet } from "@/components/capture/which-one/WhichOneSheet";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { Button } from "@/components/ui/button";
import { unwrapResult } from "@/lib/api/result";
import { now as clockNow } from "@/lib/clock";
import { feedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { DraftThumb } from "./DraftThumb";
import { FinishOneSheet } from "./FinishOneSheet";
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
  hasEdits,
  type MenuMatch,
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

type Row = DraftRow & { imageUrl?: string | null };

/**
 * A draft waiting out its Undo: an added one before it is filed as a bottle
 * (`plan`), or a deleted one before its session is closed (`plan` null).
 */
type Pending = {
  readonly row: Row;
  readonly plan: FinishPlan | null;
  readonly index: number;
};

/** A label still being read on this device (the capture store). */
type Reading = { readonly id: string; readonly photo: string | null };

const SAVE_TOAST = "to-finish-save";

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

/** The camera, for `Retake` and `Add an item`: into the draft's cellar. */
const cameraHref = (cellarId: string | null | undefined): string =>
  cellarId ? `/add?cellar=${encodeURIComponent(cellarId)}` : "/add";

const ROW_BODY =
  "flex min-h-14 min-w-0 flex-1 items-center gap-3 py-2.5 pl-3 text-left outline-none focus-visible:bg-raised";
const ROW_LI =
  "relative flex items-stretch transition-colors before:absolute before:top-0 before:right-0 before:left-[74px] before:h-px before:bg-edge first:before:hidden has-[[data-slot=draft-row]:active]:bg-raised has-[[data-slot=draft-row]:active]:before:hidden has-[[data-slot=draft-row]:active]:[&+li]:before:hidden";
const VERB =
  "t-head flex min-h-11 shrink-0 items-center px-3 text-act-ink outline-none focus-visible:underline";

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
  count: initialCount,
  drafts,
  endCursor,
  failed,
  menuMatches = [],
}: {
  cellar: { id: string; name: string } | null;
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

  const putBack = useCallback((entry: Pending) => {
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
   * Act on one draft whose Undo ran out: file it, or discard a deleted one. A
   * refusal puts its row back.
   */
  const confirm = useCallback(
    (id: string) => {
      const entry = pending.current.get(id);
      if (entry === undefined) return;
      pending.current.delete(id);
      const { plan } = entry;
      if (plan === null) {
        void runDiscard({ onboardingId: id }).then((result) => {
          const discarded = unwrapResult(
            result.data?.discardDraft,
            "ItemOnboarding",
          );
          if (!discarded.ok) {
            putBack(entry);
            notify(`Couldn't delete ${entry.row.title}`, { tone: "error" });
            return;
          }
          // The list and the count come from the server, so read them again.
          routerRef.current.refresh();
        });
        return;
      }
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
    [runConfirm, runDiscard, putBack],
  );

  const confirmAll = useCallback(() => {
    for (const id of Array.from(pending.current.keys())) confirm(id);
  }, [confirm]);

  // Leaving the page (or the tab) never loses an added draft.
  useEffect(() => {
    window.addEventListener("pagehide", confirmAll);
    return () => {
      window.removeEventListener("pagehide", confirmAll);
      confirmAll();
    };
  }, [confirmAll]);

  /**
   * Take a row off the list until its Undo runs out: added (`plan`) or
   * deleted (null). One toast at a time, so the last one's Undo ends here.
   */
  const setAside = (row: Row, plan: FinishPlan | null, message: string) => {
    confirmAll();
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
      setError(
        plan.needs.includes("name")
          ? "Give it a name."
          : plan.needs.includes("style")
            ? "Pick a style."
            : "Add the vintage, or No vintage.",
      );
      setOpenId(row.draft.id);
      return;
    }
    feedback("success");
    setError(null);
    const name = plan.save.fields.name ?? row.title;
    setAside(row, plan, `Added ${name}`);
  };

  /**
   * `Finish later`, or the sheet closed any other way: the draft stays in To
   * finish. What was typed is kept (`saveDraft`); with nothing typed, nothing
   * is sent.
   */
  const later = async (row: Row, edits: Edits) => {
    if (!hasEdits(edits)) {
      setOpenId(null);
      setError(null);
      return;
    }
    const plan = finishPlan(row.draft, edits);
    setSaving(true);
    setError(null);
    const result = await runSave({
      input: { onboardingId: row.draft.id, ...plan.save },
    });
    setSaving(false);
    const saved = unwrapResult(result.data?.saveDraft, "ItemOnboarding");
    if (!saved.ok) {
      feedback("refuse");
      setError(
        saved.error.code === "TRANSPORT"
          ? "Not saved. Offline · changes wait."
          : "Not saved. Try again.",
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
        reason: row.draft.reason ?? null,
        // W-8: the row keeps its place; it moves only on the next visit.
        updatedAt: row.draft.updatedAt ?? null,
      },
      row.imageUrl,
    );
    setRows((current) =>
      current.map((r) => (r.draft.id === row.draft.id ? updated : r)),
    );
    setOpenId(null);
    // Already on To finish, so the toast has no View (`finishLaterToast`).
    notify("Kept in To finish", { id: SAVE_TOAST });
  };

  /**
   * F-65: delete a draft. The row goes now with "Draft deleted · Undo"; the
   * draft is discarded only when Undo runs out (or the page is left), since a
   * discarded one cannot be put back.
   */
  const discard = (row: Row) => {
    // The sheet's Button gives the press cue.
    setError(null);
    setAside(row, null, "Draft deleted");
  };

  /**
   * F-4 / C-1: the kind picked in `What is it?`. It is written at once
   * (`saveDraft` with `itemType`, which ends `UNKNOWN_KIND`), so Add files it
   * as that kind; then the draft sheet asks what is left.
   */
  const pickKind = async (row: Row, kind: ApiItemType) => {
    setKindId(null);
    setError(null);
    const plan = finishPlan({ ...row.draft, itemType: kind }, {});
    setSaving(true);
    const result = await runSave({
      input: { onboardingId: row.draft.id, ...plan.save, itemType: kind },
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
    setOpenId(row.draft.id);
  };

  /**
   * F-5 (W1-6): `Retake` goes back to the camera, into the draft's cellar,
   * and the failed read leaves the list (Add-bottle `finVm`: the run is
   * dropped). Only the owner's own draft is ever discarded (the server's
   * check).
   */
  const retake = (row: Row) => {
    feedback("press");
    void runDiscard({ onboardingId: row.draft.id });
    setRows((current) => current.filter((r) => r.draft.id !== row.draft.id));
    setCount((n) => Math.max(0, n - 1));
    navigate.push(cameraHref(row.draft.cellarId));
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
  const asking = rows.filter((row) => row.kind !== "failed");
  const failedRows = rows.filter((row) => row.kind === "failed");

  return (
    <Page data-slot="needs-details">
      <div className="flex flex-col gap-1">
        <AppBar title="To finish" parent={parent} />
        {!failed && !empty && count > 0 && (
          <p className="t-cap tabular m-0 text-ink-2">
            {countLine(count, reading.length)}
          </p>
        )}
      </div>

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
          description="Everything you added has landed."
          action={
            <Button asChild>
              <Link href={cameraHref(cellar?.id)} underline="none">
                <Add aria-hidden />
                Add an item
              </Link>
            </Button>
          }
        />
      ) : (
        <>
          <ul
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
                      aria-label={`${menuMatchTitle(match)}, Confirm`}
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
                      <span aria-hidden className={cn(VERB, "pr-0")}>
                        Confirm
                      </span>
                    </Link>
                  </li>
                ))
              ) : (
                <li key={row.draft.id} data-kind={row.kind} className={ROW_LI}>
                  <RowBody
                    row={row}
                    now={now}
                    onOpen={() => {
                      feedback("press");
                      setError(null);
                      if (row.kind === "which") setWhichId(row.draft.id);
                      else if (row.kind === "failed") retake(row);
                      else if (row.draft.reason === "UNKNOWN_KIND") {
                        setKindId(row.draft.id);
                      } else setOpenId(row.draft.id);
                    }}
                  />
                  {row.kind === "new" && row.verb === "Add new" && (
                    <button
                      type="button"
                      data-slot="draft-verb"
                      aria-label={verbAria(row)}
                      onClick={() => add(row, {})}
                      className={VERB}
                    >
                      Add new
                    </button>
                  )}
                </li>
              ),
            )}
            {reading.map((read) => (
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
                  <span className="t-body truncate text-ink">
                    Reading the label
                  </span>
                  <span className="t-cap text-ink-2">
                    {whenLabel(null, now)}
                  </span>
                  <span
                    role="progressbar"
                    aria-label="Reading the label"
                    className="relative block h-0.5 w-full overflow-hidden rounded-full bg-edge"
                  >
                    <span className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-ink-2 motion-safe:animate-pulse" />
                  </span>
                </span>
              </li>
            ))}
          </ul>

          {cursor !== null && (
            <ShowMore pending={loadingMore} onClick={loadMore} />
          )}
        </>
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
        saving={saving}
        error={error}
        onAdd={(row, edits) => {
          const target = rows.find((r) => r.draft.id === row.draft.id);
          if (target !== undefined) add(target, edits);
        }}
        onLater={(row, edits) => {
          const target = rows.find((r) => r.draft.id === row.draft.id);
          if (target !== undefined) void later(target, edits);
        }}
        onDelete={(row) => {
          const target = rows.find((r) => r.draft.id === row.draft.id);
          if (target !== undefined) discard(target);
        }}
      />
    </Page>
  );
}

/**
 * One To finish row's body (Add-bottle `.frow`): a 56 px photo (a keyboard
 * glyph for a typed draft, blurred for a failed one), the name, one meta
 * line, the status line, and — on a row whose body does what its verb does —
 * the teal verb. `Which one?` and failed rows are links (to the capture sheet
 * and the camera); the rest open the draft sheet.
 */
function RowBody({
  row,
  now,
  onOpen,
}: {
  row: Row;
  now: number | null;
  onOpen: () => void;
}) {
  const failed = row.kind === "failed";
  const verbInBody = !(row.kind === "new" && row.verb === "Add new");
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
        <span className="t-body line-clamp-2 text-ink">{row.title}</span>
        {row.detail !== "" && (
          <span className="t-cap truncate text-ink-2">{row.detail}</span>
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
      </span>
      {verbInBody && (
        <span aria-hidden className={cn(VERB, "pr-0")}>
          {row.verb}
        </span>
      )}
    </>
  );
  const className = cn(ROW_BODY, verbInBody && "pr-3");
  // W1-9 (FR-11): one name per row, in the board's words. Every row opens a
  // sheet (the kind ask, the draft, Which one?) except Retake, which goes to
  // the camera.
  return (
    <button
      type="button"
      data-slot="draft-row"
      aria-haspopup={failed ? undefined : "dialog"}
      aria-label={rowAria(row)}
      onClick={onOpen}
      className={className}
    >
      {content}
    </button>
  );
}

"use client";

import {
  createContext,
  type FocusEvent,
  type KeyboardEvent as KeyPress,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useMutation } from "urql";
import { AI, ErrorIcon, Keyboard } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { useAppKey } from "@/components/app/overlays/app-keys";
import { DesktopPane } from "@/components/app/overlays/DesktopPane";
import { openLayers } from "@/components/app/overlays/layers";
import { TypeGlyph } from "@/components/app/TypeChip";
import type { AddableCellar } from "@/components/capture/CellarPicker";
import { CountField } from "@/components/capture/import/CountField";
import type { FiledCandidate } from "@/components/capture/which-one/file-candidate";
import { KIND_SHEET_ORDER } from "@/components/capture/which-one/KindSheet";
import {
  useWhichOne,
  WhichOneBody,
} from "@/components/capture/which-one/useWhichOne";
import type { WhichOneRow } from "@/components/capture/which-one/which-one-rows";
import {
  type ApiItemType,
  itemTypeLabel,
} from "@/components/cellar-api/itemTypes";
import { typeWords } from "@/components/drink-log/type-words";
import { SuggestNewItemDetailsMutation } from "@/components/menu-lines/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { isOffered, useAiCapabilities } from "@/lib/ai/capabilities";
import { unwrapResult } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import type { CorrectionProposal } from "@/lib/items/correction";
import { cn } from "@/lib/utils";
import { DraftThumb } from "./DraftThumb";
import {
  AddToButton,
  AddToSheet,
  blockedWords,
  labelRead,
  resumeHref,
} from "./FinishOneSheet";
import {
  addWords,
  type DraftRow,
  type Edits,
  fieldsOf,
  newTitle,
  waitsToRead,
  whichWords,
} from "./needs";
import { draftSuggestions, suggestInput } from "./suggest";

export type PaneRow = DraftRow & { imageUrl?: string | null };

/** The six kinds in the board's order, on keys 1–6 (Add-desktop Keys). */
export const PANE_KINDS: readonly ApiItemType[] = KIND_SHEET_ORDER.slice(0, 6);

/** `Back label` from To finish: the draft's back-label camera (H5-5). */
export const backLabelHref = (row: DraftRow): string =>
  `${resumeHref(row)}&back=1`;

/** What the pane's head says for the row (its region's name, too). */
export const paneHeading = (row: DraftRow): string => {
  switch (row.kind) {
    case "which":
      return whichWords(row.draft);
    case "failed":
      // F-79: the row's own reason ("Couldn't read the label" or blurry).
      return row.title;
    case "new":
    case "what":
      // V1-12: the draft's name whenever it has one, as its row says.
      return row.fields.name !== undefined
        ? row.title
        : row.draft.reason === "UNKNOWN_KIND"
          ? "New item"
          : newTitle(row.draft.itemType);
  }
};

/** The region's accessible name: "Which one? Tequila Corralejo". */
export const paneLabel = (row: DraftRow): string => {
  const head = paneHeading(row);
  return row.kind === "failed" || head === row.title
    ? head
    : `${head} ${row.title}`;
};

const CHIP =
  "t-micro rounded-sm bg-raised px-1.5 py-0.5 font-semibold text-ink";

/**
 * Add-desktop `to-finish` (DSA-48, MC-sel): the 440 detail pane beside the
 * 720 list. It is an overlay layer, so the first Escape closes it and the
 * second clears the list's selection (G-19). What it holds follows the
 * row: `Which one?` (the shared MC-whichone hook, as the sheet and the
 * dialog's inline ask), the draft (`to-finish-draft`), the kind ask
 * (`to-finish-kind`), or the failed photo. Moving to another row keeps this
 * one as it is, so the pane has no Finish later.
 *
 * FR-8 (F-36): it is the shared `DesktopPane` with no `photo`, so the slim
 * head: the region's name and an outlined Close, no 320 photo and no glass
 * discs (the body's own 80 photo is the draft's). It has no ⋯: Delete draft
 * closes the body (F-65).
 */
export function ToFinishPane({
  row,
  open,
  onClose,
  saving,
  error,
  onAdd,
  onKind,
  onRetake,
  onAdded,
  onNoneOfThese,
  onDelete,
  cellars = [],
  into,
  onCellar,
  onCount,
  onName,
  onNameDone,
  onFinished,
  onCheckIn,
  onCheckInKnown,
  onCellarRefused,
}: {
  row: PaneRow;
  open: boolean;
  onClose: () => void;
  saving: boolean;
  error: string | null;
  /** Land the draft (the list files it, with Undo). */
  onAdd: (row: PaneRow, edits: Edits) => void;
  /** LB31: check it in instead, for one left waiting at a bar. */
  onCheckIn?: (row: PaneRow, edits: Edits) => void;
  /** LB31: the same, as the drink "Is this it?" names. */
  onCheckInKnown?: (row: PaneRow, drink: WhichOneRow) => void;
  /** A kind picked: written at once, with any name typed. */
  onKind: (row: PaneRow, kind: ApiItemType, name?: string) => void;
  /** Replace photo (A89): the camera, replacing this draft. */
  onRetake: (row: PaneRow) => void;
  /** Which one? answered with a look-alike, and the cellar it went to. */
  onAdded: (
    row: PaneRow,
    filed: FiledCandidate,
    cellarId: string | null,
  ) => void;
  /** Which one? answered None of these: it becomes a draft. */
  onNoneOfThese: (row: PaneRow) => void | Promise<void>;
  /** Delete draft (F-65): the list offers Undo. */
  onDelete: (row: PaneRow) => void;
  /** The cellars it can go into (V1-30). */
  cellars?: readonly AddableCellar[];
  /** Where it goes: null for no cellar, undefined to be asked. */
  into?: string | null;
  /** `Add to`: the draft moves to that cellar, or to none. */
  onCellar: (row: PaneRow, cellarId: string | null) => void;
  /** How many it lands as (CAPTURE-13). */
  onCount: (row: PaneRow, count: number) => void;
  /** Its name as typed, kept as the count is. */
  onName: (row: PaneRow, name: string) => void;
  /** The name box was left, or Enter pressed in it: the name is theirs. */
  onNameDone: (row: PaneRow) => void;
  /** Which one? was already answered somewhere else. */
  onFinished: (row: PaneRow) => void;
  /** A cellar that refused a look-alike. */
  onCellarRefused: (cellarId: string) => void;
}) {
  return (
    <DesktopPane
      open={open}
      onClose={onClose}
      title={paneLabel(row)}
      // F-204 (V2-fid-17): the pane's content column fills under the head,
      // so the body scrolls and the commit bar sits at the pane's foot on
      // every kind, not under a short body.
      className={cn("overflow-hidden bg-card", PANE_FILL)}
    >
      <PaneRemove.Provider
        value={
          row.kind === "which" ? null : (
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => onDelete(row)}
              className="mt-auto self-start border-danger text-danger"
            >
              Delete draft
            </Button>
          )
        }
      >
        {row.kind === "which" ? (
          <WhichPane
            key={row.draft.id}
            row={row}
            cellars={cellars}
            onAdded={onAdded}
            onFinished={onFinished}
            onCheckIn={onCheckInKnown}
            onCellarRefused={onCellarRefused}
            onNoneOfThese={onNoneOfThese}
          />
        ) : row.kind === "failed" ? (
          <FailedPane key={row.draft.id} row={row} onRetake={onRetake} />
        ) : row.draft.reason === "UNKNOWN_KIND" ? (
          <KindPane
            key={row.draft.id}
            row={row}
            saving={saving}
            onKind={onKind}
            onName={onName}
            onNameDone={onNameDone}
          />
        ) : (
          <DraftPane
            key={row.draft.id}
            row={row}
            saving={saving}
            error={error}
            onAdd={onAdd}
            onCheckIn={onCheckIn}
            cellars={cellars}
            into={into}
            onCellar={onCellar}
            onCount={onCount}
            onName={onName}
            onNameDone={onNameDone}
          />
        )}
      </PaneRemove.Provider>
    </DesktopPane>
  );
}

/**
 * F-65 (FR-12): Delete draft stays an owner's job on the desk too. The board
 * draws no per-row ×, and its note keeps delete on the page, so it closes
 * the pane's body, outlined in danger (ADD-77). Not on Which one?, which is
 * answered, not deleted.
 */
const PaneRemove = createContext<ReactNode>(null);

/**
 * DesktopPane's content column (its last child), made to fill the pane
 * below the head with no padding of its own: `PaneBody` pads and scrolls
 * the body and pins the footer (F-204).
 */
export const PANE_FILL =
  "[&>div:last-child]:min-h-0 [&>div:last-child]:flex-1 [&>div:last-child]:gap-0 [&>div:last-child]:p-0";

/** The pane's scrolling body and its footer bar. */
function PaneBody({
  children,
  footer,
}: {
  children: ReactNode;
  footer?: ReactNode;
}) {
  const remove = useContext(PaneRemove);
  return (
    <>
      <div
        data-slot="to-finish-body"
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6"
      >
        {children}
        {remove}
      </div>
      {footer !== undefined && (
        <div
          data-slot="to-finish-foot"
          className="flex min-h-21 shrink-0 items-center gap-3 border-hair border-t px-6"
        >
          {footer}
        </div>
      )}
    </>
  );
}

/** The pane's head: an 80 photo, the heading, the sub line, the read. */
function PaneHead({
  row,
  sub,
  read,
}: {
  row: PaneRow;
  sub?: string;
  read: boolean;
}) {
  const failed = row.kind === "failed" && !waitsToRead(row.draft);
  return (
    <div className="flex items-start gap-4">
      <DraftThumb
        imageUrl={row.imageUrl}
        blurred={failed}
        glyph={
          row.draft.imageId === null ? (
            <Keyboard aria-hidden className="size-8 text-glyph" />
          ) : (
            <TypeGlyph
              type={row.draft.itemType}
              className="size-8 text-glyph"
            />
          )
        }
        className="size-20 rounded-sm"
        sizes="80px"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-2.5">
        <h2 className="t-title m-0 line-clamp-2 text-ink">
          {paneHeading(row)}
        </h2>
        {sub !== undefined && sub !== "" && (
          <p className="t-cap m-0 flex items-center gap-1 text-ink-2">
            {row.kindKnown && (
              <TypeGlyph
                type={row.draft.itemType}
                className="size-4 shrink-0 text-glyph"
              />
            )}
            <span className="min-w-0 truncate">{sub}</span>
          </p>
        )}
        {read && (
          <p className="t-cap m-0 flex items-center gap-1 text-ink-2">
            <AI aria-hidden className="size-3.5" />
            Read from the label
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The pane's own keys (Add-desktop Keys, "On To finish"): 1–6 pick a kind
 * or the nth match, ⌘ Enter is the pane's primary. The digits are the
 * shell's keys (off while typing, and under a dialog); ⌘ Enter is the
 * pane's own, so it works from the Name field too.
 */
function usePaneKeys({
  digit,
  primary,
}: {
  digit?: (index: number) => void;
  primary?: () => void;
}) {
  const latest = useRef({ digit, primary });
  latest.current = { digit, primary };
  // biome-ignore-start lint/correctness/useHookAtTopLevel: a fixed list, the same six calls every render.
  for (const key of ["1", "2", "3", "4", "5", "6"]) {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- a fixed list of six keys, so the same six calls run in the same order every render
    useAppKey(key, () => {
      const run = latest.current.digit;
      // Only while nothing sits above the pane (it is the one layer).
      if (run === undefined || openLayers() > 1) return false;
      run(Number(key) - 1);
    });
  }
  // biome-ignore-end lint/correctness/useHookAtTopLevel: the six digit keys end here.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const run = latest.current.primary;
      if (run === undefined || event.key !== "Enter") return;
      if (!(event.metaKey || event.ctrlKey) || event.defaultPrevented) return;
      if (openLayers() > 1) return;
      event.preventDefault();
      run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** `to-finish`: Which one?, the look-alikes, and None of these. */
function WhichPane({
  row,
  cellars = [],
  onAdded,
  onFinished,
  onCheckIn,
  onCellarRefused,
  onNoneOfThese,
}: {
  row: PaneRow;
  cellars?: readonly AddableCellar[];
  onAdded: (
    row: PaneRow,
    filed: FiledCandidate,
    cellarId: string | null,
  ) => void;
  onFinished: (row: PaneRow) => void;
  onCheckIn?: (row: PaneRow, drink: WhichOneRow) => void;
  onCellarRefused: (cellarId: string) => void;
  onNoneOfThese: (row: PaneRow) => void | Promise<void>;
}) {
  const state = useWhichOne({
    onboardingId: row.draft.id,
    active: true,
    // The bottle goes into the draft's own cellar, never the list's scope.
    cellarId: row.draft.cellarId,
    ...(row.imageUrl ? { photo: row.imageUrl } : {}),
    // R-197: no cellar, already picked, isn't asked again.
    ...(row.draft.noCellar === true ? {} : { cellars }),
    onAdded: (filed, into) => onAdded(row, filed, into),
    onFinished: () => onFinished(row),
    onCellarRefused,
    onNoneOfThese: () => onNoneOfThese(row),
    close: () => {},
  });
  usePaneKeys({
    digit: (index) => {
      const match = state.rows[index];
      if (match !== undefined) void state.choose(match.item);
    },
    primary: () => {
      const best = state.rows[0];
      if (best !== undefined) void state.choose(best.item);
    },
  });
  const only = state.rows.length === 1 ? state.rows[0] : undefined;
  return (
    <PaneBody
      footer={
        <>
          <Button
            variant="outline"
            aria-busy={state.busy === "none" || undefined}
            onClick={() => void state.none()}
          >
            None of these
          </Button>
          {onCheckIn !== undefined &&
            only !== undefined &&
            row.draft.place?.waits === true && (
              <Button
                variant="outline"
                disabled={state.busy !== null}
                onClick={() => onCheckIn(row, only)}
              >
                Check in
              </Button>
            )}
        </>
      }
    >
      <WhichOneBody state={state} primaryFirst />
      <AddToSheet
        open={state.placing}
        onOpenChange={(open) => {
          if (!open) state.stopPlacing();
        }}
        cellars={state.cellars}
        value={undefined}
        onPick={state.place}
      />
    </PaneBody>
  );
}

/**
 * The name box: what the draft holds now, and what is typed over it, which
 * the list keeps as it keeps the count. A name the draft was given somewhere
 * else shows here, so Add never sends the one it had before.
 */
function useNameBox(
  row: PaneRow,
  onName: (row: PaneRow, name: string) => void,
): readonly [string, (name: string) => void] {
  const held = row.fields.name ?? "";
  const [box, setBox] = useState({ held, text: held });
  let { text } = box;
  if (box.held !== held) {
    // The spaces around a name being typed stay while it is.
    if (text.trim() !== held) text = held;
    setBox({ held, text });
  }
  return [
    text,
    (next) => {
      setBox({ held, text: next });
      if (next.trim() !== held) onName(row, next);
    },
  ];
}

/**
 * R-347: what says the person is done with a field: leaving it, or Enter. The
 * window losing focus is not leaving it: the field still has it on return.
 */
const leaving = (done: () => void) => ({
  onBlur: (event: FocusEvent<HTMLInputElement>) => {
    if (document.activeElement !== event.currentTarget) done();
  },
  onKeyDown: (event: KeyPress<HTMLInputElement>) => {
    // An Enter that picks a composed word isn't one, nor is Add's ⌘ Enter.
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    if (!event.metaKey && !event.ctrlKey) done();
  },
});

/** `to-finish-draft`: the name to check, Back label, More fields, Add. */
function DraftPane({
  row,
  saving,
  error,
  onAdd,
  onCheckIn,
  cellars,
  into,
  onCellar,
  onCount,
  onName,
  onNameDone,
}: {
  row: PaneRow;
  saving: boolean;
  error: string | null;
  onAdd: (row: PaneRow, edits: Edits) => void;
  /** LB31: check it in instead, for one left waiting at a bar. */
  onCheckIn?: (row: PaneRow, edits: Edits) => void;
  cellars: readonly AddableCellar[];
  into: string | null | undefined;
  onCellar: (row: PaneRow, cellarId: string | null) => void;
  onCount: (row: PaneRow, count: number) => void;
  onName: (row: PaneRow, name: string) => void;
  /** The name box was left, or Enter pressed in it: the name is theirs. */
  onNameDone: (row: PaneRow) => void;
}) {
  const [name, setName] = useNameBox(row, onName);
  const named = name.trim() !== "";
  const read = labelRead(row);
  const type = row.draft.itemType;
  const suggestion = useSuggestDetails(row, name);
  const [choosing, setChoosing] = useState(false);
  const finish = (onFinish: typeof onAdd) => {
    if (saving) return;
    if (!named) {
      feedback("refuse");
      return;
    }
    // A name read but never confirmed is confirmed by Add, as it stands.
    const typed = name.trim();
    const taken = suggestion.taken;
    onFinish(row, {
      ...(typed !== (row.fields.name ?? "") || row.nameInQuestion
        ? { name: typed }
        : {}),
      ...(Object.keys(taken).length > 0 ? { suggested: taken } : {}),
    });
  };
  const add = () => finish(onAdd);
  usePaneKeys({ primary: add });
  const nameId = `to-finish-name-${row.draft.id}`;
  const reason = error ?? (named ? null : "Give it a name first");
  return (
    <PaneBody
      footer={
        <>
          {reason !== null && (
            <p
              id={`${nameId}-why`}
              role={error === null ? undefined : "alert"}
              className={cn(
                "t-cap m-0 min-w-0 flex-1",
                error === null ? "text-ink-2" : "text-danger",
              )}
            >
              {error === null
                ? reason
                : error.replace("Edit details", "More fields")}
            </p>
          )}
          {onCheckIn !== undefined && row.draft.place?.waits === true && (
            <Button
              variant="outline"
              className="ml-auto"
              disabled={saving}
              aria-disabled={!named || undefined}
              aria-describedby={reason === null ? undefined : `${nameId}-why`}
              onClick={() => finish(onCheckIn)}
            >
              Check in
            </Button>
          )}
          <Button
            className={cn(
              row.draft.place?.waits !== true && "ml-auto",
              !named &&
                "bg-raised text-ink-3 hover:bg-raised active:scale-100 aria-disabled:opacity-100",
            )}
            aria-disabled={!named || undefined}
            aria-describedby={reason === null ? undefined : `${nameId}-why`}
            aria-busy={saving || undefined}
            aria-keyshortcuts="Meta+Enter"
            onClick={add}
          >
            {saving ? <Spinner aria-hidden className="size-4" /> : null}
            {saving ? "Adding" : addWords(row.draft, into)}
          </Button>
        </>
      }
    >
      <PaneHead
        row={row}
        sub={paneHeading(row) === row.title ? row.detail : row.title}
        read={read}
      />
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={nameId} className="t-cap text-ink-2">
            Name
          </label>
          {read && row.nameInQuestion && named && (
            <span className={CHIP}>Check this</span>
          )}
        </div>
        <Input
          id={nameId}
          value={name}
          disabled={saving}
          onChange={(event) => setName(event.target.value)}
          {...leaving(() => onNameDone(row))}
          className="h-12"
        />
      </div>
      {/* F-204: Back label and More fields under the name on every draft,
          as the board draws them (a typed draft can still read its back
          label: the resumed draft opens its back-label camera). */}
      <div data-slot="to-finish-links" className="flex flex-wrap gap-3">
        <Button variant="outline" asChild>
          <Link
            href={backLabelHref(row)}
            underline="none"
            onClick={() => feedback("press")}
          >
            Back label
          </Link>
        </Button>
        <Button variant="outline" asChild>
          <Link
            href={resumeHref(row)}
            underline="none"
            onClick={() => feedback("press")}
          >
            More fields
          </Link>
        </Button>
        {suggestion.offered && (
          <Button
            variant="outline"
            disabled={saving}
            aria-busy={suggestion.status.state === "working" || undefined}
            onClick={() => void suggestion.ask()}
          >
            {suggestion.status.state === "working" ? (
              <Spinner aria-hidden className="size-4" />
            ) : (
              <AI aria-hidden className="size-4" />
            )}
            Suggest details
          </Button>
        )}
      </div>
      <Suggestions suggestion={suggestion} disabled={saving} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        {into !== null && (
          <CountField
            label={typeWords(type).containers}
            count={row.draft.quantity ?? 1}
            disabled={saving}
            onCount={(count) => onCount(row, count)}
          />
        )}
        <span data-slot="to-finish-into" className="flex min-w-0">
          <AddToButton
            cellars={cellars}
            into={into}
            disabled={saving}
            onClick={() => setChoosing(true)}
          />
        </span>
      </div>
      <AddToSheet
        open={choosing}
        onOpenChange={setChoosing}
        cellars={cellars}
        value={into}
        onPick={(cellarId) => {
          setChoosing(false);
          if (cellarId !== into) onCellar(row, cellarId);
        }}
      />
      {row.needs.some((need) => need !== "name") && (
        <p className="t-cap m-0 text-ink-2">
          {blockedWords(row.needs, row.draft.itemType).replace(
            "Edit details",
            "More fields",
          )}
        </p>
      )}
    </PaneBody>
  );
}

type SuggestStatus =
  { state: "idle" | "working" } | { state: "done" | "failed"; message: string };

/**
 * F-37 (DSA-48): Suggest details, on the draft's own onboarding id (#985),
 * asked as the kind the draft is. It writes nothing; what it offers comes
 * back as "Suggested" chips, each taken only by a tap, and Add writes the
 * ones taken (X19).
 */
function useSuggestDetails(row: PaneRow, name: string) {
  const capabilities = useAiCapabilities();
  const [, suggest] = useMutation(SuggestNewItemDetailsMutation);
  const [status, setStatus] = useState<SuggestStatus>({ state: "idle" });
  const [proposals, setProposals] = useState<readonly CorrectionProposal[]>([]);
  const [taken, setTaken] = useState<Readonly<Record<string, string>>>({});
  const named = name.trim() !== "";
  const ask = async () => {
    if (status.state === "working") return;
    if (!named) {
      feedback("refuse");
      return;
    }
    setStatus({ state: "working" });
    const fields = fieldsOf(row.draft.draftFields);
    const response = await suggest({
      draftId: row.draft.id,
      type: row.draft.itemType,
      input: suggestInput(fields, name.trim()),
    });
    const result = unwrapResult(
      response.data?.suggestNewItemDetails,
      "ItemDetailSuggestions",
    );
    if (!result.ok) {
      setStatus({ state: "failed", message: "Couldn't suggest details" });
      return;
    }
    const found = result.data.abstained
      ? []
      : draftSuggestions(row.draft, fields, result.data.defaults);
    setProposals(found);
    setTaken({});
    setStatus({
      state: "done",
      message: result.data.abstained
        ? "Not sure about this one"
        : found.length === 0
          ? "Nothing more to suggest"
          : (result.data.note ?? ""),
    });
  };
  const toggle = (proposal: CorrectionProposal) => {
    feedback("toggle");
    setTaken((now) => {
      const next = { ...now };
      if (next[proposal.path] === proposal.value) delete next[proposal.path];
      else next[proposal.path] = proposal.value;
      return next;
    });
  };
  return {
    offered: isOffered(capabilities, "detailSuggestions"),
    status,
    proposals,
    taken,
    ask,
    toggle,
  };
}

/** The answer: its line, then a dashed chip per field; a tap takes one. */
function Suggestions({
  suggestion,
  disabled,
}: {
  suggestion: ReturnType<typeof useSuggestDetails>;
  disabled: boolean;
}) {
  const { status, proposals, taken, toggle } = suggestion;
  if (status.state !== "done" && status.state !== "failed") return null;
  return (
    <section aria-label="Suggested" className="flex flex-col gap-2">
      <p
        role={status.state === "failed" ? "alert" : "status"}
        className={cn(
          "t-cap m-0 flex items-center gap-1",
          status.state === "failed" ? "text-danger" : "text-ink-2",
        )}
      >
        {status.state === "failed" ? (
          <ErrorIcon aria-hidden className="size-3.5 shrink-0" />
        ) : (
          <AI aria-hidden className="size-3.5 shrink-0" />
        )}
        {status.message === "" ? "Suggested" : status.message}
      </p>
      {proposals.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {proposals.map((proposal) => {
            const on = taken[proposal.path] === proposal.value;
            return (
              <button
                key={proposal.path}
                type="button"
                data-slot="suggested-chip"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => toggle(proposal)}
                className={cn(
                  "t-cap relative inline-flex h-9 items-center gap-1.5 rounded-md border border-edge-2 border-dashed px-3 text-ink outline-none transition-colors after:absolute after:-inset-1 hover:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink disabled:opacity-50",
                  on && "border-solid bg-raised",
                )}
              >
                <span className="text-ink-2">{proposal.label}</span>
                {proposal.display}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** `to-finish-kind`: New item, its name, the six kinds; Add waits on a kind. */
function KindPane({
  row,
  saving,
  onKind,
  onName,
  onNameDone,
}: {
  row: PaneRow;
  saving: boolean;
  onKind: (row: PaneRow, kind: ApiItemType, name?: string) => void;
  onName: (row: PaneRow, name: string) => void;
  /** The name box was left, or Enter pressed in it: the name is theirs. */
  onNameDone: (row: PaneRow) => void;
}) {
  const [name, setName] = useNameBox(row, onName);
  const pick = (kind: ApiItemType) => {
    if (saving) return;
    feedback("detent");
    const typed = name.trim();
    onKind(row, kind, typed === "" ? undefined : typed);
  };
  usePaneKeys({
    digit: (index) => {
      const kind = PANE_KINDS[index];
      if (kind !== undefined) pick(kind);
    },
    // ⌘ Enter is Add, and Add waits on the kind: refused, nothing sent.
    primary: () => feedback("refuse"),
  });
  const nameId = `to-finish-name-${row.draft.id}`;
  return (
    <PaneBody
      footer={
        <>
          <p
            id={`${nameId}-why`}
            className="t-cap m-0 min-w-0 flex-1 text-ink-2"
          >
            Pick a kind first
          </p>
          <Button
            className="ml-auto bg-raised text-ink-3 hover:bg-raised active:scale-100 aria-disabled:opacity-100"
            aria-disabled
            aria-describedby={`${nameId}-why`}
            aria-keyshortcuts="Meta+Enter"
            onClick={() => feedback("refuse")}
          >
            Add an item
          </Button>
        </>
      }
    >
      <PaneHead row={row} read={false} />
      <div className="flex flex-col gap-2">
        <label htmlFor={nameId} className="t-cap text-ink-2">
          Name
        </label>
        <Input
          id={nameId}
          value={name}
          disabled={saving}
          onChange={(event) => setName(event.target.value)}
          {...leaving(() => onNameDone(row))}
          className="h-12"
        />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span id={`${nameId}-kind`} className="t-cap text-ink-2">
            Kind
          </span>
          <span className={CHIP}>Pick one</span>
        </div>
        <div
          role="radiogroup"
          aria-labelledby={`${nameId}-kind`}
          className="grid grid-cols-3 gap-2"
        >
          {PANE_KINDS.map((kind, index) => (
            // biome-ignore lint/a11y/useSemanticElements: a chip grid, the board's radiogroup of buttons.
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={false}
              aria-keyshortcuts={String(index + 1)}
              disabled={saving}
              onClick={() => pick(kind)}
              className="t-head flex h-12 items-center justify-center gap-2 rounded-md border border-edge bg-transparent text-ink outline-none transition-colors hover:bg-raised focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-act-ink active:bg-raised disabled:opacity-50"
            >
              <TypeGlyph type={kind} className="size-4 text-glyph" />
              {itemTypeLabel(kind)}
            </button>
          ))}
        </div>
      </div>
      {saving && (
        <p className="t-cap m-0 flex items-center gap-2 text-ink-2">
          <Spinner aria-hidden className="size-4" />
          Saving
        </p>
      )}
    </PaneBody>
  );
}

/**
 * A failed read: the blurred photo and Replace photo (A89). One the reader
 * never got to: the photo as it is, and Try again (CAPTURE-11).
 */
function FailedPane({
  row,
  onRetake,
}: {
  row: PaneRow;
  onRetake: (row: PaneRow) => void;
}) {
  const waits = waitsToRead(row.draft);
  return (
    <PaneBody>
      <PaneHead row={row} read={false} />
      {waits ? (
        <p className="t-body m-0 text-ink">
          The label reader didn't get to this photo.
        </p>
      ) : (
        <p className="t-body m-0 flex items-center gap-1.5 text-danger">
          <ErrorIcon aria-hidden className="size-4 shrink-0" />
          The label couldn't be read.
        </p>
      )}
      <div>
        <Button variant="outline" onClick={() => onRetake(row)}>
          {waits ? "Try again" : "Replace photo"}
        </Button>
      </div>
    </PaneBody>
  );
}

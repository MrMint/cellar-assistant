"use client";

/**
 * New list and List details as sheets (Social-Lists 25, 08: "was a page").
 * KIT § 4: a short form (six fields or fewer) that returns you where you
 * were is a sheet; a dialog from `md` up. The routes `/tier-lists/add` and
 * `/tier-lists/[id]/edit` stay, drawing the same form, for a link or a cold
 * open.
 *
 * `ListDetailsSheet` is the list page's "Details" (L1 mounts it): it draws
 * nothing for anyone but the list's maker (`canEditList`), so a visitor is
 * never offered a write the API would refuse.
 */

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { useNavigate } from "@/components/app/useNavigate";
import { useDraftOwner } from "@/lib/drafts/use-kept-draft";
import { DeleteTierListButton } from "../DeleteTierListButton";
import { FALLBACK_KIND, TierListForm } from "../TierListForm";
import { landOnCreatedList } from "./land-on-list";
import { asPrivacy, canEditList } from "./model";
import {
  changedDetails,
  detailsDraftKey,
  draftStorage,
  isWorthKeeping,
  keepDraft,
  type ListDetails,
  type NewListDraft,
  newListDraftKey,
  newListOver,
  readDetailsDraft,
  readDraft,
  storeDraft,
} from "./new-list-draft";

/** A kept draft, and whose turn it was read for (`useDraftOwner`). */
type ReadDraft = {
  turn: number;
  draft: NewListDraft;
  /** Read under a form already in use: set into it, not a new form (R-43). */
  late?: boolean;
};

export function NewListSheet({
  open,
  onOpenChange,
  listType,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The kind picked first (the one you have rated most, by default). */
  listType?: string;
}) {
  const navigate = useNavigate();
  // LST-77: the kept draft, read as the sheet opens. A draft of another kind
  // is not offered where a kind was asked for.
  const { owner, turn } = useDraftOwner();
  const draftKey = newListDraftKey(owner);
  const [read, setRead] = useState<ReadDraft | null>(null);
  const draft = read?.turn === turn ? read.draft : null;
  const late = read?.turn === turn && read.late === true;
  /** What was changed since it opened, and whose; untouched clears nothing. */
  const typed = useRef<{
    turn: number;
    values: NewListDraft;
    kind: string;
    /** Typed before the session said whose draft it is. */
    early: boolean;
  } | null>(null);
  const keyNow = useRef(draftKey);
  keyNow.current = draftKey;
  /** A create sent before the session answered ends after it. */
  const spend = useCallback(() => {
    typed.current = null;
    storeDraft(draftStorage(), draftKey ?? keyNow.current, null);
  }, [draftKey]);
  useEffect(() => {
    if (!open) {
      typed.current = null;
      setRead(null);
      return;
    }
    const kept = readDraft(draftStorage(), draftKey);
    const offered =
      kept !== null && (listType === undefined || kept.list_type === listType)
        ? kept
        : null;
    if (typed.current?.turn === turn) {
      // Typed before the session answered: kept from now on, over an older
      // draft of this kind (R-43).
      const { values, kind, early } = typed.current;
      const older = early && draftKey !== null ? offered : null;
      const now = older === null ? values : newListOver(older, values, kind);
      if (older !== null) setRead({ turn, draft: now, late: true });
      typed.current = {
        ...typed.current,
        values: now,
        early: early && draftKey === null,
      };
      keepDraft(draftStorage(), draftKey, now, kind);
      return;
    }
    setRead(offered === null ? null : { turn, draft: offered });
  }, [open, listType, draftKey, turn]);
  const onSubmitted = useCallback(
    (id: string) => {
      // WALK-17 / LST-76: land on the new list; the draft is spent.
      spend();
      landOnCreatedList(
        id,
        () => onOpenChange(false),
        (href) => navigate.push(href),
      );
    },
    [navigate, onOpenChange, spend],
  );
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New list"
      description={draft !== null ? "Your draft" : undefined}
      // Lists-desktop `new-list` (DSB-52, RA-20): a 560 form dialog.
      className="md:max-w-[560px]"
    >
      {open && (
        <TierListForm
          // A draft read after mount re-seeds the form once.
          key={`${turn}:${draft === null || late ? "blank" : "draft"}`}
          returned={late ? draft : null}
          onSubmitted={onSubmitted}
          // F-223 (V2-b-8): Cancel is a discard, so the next New list opens
          // blank. A dismissal (Esc, outside, a swipe) keeps the draft.
          onCancel={() => {
            spend();
            onOpenChange(false);
          }}
          onValuesChange={(values, startKind) => {
            // A restored draft's own kind is not a blank form's.
            const kind =
              draft === null ? startKind : (listType ?? FALLBACK_KIND);
            const kept = draft !== null || isWorthKeeping(values, kind);
            if (!kept && typed.current?.turn !== turn) return;
            typed.current = { turn, values, kind, early: draftKey === null };
            keepDraft(draftStorage(), draftKey, values, kind);
          }}
          // R-190: the dialog draws the form anew when the width crosses
          // `md`, as it does once on every cold desktop load.
          soFar={() => (typed.current?.turn === turn ? typed.current : null)}
          fromRatings={draft?.fromRatings ?? false}
          defaults={
            draft ?? {
              name: "",
              description: "",
              privacy: "PRIVATE",
              list_type: listType,
            }
          }
        />
      )}
    </ResponsiveDialog>
  );
}

export type ListDetailsData = {
  id: string;
  name: string;
  description: string | null;
  privacy: string;
  listType: string;
  itemCount: number;
  createdById: string;
};

type ListDetailsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tierList: ListDetailsData;
  /** The signed-in viewer; anyone but the maker gets nothing. */
  viewerId: string | null | undefined;
};

/** The guard runs before any hook: a visitor gets null, nothing else. */
export function ListDetailsSheet(props: ListDetailsSheetProps) {
  if (!canEditList(props.viewerId, props.tierList.createdById)) return null;
  return <OwnersListDetailsSheet {...props} />;
}

function OwnersListDetailsSheet({
  open,
  onOpenChange,
  tierList,
}: ListDetailsSheetProps) {
  const router = useRouter();
  const onSubmitted = useCallback(() => {
    onOpenChange(false);
    router.refresh();
  }, [onOpenChange, router]);

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="List details"
    >
      {open && (
        <div className="flex flex-col gap-4">
          <ListDetailsForm
            tierList={tierList}
            onSubmitted={onSubmitted}
            onCancel={() => onOpenChange(false)}
          />
          <div className="border-edge border-t pt-2">
            <DeleteTierListButton
              tierListId={tierList.id}
              name={tierList.name}
              itemCount={tierList.itemCount}
              listType={tierList.listType}
              onDeleted={() => onOpenChange(false)}
            />
          </div>
        </div>
      )}
    </ResponsiveDialog>
  );
}

/**
 * The details form with the list's values (the edit route draws it too).
 * LISTS-9: what you typed is kept as you type and offered when you come back
 * ("Your draft"), as New list does; Save and Cancel clear it. The draft and
 * the save carry only what was changed (L6): a list made private meanwhile
 * stays private.
 */
export function ListDetailsForm({
  tierList,
  onSubmitted,
  onCancel,
}: {
  tierList: ListDetailsData;
  onSubmitted: (id: string) => void;
  onCancel?: () => void;
}) {
  const { id } = tierList;
  const saved: ListDetails = {
    name: tierList.name,
    description: tierList.description ?? "",
    privacy: asPrivacy(tierList.privacy),
  };
  const savedText = JSON.stringify(saved);
  const { owner, turn } = useDraftOwner();
  const draftKey = detailsDraftKey(owner, id);
  /** What the form opened on: the draft, over the list as it was then. */
  const [read, setRead] = useState<{
    turn: number;
    draft: Partial<ListDetails> | null;
    base: ListDetails;
    /** Read under a form already in use: set into it, not a new form. */
    late?: boolean;
  } | null>(null);
  const {
    draft,
    base,
    late = false,
  } = read?.turn === turn ? read : { draft: null, base: saved };
  /** What was changed since it opened, and whose; untouched clears nothing. */
  const typed = useRef<{
    turn: number;
    changes: Partial<ListDetails> | null;
    /** Typed before the session said whose draft it is. */
    early: boolean;
  } | null>(null);
  const keyNow = useRef(draftKey);
  keyNow.current = draftKey;
  // After mount, so the page's first client render matches the server's.
  // Again when the list changes under a form nobody has touched.
  useEffect(() => {
    if (typed.current?.turn === turn) {
      // Typed before the session answered: kept from now on, over an older
      // draft (R-43). Both hold only what was changed.
      const { changes, early } = typed.current;
      const older =
        early && draftKey !== null
          ? readDetailsDraft(draftStorage(), draftKey)
          : null;
      const now = older === null ? changes : { ...older, ...changes };
      if (older !== null) {
        setRead((was) => ({
          turn,
          draft: now,
          base: was?.base ?? (JSON.parse(savedText) as ListDetails),
          late: true,
        }));
      }
      typed.current = {
        turn,
        changes: now,
        early: early && draftKey === null,
      };
      storeDraft(draftStorage(), draftKey, now);
      return;
    }
    setRead({
      turn,
      draft: readDetailsDraft(draftStorage(), draftKey),
      base: JSON.parse(savedText) as ListDetails,
    });
  }, [draftKey, turn, savedText]);
  /** A save sent before the session answered ends after it. */
  const spend = () => {
    typed.current = null;
    storeDraft(draftStorage(), draftKey ?? keyNow.current, null);
  };
  return (
    <div className="flex flex-col gap-2">
      {draft !== null && <p className="t-cap m-0 text-ink-2">Your draft</p>}
      <TierListForm
        returned={late ? draft : null}
        key={`${turn}:${draft === null || late ? "saved" : "draft"}:${JSON.stringify(base)}`}
        id={id}
        onSubmitted={(savedId) => {
          spend();
          onSubmitted(savedId);
        }}
        onCancel={
          onCancel === undefined
            ? undefined
            : () => {
                spend();
                onCancel();
              }
        }
        onValuesChange={(values) => {
          const changed = changedDetails(values, base);
          // Saved by now: nothing is left to keep.
          const left =
            Object.keys(changed).length > 0 &&
            Object.keys(changedDetails(values, saved)).length > 0;
          if (!left && typed.current?.turn !== turn) return;
          typed.current = {
            turn,
            changes: left ? changed : null,
            early: draftKey === null,
          };
          storeDraft(draftStorage(), draftKey, typed.current.changes);
        }}
        defaults={{ ...base, ...draft, list_type: tierList.listType }}
        saved={base}
      />
    </div>
  );
}

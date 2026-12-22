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
  detailsDraftKey,
  draftStorage,
  isWorthKeeping,
  keepDraft,
  type NewListDraft,
  newListDraftKey,
  readDraft,
  sameDetails,
  storeDraft,
} from "./new-list-draft";

/** A kept draft, and whose turn it was read for (`useDraftOwner`). */
type ReadDraft = { turn: number; draft: NewListDraft };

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
  /** The person who changed it since it opened; untouched clears nothing. */
  const touchedBy = useRef<number | null>(null);
  useEffect(() => {
    if (!open) {
      touchedBy.current = null;
      setRead(null);
      return;
    }
    if (touchedBy.current === turn) return;
    const kept = readDraft(draftStorage(), draftKey);
    setRead(
      kept !== null && (listType === undefined || kept.list_type === listType)
        ? { turn, draft: kept }
        : null,
    );
  }, [open, listType, draftKey, turn]);
  const onSubmitted = useCallback(
    (id: string) => {
      // WALK-17 / LST-76: land on the new list; the draft is spent.
      storeDraft(draftStorage(), draftKey, null);
      landOnCreatedList(
        id,
        () => onOpenChange(false),
        (href) => navigate.push(href),
      );
    },
    [navigate, onOpenChange, draftKey],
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
          key={`${turn}:${draft === null ? "blank" : "draft"}`}
          onSubmitted={onSubmitted}
          // F-223 (V2-b-8): Cancel is a discard, so the next New list opens
          // blank. A dismissal (Esc, outside, a swipe) keeps the draft.
          onCancel={() => {
            storeDraft(draftStorage(), draftKey, null);
            onOpenChange(false);
          }}
          onValuesChange={(values, startKind) => {
            // A restored draft's own kind is not a blank form's.
            const kind =
              draft === null ? startKind : (listType ?? FALLBACK_KIND);
            const kept = draft !== null || isWorthKeeping(values, kind);
            if (!kept && touchedBy.current !== turn) return;
            touchedBy.current = turn;
            keepDraft(draftStorage(), draftKey, values, kind);
          }}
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
 * ("Your draft"), as New list does; Save and Cancel clear it.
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
  const saved: NewListDraft = {
    name: tierList.name,
    description: tierList.description ?? "",
    privacy: asPrivacy(tierList.privacy),
    list_type: tierList.listType,
    fromRatings: false,
  };
  const { owner, turn } = useDraftOwner();
  const draftKey = detailsDraftKey(owner, id);
  const [read, setRead] = useState<ReadDraft | null>(null);
  const draft = read?.turn === turn ? read.draft : null;
  /** The person who changed it since it opened; untouched clears nothing. */
  const touchedBy = useRef<number | null>(null);
  // After mount, so the page's first client render matches the server's.
  useEffect(() => {
    if (touchedBy.current === turn) return;
    const kept = readDraft(draftStorage(), draftKey);
    setRead(kept === null ? null : { turn, draft: kept });
  }, [draftKey, turn]);
  const spend = () => storeDraft(draftStorage(), draftKey, null);
  return (
    <div className="flex flex-col gap-2">
      {draft !== null && <p className="t-cap m-0 text-ink-2">Your draft</p>}
      <TierListForm
        key={`${turn}:${draft === null ? "saved" : "draft"}`}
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
          const changed = !sameDetails(values, saved);
          if (!changed && touchedBy.current !== turn) return;
          touchedBy.current = turn;
          storeDraft(draftStorage(), draftKey, changed ? values : null);
        }}
        defaults={draft ?? saved}
      />
    </div>
  );
}

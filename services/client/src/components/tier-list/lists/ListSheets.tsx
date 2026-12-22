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
import { DeleteTierListButton } from "../DeleteTierListButton";
import { FALLBACK_KIND, TierListForm } from "../TierListForm";
import { landOnCreatedList } from "./land-on-list";
import { asPrivacy, canEditList } from "./model";
import {
  clearDraft,
  detailsDraftKey,
  draftStorage,
  keepDraft,
  type NewListDraft,
  readDetailsDraft,
  readDraft,
  sameDetails,
  storeDetailsDraft,
} from "./new-list-draft";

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
  // LST-77: the draft a dismissed sheet kept, read as the sheet opens. A
  // draft of another kind is not offered where a kind was asked for.
  const [draft, setDraft] = useState<NewListDraft | null>(null);
  const latest = useRef<{ values: NewListDraft; kind: string } | null>(null);
  const created = useRef(false);
  useEffect(() => {
    if (!open) return;
    const kept = readDraft(draftStorage());
    setDraft(
      kept !== null && (listType === undefined || kept.list_type === listType)
        ? kept
        : null,
    );
    latest.current = null;
    created.current = false;
  }, [open, listType]);
  const close = useCallback(
    (next: boolean) => {
      if (!next && !created.current && latest.current !== null) {
        keepDraft(draftStorage(), latest.current.values, latest.current.kind);
      }
      onOpenChange(next);
    },
    [onOpenChange],
  );
  const onSubmitted = useCallback(
    (id: string) => {
      // WALK-17 / LST-76: land on the new list; the draft is spent.
      created.current = true;
      clearDraft(draftStorage());
      landOnCreatedList(
        id,
        () => onOpenChange(false),
        (href) => navigate.push(href),
      );
    },
    [navigate, onOpenChange],
  );
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      title="New list"
      description={draft !== null ? "Your draft" : undefined}
      // Lists-desktop `new-list` (DSB-52, RA-20): a 560 form dialog.
      className="md:max-w-[560px]"
    >
      {open && (
        <TierListForm
          // A draft read after mount re-seeds the form once.
          key={draft === null ? "blank" : "draft"}
          onSubmitted={onSubmitted}
          // F-223 (V2-b-8): Cancel is a discard, so the next New list opens
          // blank. A dismissal (Esc, outside, a swipe) keeps the draft.
          onCancel={() => {
            clearDraft(draftStorage());
            latest.current = null;
            onOpenChange(false);
          }}
          onValuesChange={(values, startKind) => {
            // A restored draft's own kind is not a blank form's.
            latest.current = {
              values,
              kind: draft === null ? startKind : (listType ?? FALLBACK_KIND),
            };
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
  const [draft, setDraft] = useState<NewListDraft | null>(null);
  /** Changed since it opened; an untouched form never clears a draft. */
  const touched = useRef(false);
  // After mount, so the page's first client render matches the server's.
  useEffect(() => setDraft(readDetailsDraft(draftStorage(), id)), [id]);
  const spend = () => clearDraft(draftStorage(), detailsDraftKey(id));
  return (
    <div className="flex flex-col gap-2">
      {draft !== null && <p className="t-cap m-0 text-ink-2">Your draft</p>}
      <TierListForm
        key={draft === null ? "saved" : "draft"}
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
          if (!changed && !touched.current) return;
          touched.current = true;
          storeDetailsDraft(draftStorage(), id, changed ? values : null);
        }}
        defaults={draft ?? saved}
      />
    </div>
  );
}

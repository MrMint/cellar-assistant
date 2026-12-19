"use client";

import { type ReactElement, useRef, useState } from "react";
import { useClient, useMutation } from "urql";
import { BottomSheet } from "@/components/app/BottomSheet";
import {
  Add,
  type AppIcon,
  Cellar,
  Delete,
  Edit,
  Lists,
  Photo,
  ShareOut,
  Star,
} from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { useAppKey } from "@/components/app/overlays/app-keys";
import { Kbd } from "@/components/app/overlays/Kbd";
import { PRESS_CLASS, pressFeedback } from "@/components/app/overlays/press";
import { useNavigate } from "@/components/app/useNavigate";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import { AddToTierListModal } from "@/components/tier-list/AddToTierListModal";
import type { TierListEntityType } from "@/components/tier-list/constants";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { UpdateCellarItemMutation } from "@/lib/api/cellars";
import { UploadRejectedError, uploadFile } from "@/lib/api/files";
import {
  AddItemReviewMutation,
  AttachItemImageMutation,
  DeleteItemReviewMutation,
} from "@/lib/api/items";
import { unwrapResult } from "@/lib/api/result";
import { feedback, HapticOverlay } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { AddPhotoModal } from "../AddPhoto";
import { AddToCellarSheet } from "../AddToCellarActions";
import { bottleHref } from "../adapter";
import { DeleteBottleDialog } from "../DeleteBottleDialog";
import { ItemEditSheet } from "../ItemForm";
import { ItemShareSheet } from "../ItemShare";
import { addLabel, type ItemMenuAction, itemMenu } from "./item-menu";
import {
  canRemoveMyRating,
  type MoveTarget,
  type MyReview,
  moveBottle,
  moveTargets,
  removeMyRating,
} from "./item-writes";
import { useRefreshAfterWrite } from "./pane-refresh";

const ICON = {
  list: Lists,
  add: Add,
  share: ShareOut,
  photo: Photo,
  move: Cellar,
  edit: Edit,
  delete: Delete,
  removeRating: Star,
} as const satisfies Record<ItemMenuAction, AppIcon>;

/** The bottle the URL names, as the menu needs it. */
export type MenuBottle = {
  id: string;
  cellarId: string;
  isOwner: boolean;
  openAt: string | null;
  emptyAt: string | null;
  percentageRemaining: number;
  /** When it was added: the delete confirm's "Sealed · Oct 9, 2025" (ITM-34). */
  createdAt?: string | null;
};

export type ItemMenuProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemId: string;
  itemType: ApiItemType;
  itemName: string;
  /**
   * The creator's edit page (D7), or null. Non-null offers Edit details,
   * which opens the "Edit item" sheet over the page (D24); the route stays
   * for a cold load.
   */
  editHref: string | null;
  /**
   * The cellar the page is in, when no bottle is selected (a pane opened from
   * a shelf): the add opens on it (ITM-14). A selected bottle's cellar wins.
   */
  cellarId?: string | null;
  /** Your cellars (and co-owned) that "Add" and "Move" may use. */
  addableCellars: readonly MoveTarget[];
  /** How many of your bottles of it the page holds. */
  held: number;
  selected: MenuBottle | null;
  /**
   * Your next-up bottle here (the bottle block's lead), when the URL names
   * none of yours: Delete takes it, as the board's menu does
   * (Cellars-Bottles `delete` selects `nextUp`, H5-46).
   */
  nextUp?: MenuBottle | null;
  /** The kind's word for one: "bottle", "bag", "beer" (`blockNoun`). */
  noun?: string;
  myReview: MyReview | null;
  /**
   * DSA-89, from `md`: the header's "More" button. The menu is then a
   * popover at it, each row with its key (Cellars-desktop `item-menu`), and
   * L, A, E and "." work on the page.
   */
  trigger?: ReactElement;
};

/** The rows' keys on desktop (Cellars-desktop `item-menu`, Keys table). */
export const MENU_KEYS: Partial<Record<ItemMenuAction, string>> = {
  list: "L",
  add: "A",
  edit: "E",
};

/**
 * The bottle Delete removes (H5-143): the URL's own bottle when it is yours,
 * else the next-up bottle you hold here, else none (no Delete row).
 */
export function menuDeleteBottle(
  selected: MenuBottle | null,
  nextUp: MenuBottle | null,
): MenuBottle | null {
  if (selected !== null) return selected.isOwner ? selected : null;
  return nextUp?.isOwner === true ? nextUp : null;
}

function MenuRow({
  icon: Icon,
  label,
  destructive = false,
  onSelect,
  className,
}: {
  icon: AppIcon;
  label: string;
  destructive?: boolean;
  onSelect: () => void;
  className?: string;
}) {
  return (
    <li className={className}>
      <button
        type="button"
        {...pressFeedback()}
        onClick={() => {
          feedback("tick");
          onSelect();
        }}
        className={cn(
          "t-body relative flex min-h-13 w-full items-center gap-4 rounded-md px-1 text-left outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring",
          destructive ? "text-destructive" : "text-ink",
          PRESS_CLASS,
        )}
      >
        <Icon
          aria-hidden
          className={cn(
            "size-5 shrink-0",
            destructive ? "text-destructive" : "text-act-ink",
          )}
        />
        <span>{label}</span>
        <HapticOverlay />
      </button>
    </li>
  );
}

/**
 * The item's menu (Cellars-Pour's menu, CROSS-LOT): the rows `itemMenu`
 * allows, each opening its own sheet once this one has closed (two
 * overlapping vaul modals can leave `pointer-events: none` on body). Share
 * opens F2a's ShareSheet with the QR code; Remove my rating acts at once with
 * Undo (L7), and so does Move (MC-move).
 */
export function ItemMenu({
  open,
  onOpenChange,
  itemId,
  itemType,
  itemName,
  editHref,
  addableCellars,
  held,
  selected,
  nextUp = null,
  noun = "bottle",
  myReview,
  cellarId = null,
  trigger,
}: ItemMenuProps) {
  const refreshAfterWrite = useRefreshAfterWrite();
  const navigate = useNavigate();
  const afterClose = useRef<ItemMenuAction | null>(null);
  const [sheet, setSheet] = useState<ItemMenuAction | null>(null);
  const [, deleteReview] = useMutation(DeleteItemReviewMutation);
  const [, addReview] = useMutation(AddItemReviewMutation);
  const [, updateBottle] = useMutation(UpdateCellarItemMutation);
  const [, attachImage] = useMutation(AttachItemImageMutation);
  const client = useClient();

  const ownedBottle = selected?.isOwner === true;
  const ownsBottle = held > 0 || ownedBottle;
  const doomed = menuDeleteBottle(selected, nextUp);
  const targets =
    selected === null ? [] : moveTargets(addableCellars, selected.cellarId);
  const pageCellarId = selected?.cellarId ?? cellarId;
  const entries = itemMenu({
    addLabel: addLabel(addableCellars, held, pageCellarId),
    editHref,
    ownedBottle,
    heldBottle: doomed !== null,
    noun,
    canMove: targets.length > 0,
    canRemoveRating: canRemoveMyRating({ myReview, ownsBottle }),
    canAddPhoto: ownsBottle,
  });

  /**
   * Add photo (ITM-96): a photo of your bottle — its label or a receipt —
   * kept as a private image of the item (CR-8): it is yours, and not the
   * item's display image. A failure stays in the camera sheet.
   */
  const savePhoto = async (image: File) => {
    let fileId: string;
    try {
      fileId = await uploadFile(client, image, "item-image");
    } catch (cause) {
      if (cause instanceof UploadRejectedError) {
        throw new Error(cause.failure.message);
      }
      throw cause;
    }
    const attached = unwrapResult(
      (
        await attachImage({
          itemId,
          type: itemType,
          // Never on the item's public gallery.
          input: { fileId, isPublic: false },
        })
      ).data?.attachItemImage,
      "ItemImage",
    );
    if (!attached.ok) throw new Error(attached.error.message);
    setSheet(null);
    refreshAfterWrite();
    notify("Photo saved to your photos", { tone: "success" });
  };

  const removeRating = async () => {
    const result = await removeMyRating(
      { deleteReview, addReview },
      { itemId, type: itemType, myReview, ownsBottle },
    );
    if (!result.ok) {
      notify("Couldn’t remove your rating", {
        tone: "error",
        description: result.message,
      });
      return;
    }
    refreshAfterWrite();
    notify("Rating removed", {
      undo: () => {
        void result.undo().then((undone) => {
          if (!undone.ok) {
            notify("Couldn’t bring your rating back", {
              tone: "error",
              description: undone.message,
            });
          }
          refreshAfterWrite();
        });
      },
    });
  };

  const move = async (target: MoveTarget) => {
    if (selected === null) return;
    setSheet(null);
    const result = await moveBottle(updateBottle, {
      bottle: selected,
      to: target.id,
      targets,
    });
    if (!result.ok) {
      notify("Couldn’t move this bottle", {
        tone: "error",
        description: result.message,
      });
      return;
    }
    // The bottle's URL names its cellar: follow it there.
    navigate.replace(bottleHref(target.id, itemType, selected.id));
    notify(`Moved to ${target.name}`, {
      undo: () => {
        void result.undo().then((undone) => {
          if (!undone.ok) {
            notify("Couldn’t move it back", {
              tone: "error",
              description: undone.message,
            });
            return;
          }
          navigate.replace(
            bottleHref(selected.cellarId, itemType, selected.id),
          );
        });
      },
    });
  };

  const run = (action: ItemMenuAction) => {
    switch (action) {
      case "removeRating":
        void removeRating();
        return;
      case "add":
      case "delete":
      case "edit":
      case "list":
      case "move":
      case "photo":
      case "share":
        setSheet(action);
    }
  };

  // Desktop keys (Cellars-desktop Keys: L, A, "." ; E from the menu's hint).
  const desktopKey = (action: ItemMenuAction) => () => {
    if (trigger === undefined) return false;
    if (!entries.some((entry) => entry.action === action)) return false;
    onOpenChange(false);
    run(action);
    return true;
  };
  useAppKey("l", desktopKey("list"));
  useAppKey("a", desktopKey("add"));
  useAppKey("e", desktopKey("edit"));
  useAppKey(".", () => {
    if (trigger === undefined) return false;
    onOpenChange(!open);
    return true;
  });

  const close = (next: boolean) => {
    if (!next) setSheet(null);
  };
  const main = entries.filter((entry) => entry.last !== true);
  const last = entries.filter((entry) => entry.last === true);

  const desktopMenu =
    trigger === undefined ? null : (
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          role="menu"
          aria-label="More"
          data-testid="item-menu"
          side="bottom"
          align="end"
          sideOffset={8}
          className="flex w-[280px] flex-col p-2"
        >
          {[main, last].map((group, i) =>
            group.map((entry, j) => {
              const keys = MENU_KEYS[entry.action];
              return (
                <button
                  key={entry.action}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    feedback("tick");
                    onOpenChange(false);
                    run(entry.action);
                  }}
                  className={cn(
                    "t-body flex min-h-11 w-full items-center gap-3 rounded-md px-2 text-left outline-none hover:bg-raised focus-visible:bg-raised focus-visible:ring-2 focus-visible:ring-ring",
                    entry.destructive === true
                      ? "text-destructive"
                      : "text-ink",
                    i === 1 && j === 0 && "mt-1.5 border-rule border-t pt-1.5",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                  {keys !== undefined && <Kbd keys={keys} />}
                </button>
              );
            }),
          )}
        </PopoverContent>
      </Popover>
    );

  return (
    <>
      {desktopMenu}
      {trigger === undefined && (
        <BottomSheet
          open={open}
          onOpenChange={onOpenChange}
          onClosed={() => {
            const action = afterClose.current;
            afterClose.current = null;
            if (action !== null) run(action);
          }}
          title={itemName}
        >
          <ul data-testid="item-menu" className="flex flex-col pb-2">
            {[main, last].map((group, i) =>
              group.map((entry, j) => (
                <MenuRow
                  key={entry.action}
                  className={cn(
                    i === 1 && j === 0 && "mt-2 border-hair border-t pt-2",
                  )}
                  icon={ICON[entry.action]}
                  label={entry.label}
                  destructive={entry.destructive === true}
                  onSelect={() => {
                    afterClose.current = entry.action;
                    onOpenChange(false);
                  }}
                />
              )),
            )}
          </ul>
        </BottomSheet>
      )}

      <AddToCellarSheet
        open={sheet === "add"}
        onOpenChange={close}
        itemId={itemId}
        itemType={itemType}
        cellars={[...addableCellars]}
        cellarId={pageCellarId}
      />
      <AddPhotoModal
        open={sheet === "photo"}
        onClose={() => setSheet(null)}
        onCapture={savePhoto}
        title="Photo of this bottle"
      />
      {editHref !== null && (
        <ItemEditSheet
          open={sheet === "edit"}
          onOpenChange={close}
          itemId={itemId}
          type={itemType}
        />
      )}
      <AddToTierListModal
        open={sheet === "list"}
        onClose={() => setSheet(null)}
        entityId={itemId}
        entityType={itemType.toLowerCase() as TierListEntityType}
        entityName={itemName}
      />
      <ItemShareSheet
        open={sheet === "share"}
        onOpenChange={close}
        itemId={itemId}
        itemType={itemType}
        itemName={itemName}
      />
      {doomed !== null && (
        <DeleteBottleDialog
          open={sheet === "delete"}
          onOpenChange={close}
          itemType={itemType}
          itemName={itemName}
          cellarId={doomed.cellarId}
          bottleId={doomed.id}
          bottle={doomed}
        />
      )}
      {selected !== null && ownedBottle && (
        <BottomSheet
          open={sheet === "move"}
          onOpenChange={close}
          title="Move to"
          description="Its shelf spot clears; your logs stay."
        >
          <ul data-testid="move-targets" className="flex flex-col pb-2">
            {targets.map((target) => (
              <MenuRow
                key={target.id}
                icon={Cellar}
                label={target.name}
                onSelect={() => void move(target)}
              />
            ))}
          </ul>
        </BottomSheet>
      )}
    </>
  );
}

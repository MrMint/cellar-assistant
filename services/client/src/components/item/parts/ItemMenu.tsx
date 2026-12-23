"use client";

import {
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useClient, useMutation } from "urql";
import { BottomSheet } from "@/components/app/BottomSheet";
import {
  Add,
  type AppIcon,
  Cellar,
  Delete,
  Edit,
  ICON_STROKE,
  Lists,
  Photo,
  ShareOut,
  Star,
  Success,
} from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { useAppKey } from "@/components/app/overlays/app-keys";
import { Kbd } from "@/components/app/overlays/Kbd";
import { afterHistorySettles } from "@/components/app/overlays/layers";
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
import {
  EmptyCellarItemMutation,
  RemoveItemFromCellarMutation,
  UpdateCellarItemMutation,
} from "@/lib/api/cellars";
import { uploadFile } from "@/lib/api/files";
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
import { bottleHref, restoreBottleVariables } from "../adapter";
import { BottleForRestoreQuery, RestoreCellarItemMutation } from "../fragments";
import { ItemEditSheet } from "../ItemForm";
import { ItemShareSheet } from "../ItemShare";
import { PhotoRefusedError } from "../save-words";
import { addLabel, type ItemMenuAction, itemMenu } from "./item-menu";
import {
  canRemoveMyRating,
  finishBottle,
  type MoveTarget,
  type MyReview,
  moveBottle,
  movedNote,
  moveTargets,
  removeBottle,
  removeMyRating,
} from "./item-writes";
import { paneQuery, useIsInPane, useRefreshAfterWrite } from "./pane-refresh";

const ICON = {
  list: Lists,
  add: Add,
  share: ShareOut,
  photo: Photo,
  move: Cellar,
  edit: Edit,
  finish: Success,
  delete: Delete,
  removeRating: Star,
} as const satisfies Record<ItemMenuAction, AppIcon>;

/** The arrows, Home and End move between a menu's lines. Whether one did. */
const moveInMenu = (event: KeyboardEvent<HTMLElement>): boolean => {
  const lines = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]"),
  ];
  const at = lines.indexOf(document.activeElement as HTMLElement);
  const to = {
    ArrowDown: at + 1,
    ArrowUp: at === -1 ? -1 : at - 1,
    Home: 0,
    End: -1,
  }[event.key];
  if (to === undefined || lines.length === 0) return false;
  event.preventDefault();
  lines.at(to % lines.length)?.focus();
  return true;
};

/** The bottle the URL names, as the menu needs it. */
export type MenuBottle = {
  id: string;
  cellarId: string;
  isOwner: boolean;
  openAt: string | null;
  emptyAt: string | null;
  percentageRemaining: number;
  /** Its shelf spot, which a move clears and its Undo sets again. */
  location?: string | null;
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
   * none of yours: Mark finished and Remove take it, as the board's menu does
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
  /**
   * False where the keys are somebody else's: in the shelf's pane E edits the
   * cellar (R-543). The rows then draw none, and none work.
   */
  keys?: boolean;
  /**
   * The bar the menu sits in, given the "More" popover (null without a
   * `trigger`). It may be another bar at another width: the sheets are drawn
   * outside it and stay (R-274).
   */
  bar?: (more: ReactNode) => ReactNode;
};

/** The rows' keys on desktop (Cellars-desktop `item-menu`, Keys table). */
export const MENU_KEYS: Partial<Record<ItemMenuAction, string>> = {
  list: "L",
  add: "A",
  edit: "E",
};

/**
 * The bottle Mark finished and Remove act on (H5-143): the URL's own bottle when it is yours,
 * else the next-up bottle you hold here, else none (no rows).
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
 * opens F2a's ShareSheet with the QR code; Remove my rating (L7), Move
 * (MC-move), Mark finished and Remove (OWNER-4) act at once with Undo.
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
  keys: withKeys = true,
  bar,
}: ItemMenuProps) {
  const refreshAfterWrite = useRefreshAfterWrite();
  const isInPane = useIsInPane();
  const navigate = useNavigate();
  const afterClose = useRef<ItemMenuAction | null>(null);
  // A row picked in a menu the turn took away is not run by the next one.
  useEffect(() => {
    if (open) afterClose.current = null;
  }, [open]);
  const [sheet, setSheet] = useState<ItemMenuAction | null>(null);
  /** R-50: which opening of a sheet this is, for a save that outlives it. */
  const opening = useRef(0);
  const [, deleteReview] = useMutation(DeleteItemReviewMutation);
  const [, addReview] = useMutation(AddItemReviewMutation);
  const [, updateBottle] = useMutation(UpdateCellarItemMutation);
  const [, attachImage] = useMutation(AttachItemImageMutation);
  const [, emptyBottle] = useMutation(EmptyCellarItemMutation);
  const [, removeItem] = useMutation(RemoveItemFromCellarMutation);
  const [, restoreItem] = useMutation(RestoreCellarItemMutation);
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
    canFinish: doomed !== null && doomed.emptyAt === null,
    canMove: targets.length > 0,
    canRemoveRating: canRemoveMyRating({ myReview, ownsBottle }),
    canAddPhoto: ownsBottle,
  });

  /**
   * Add a private photo (ITM-96): a photo of your bottle — its label or a receipt —
   * kept as a private image of the item (CR-8): it is yours, and not the
   * item's display image. A failure stays in the camera sheet.
   */
  const savePhoto = async (image: File) => {
    const from = opening.current;
    const fileId = await uploadFile(client, image, "item-image");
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
    if (!attached.ok) throw new PhotoRefusedError(attached.error.code);
    if (opening.current === from) setSheet(null);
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

  /**
   * Leave a page a write has made stale. The closing sheet's own history Back
   * would cancel a replace made before it lands (ITEM-4), so wait for it; then
   * drop the pages held from before the write (RESILIENCE-4).
   */
  const goTo = (href: string) =>
    afterHistorySettles(() => {
      navigate.replace(href);
      refreshAfterWrite();
    });

  const move = async (target: MoveTarget) => {
    if (selected === null) return;
    setSheet(null);
    const result = await moveBottle(updateBottle, {
      bottle: selected,
      to: target.id,
      targets,
    });
    if (!result.ok) {
      notify(`Couldn’t move this ${noun}`, {
        tone: "error",
        description: result.message,
      });
      return;
    }
    // The bottle's URL names its cellar: follow it there.
    goTo(bottleHref(target.id, itemType, selected.id));
    notify(`Moved to ${target.name}`, {
      description: movedNote(selected.location),
      undo: () => {
        void result.undo().then((undone) => {
          if (!undone.ok) {
            notify("Couldn’t move it back", {
              tone: "error",
              description: undone.message,
            });
            return;
          }
          goTo(bottleHref(selected.cellarId, itemType, selected.id));
        });
      },
    });
  };

  const finish = async (bottle: MenuBottle) => {
    const result = await finishBottle(
      { empty: emptyBottle, update: updateBottle },
      bottle,
    );
    if (!result.ok) {
      notify(`Couldn’t finish this ${noun}`, {
        tone: "error",
        description: result.message,
      });
      return;
    }
    refreshAfterWrite();
    notify("Marked finished", {
      undo: () => {
        void result.undo().then((undone) => {
          refreshAfterWrite();
          if (undone.ok) return;
          notify("Couldn’t undo that", {
            tone: "error",
            description: undone.message,
          });
        });
      },
    });
  };

  const remove = async (bottle: MenuBottle) => {
    const { cellarId: from, id } = bottle;
    const result = await removeBottle(
      {
        // The whole row, read just before it goes, for the Undo (F-145).
        read: async () => {
          const data = await paneQuery(client)(BottleForRestoreQuery, {
            cellarId: from,
            bottleId: id,
          }).catch(() => null);
          const cellar = unwrapResult(data?.cellar, "Cellar");
          return cellar.ok ? restoreBottleVariables(cellar.data.item) : null;
        },
        remove: removeItem,
        restore: restoreItem,
      },
      bottle,
    );
    if (!result.ok) {
      notify(`Couldn’t remove this ${noun}`, {
        tone: "error",
        description: result.message,
      });
      return;
    }
    // Its page's URL may name nothing now: on to its cellar, read again. A pane
    // is beside the list it was opened from, which stays (R-462).
    if (isInPane) afterHistorySettles(refreshAfterWrite);
    else goTo(`/cellars/${from}/items`);
    const word = noun.charAt(0).toUpperCase() + noun.slice(1);
    notify(`${word} removed`, {
      undo: () => {
        void result.undo().then((undone) => {
          refreshAfterWrite();
          if (undone.ok) notify(`${word} back`);
          else {
            notify("Couldn’t undo that", {
              tone: "error",
              description: undone.message,
            });
          }
        });
      },
    });
  };

  const run = (action: ItemMenuAction) => {
    switch (action) {
      case "removeRating":
        void removeRating();
        return;
      case "finish":
        if (doomed !== null) void finish(doomed);
        return;
      case "delete":
        if (doomed !== null) void remove(doomed);
        return;
      case "add":
      case "edit":
      case "list":
      case "move":
      case "photo":
      case "share":
        opening.current += 1;
        setSheet(action);
    }
  };

  // Desktop keys (Cellars-desktop Keys: L, A, "." ; E from the menu's hint).
  const desktopKey = (action: ItemMenuAction) => () => {
    if (trigger === undefined || !withKeys) return false;
    if (!entries.some((entry) => entry.action === action)) return false;
    onOpenChange(false);
    run(action);
    return true;
  };
  useAppKey("l", desktopKey("list"));
  useAppKey("a", desktopKey("add"));
  useAppKey("e", desktopKey("edit"));
  useAppKey(".", () => {
    if (trigger === undefined || !withKeys) return false;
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
          onKeyDown={(event) => {
            // R-543: over a pane, no key goes on to the shelf beneath.
            if (moveInMenu(event) || (!withKeys && event.key !== "Escape")) {
              event.stopPropagation();
            }
          }}
          className="flex w-[280px] flex-col p-2"
        >
          {[main, last].map((group, i) =>
            group.map((entry, j) => {
              const keys = withKeys ? MENU_KEYS[entry.action] : undefined;
              const Icon = ICON[entry.action];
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
                  <Icon
                    aria-hidden
                    strokeWidth={ICON_STROKE}
                    className="size-5 shrink-0"
                  />
                  {/* R-498: beside its icon a long cellar name wraps, as on
                      the board, never cut. */}
                  <span className="min-w-0 flex-1 break-words">
                    {entry.label}
                  </span>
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
      {bar === undefined ? desktopMenu : bar(desktopMenu)}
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

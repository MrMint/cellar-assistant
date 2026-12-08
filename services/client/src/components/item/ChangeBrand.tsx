"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ChevronRight, ICON_STROKE } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { MakerSheet } from "@/components/brand/MakerSheet";
import type { ApiItemType } from "@/components/cellar-api/itemTypes";
import type { ApiFailure } from "@/lib/api/result";
import { feedback } from "@/lib/feedback";
import { isBrandChange, type ShownBrand, useBrandChange } from "./brand-change";

/** What a failed change says — the actor's English is never shown. */
export const brandChangeMessage = (error: ApiFailure): string =>
  error.code === "FORBIDDEN"
    ? "Only whoever added this can change its maker."
    : error.code === "TRANSPORT"
      ? "No connection — the maker wasn't changed. Try again."
      : "The maker wasn't changed. Try again.";

/**
 * D8 / CEL-53 / CEL-54 — "Wrong maker? Change it", one tap from the item
 * page, for the item's creator (the page renders it only for them;
 * `replaceItemBrand` refuses anyone else). A row with a chevron (Cellar-flow
 * Doors) opening the maker picker sheet (`MakerSheet`). Tapping a maker sets
 * it in one call and the toast offers Undo (design §4.7: a reversible change
 * does not ask first); picking the maker it already has changes nothing.
 */
export function ChangeBrand({
  type,
  itemId,
  itemName,
  shown,
  linkedBrandIds = [],
}: {
  type: ApiItemType;
  itemId: string;
  itemName: string;
  /** The brand the page shows, or `null` when it shows none. */
  shown: ShownBrand | null;
  /** Every brand the item is linked to, so Undo keeps a link it already had. */
  linkedBrandIds?: readonly string[];
}) {
  const brands = useBrandChange(type, itemId, linkedBrandIds);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const openSheet = () => {
    feedback("press");
    setError(null);
    setOpen(true);
  };

  const pick = async (name: string) => {
    if (!isBrandChange(shown, name)) {
      setOpen(false);
      return;
    }
    setPending(name);
    setError(null);
    const result = await brands.change(shown, name);
    setPending(null);
    if (!result.ok) {
      setError(brandChangeMessage(result.error));
      return;
    }
    setOpen(false);
    if (!result.changed) return;
    router.refresh();
    const { from, to } = result;
    notify(to === null ? "Maker removed" : `Maker changed to ${to.name}`, {
      undo: () => {
        void (async () => {
          const undone = await brands.undo(result);
          if (!undone.ok) {
            notify(brandChangeMessage(undone.error), { tone: "error" });
            return;
          }
          router.refresh();
          notify(
            from === null ? "Maker removed" : `Maker back to ${from.name}`,
          );
        })();
      },
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={openSheet}
        className="flex min-h-11 w-full items-center gap-3 rounded-md text-left outline-none active:bg-raised focus-visible:outline-2 focus-visible:outline-act-ink"
      >
        <span className="t-body min-w-0 flex-1 text-act-ink">
          {shown === null ? "Add the maker" : "Wrong maker? Change it"}
        </span>
        <ChevronRight
          aria-hidden
          strokeWidth={ICON_STROKE}
          className="size-5 shrink-0 text-ink-3"
        />
      </button>
      <MakerSheet
        open={open}
        onOpenChange={setOpen}
        itemName={itemName}
        selected={
          shown === null ? null : { id: shown.brandId, name: shown.name }
        }
        pending={pending}
        error={error}
        onPick={(name) => void pick(name)}
      />
    </>
  );
}

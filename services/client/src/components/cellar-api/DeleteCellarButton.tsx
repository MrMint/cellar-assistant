"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { useMutation } from "urql";
import { Delete } from "@/components/app/icons";
import { notify } from "@/components/app/notify";
import { useNavigate } from "@/components/app/useNavigate";
import { formatCount } from "@/components/cellar/list/model";
import { Button } from "@/components/ui/button";
import { CreateCellarMutation, DeleteCellarMutation } from "@/lib/api/cellars";
import { type ApiFailure, unwrapResult } from "@/lib/api/result";
import { ApiError } from "./ApiError";

type Privacy = "FRIENDS" | "PRIVATE" | "PUBLIC";

const items = (n: number): string =>
  `${formatCount(n)} ${n === 1 ? "item" : "items"}`;

/**
 * Why Delete is off (A30, CEL-19): "Holds 27 items. Empty it first." The
 * server refuses while any bottle row is left, finished ones included
 * (cellarbe #840, H5-20), and `itemCount` counts only those still in the
 * cellar (CEL-18), so the finished are named too.
 */
export const deleteRefusal = (
  inCellar: number,
  finished = 0,
): string | null => {
  if (inCellar > 0 && finished > 0) {
    return `Holds ${items(inCellar)} and ${formatCount(finished)} finished. Empty it first.`;
  }
  if (inCellar > 0) return `Holds ${items(inCellar)}. Empty it first.`;
  if (finished > 0) {
    return `Holds ${formatCount(finished)} finished ${finished === 1 ? "item" : "items"}. Remove them first.`;
  }
  return null;
};

/**
 * Delete cellar (lot-cellars-shelves-02, -09). The brief's rule for toast or
 * confirm: confirm only when Undo cannot bring back what the owner made. A
 * cellar holding bottles, in it or finished, is refused up front (A30: the
 * row is `aria-disabled` at 40% with its reason, still focusable, and a tap
 * does nothing; `deleteCellar` is a `ConflictError` then anyway). An empty one
 * goes at once, with an Undo toast: there is nothing in it to lose, so Undo
 * makes it again with the same name, privacy and co-owners.
 *
 * The count is from the last render and can be stale, so the server's own
 * refusal still shows, as an `ApiError`, when it disagrees.
 */
export function DeleteCellarButton({
  cellarId,
  cellarName,
  itemCount,
  finishedCount = 0,
  privacy,
  coOwnerIds,
}: {
  cellarId: string;
  cellarName: string;
  /** Bottles still in the cellar (`Cellar.itemCount`). */
  itemCount: number;
  /** Finished bottles (`Cellar.finishedCount`): they block a delete too. */
  finishedCount?: number;
  privacy: Privacy;
  coOwnerIds: readonly string[];
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const [error, setError] = useState<ApiFailure | null>(null);
  const [{ fetching }, deleteCellar] = useMutation(DeleteCellarMutation);
  const [, createCellar] = useMutation(CreateCellarMutation);

  const undo = useCallback(async () => {
    const response = await createCellar({
      input: { name: cellarName, privacy, coOwnerIds: [...coOwnerIds] },
    });
    const result = unwrapResult(
      response.data?.createCellar ?? undefined,
      "Cellar",
    );
    if (!result.ok) {
      notify(`Couldn't bring back ${cellarName}`, { tone: "error" });
      return;
    }
    router.refresh();
  }, [cellarName, coOwnerIds, createCellar, privacy, router]);

  const remove = useCallback(async () => {
    setError(null);
    const response = await deleteCellar({ cellarId });
    const result = unwrapResult(
      response.data?.deleteCellar ?? undefined,
      "DeletedCellar",
    );
    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate.push("/cellars");
    router.refresh();
    notify(`Deleted ${cellarName}`, { undo: () => void undo() });
  }, [cellarId, cellarName, deleteCellar, navigate, router, undo]);

  const refusal = deleteRefusal(itemCount, finishedCount);
  const off = refusal !== null || fetching;

  return (
    <section
      aria-label="Delete cellar"
      data-slot="delete-cellar"
      className="flex flex-col gap-1 border-line border-t pt-2"
    >
      <Button
        type="button"
        variant="quiet"
        className="h-13 justify-start self-stretch text-danger"
        aria-disabled={off || undefined}
        aria-busy={fetching || undefined}
        aria-describedby={refusal === null ? undefined : `${cellarId}-refusal`}
        onClick={() => {
          if (!off) void remove();
        }}
      >
        <Delete aria-hidden />
        Delete cellar
      </Button>
      {refusal !== null && (
        <p id={`${cellarId}-refusal`} className="t-cap m-0 text-ink-2">
          {refusal}
        </p>
      )}
      {error !== null && <ApiError error={error} />}
    </section>
  );
}

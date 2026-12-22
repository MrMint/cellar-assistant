"use client";

import { UserMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { flushSync } from "react-dom";
import { useMutation } from "urql";
import { ConfirmSheet } from "@/components/app/ConfirmSheet";
import { Delete, ICON_STROKE } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { notify } from "@/components/app/notify";
import { afterHistorySettles } from "@/components/app/overlays/layers";
import { useNavigate } from "@/components/app/useNavigate";
import { formatCount } from "@/components/cellar/list/model";
import { Button } from "@/components/ui/button";
import { DeleteCellarMutation } from "@/lib/api/cellars";
import { ActorErrorFieldsFragment } from "@/lib/api/errors";
import { graphql } from "@/lib/api/graphql";
import { type ApiFailure, unwrapResult } from "@/lib/api/result";
import { ApiError } from "./ApiError";

/** Undo for a delete: the same cellar, under its own id (CELLAR-14). */
export const RestoreCellarMutation = graphql(
  `
  mutation RestoreCellar($cellarId: ID!) {
    restoreCellar(cellarId: $cellarId) {
      __typename
      ... on Cellar {
        id
        name
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** A co-owner takes themselves out (CELLAR-19). */
export const LeaveCellarMutation = graphql(
  `
  mutation LeaveCellar($cellarId: ID!) {
    leaveCellar(cellarId: $cellarId) {
      __typename
      ... on LeftCellar {
        id
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

/** The names of the viewer's cellars, to say when one is used twice. */
export const MyCellarNamesQuery = graphql(
  `
  query MyCellarNames {
    myCellars(first: 100, section: MINE) {
      __typename
      ... on CellarConnection {
        edges {
          node {
            id
            name
          }
        }
      }
      ...ActorErrorFields
    }
  }
`,
  [ActorErrorFieldsFragment],
);

const bottles = (n: number): string =>
  `${formatCount(n)} ${n === 1 ? "bottle" : "bottles"}`;

/**
 * Why Delete is off (A30, CEL-19): "Holds 27 bottles. Empty it first." The
 * server refuses while any bottle row is left, finished ones included
 * (cellarbe #840, H5-20), and `itemCount` counts only those still in the
 * cellar (CEL-18), so the finished are named too.
 */
export const deleteRefusal = (
  inCellar: number,
  finished = 0,
): string | null => {
  if (inCellar > 0 && finished > 0) {
    return `Holds ${bottles(inCellar)} and ${formatCount(finished)} finished. Empty it first.`;
  }
  if (inCellar > 0) return `Holds ${bottles(inCellar)}. Empty it first.`;
  if (finished > 0) {
    return `Holds ${formatCount(finished)} finished ${finished === 1 ? "bottle" : "bottles"}. Remove them first.`;
  }
  return null;
};

/**
 * Delete cellar (lot-cellars-shelves-02, -09). The brief's rule for toast or
 * confirm: confirm only when Undo cannot bring back what the owner made. A
 * cellar holding bottles, in it or finished, is refused up front (A30: the
 * row is `aria-disabled` at 40% with its reason, still focusable, and a tap
 * does nothing; `deleteCellar` is a `ConflictError` then anyway). An empty one
 * goes at once, with an Undo toast that brings the same cellar back.
 *
 * The count is from the last render and can be stale, so the server's own
 * refusal still shows, as an `ApiError`, when it disagrees.
 */
export function DeleteCellarButton({
  cellarId,
  cellarName,
  itemCount,
  finishedCount = 0,
}: {
  cellarId: string;
  cellarName: string;
  /** Bottles still in the cellar (`Cellar.itemCount`). */
  itemCount: number;
  /** Finished bottles (`Cellar.finishedCount`): they block a delete too. */
  finishedCount?: number;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const [error, setError] = useState<ApiFailure | null>(null);
  const [{ fetching }, deleteCellar] = useMutation(DeleteCellarMutation);
  const [, restoreCellar] = useMutation(RestoreCellarMutation);

  const undo = useCallback(async () => {
    const response = await restoreCellar({ cellarId });
    const result = unwrapResult(
      response.data?.restoreCellar ?? undefined,
      "Cellar",
    );
    if (!result.ok) {
      notify(`Couldn't bring back ${cellarName}`, { tone: "error" });
      return;
    }
    router.refresh();
    notify(`${result.data.name} is back`);
  }, [cellarId, cellarName, restoreCellar, router]);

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
      {finishedCount > 0 && (
        <Link
          href={`/cellars/${cellarId}/items?status=finished`}
          className="t-cap inline-flex min-h-11 items-center self-start"
        >
          See finished bottles
        </Link>
      )}
      {error !== null && <ApiError error={error} />}
    </section>
  );
}

/**
 * Leave this cellar (CELLAR-19), where the creator has Delete. A confirm, not
 * Undo: only the creator can add someone back.
 */
export function LeaveCellarButton({
  cellarId,
  cellarName,
  creator,
}: {
  cellarId: string;
  cellarName: string;
  creator: string;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [{ fetching }, leaveCellar] = useMutation(LeaveCellarMutation);

  const leave = async () => {
    const response = await leaveCellar({ cellarId });
    const result = unwrapResult(
      response.data?.leaveCellar ?? undefined,
      "LeftCellar",
    );
    // Now, so the sheet's Back is under way before `afterHistorySettles`.
    flushSync(() => setOpen(false));
    if (!result.ok) {
      notify(`Couldn't leave ${cellarName}. Try again.`, { tone: "error" });
      return;
    }
    notify(`You left ${cellarName}`);
    afterHistorySettles(() => {
      navigate.push("/cellars");
      router.refresh();
    });
  };

  return (
    <section
      aria-label="Leave this cellar"
      data-slot="leave-cellar"
      className="flex flex-col border-line border-t pt-2"
    >
      <Button
        type="button"
        variant="quiet"
        className="h-13 justify-start self-stretch text-danger"
        onClick={() => setOpen(true)}
      >
        <UserMinus aria-hidden strokeWidth={ICON_STROKE} />
        Leave this cellar
      </Button>
      <ConfirmSheet
        open={open}
        onOpenChange={setOpen}
        title={`Leave ${cellarName}?`}
        description={`You stop being a co-owner. The bottles stay, and only ${creator} can add you back.`}
        cancelLabel="Stay"
        confirmLabel="Leave"
        pending={fetching}
        onConfirm={() => void leave()}
      />
    </section>
  );
}

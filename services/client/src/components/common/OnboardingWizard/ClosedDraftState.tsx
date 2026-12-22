"use client";

import { useQuery } from "urql";
import { ErrorState } from "@/components/app/EmptyState";
import { Link } from "@/components/app/Link";
import { MovedBottleQuery } from "@/components/item/fragments";
import { Button } from "@/components/ui/button";
import { unwrapResult } from "@/lib/api/result";
import type { ClosedDraft } from "./actors/types";
import { finishedHref } from "./adapter";

/** R-32: a draft opened after it was finished or deleted, with no form. */
export function ClosedDraftState({ closed }: { closed: ClosedDraft }) {
  const finished = closed.how === "finished";
  const [{ data }] = useQuery({
    query: MovedBottleQuery,
    variables: { bottleId: closed.bottleId },
    pause: !finished,
    requestPolicy: "network-only",
  });
  const cellars = unwrapResult(data?.myCellars, "CellarConnection");
  const cellar = cellars.ok
    ? cellars.data.edges.find(({ node }) => node.item != null)?.node
    : undefined;
  const item = cellar?.item?.item;
  return (
    <ErrorState
      title={
        finished ? "This draft is already finished" : "This draft was deleted"
      }
      reason={
        finished
          ? "It was finished here or on another device, so there is nothing left to add."
          : "It was deleted here or on another device."
      }
      action={
        cellar === undefined || item == null ? undefined : (
          <Button variant="outline" asChild>
            <Link
              underline="none"
              href={finishedHref({
                type: item.type,
                itemId: item.id,
                cellarId: cellar.id,
                cellarItemId: closed.bottleId,
              })}
            >
              View
            </Link>
          </Button>
        )
      }
    />
  );
}

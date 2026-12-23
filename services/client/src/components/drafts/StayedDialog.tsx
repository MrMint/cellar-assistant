"use client";

import { useEffect, useRef, useState } from "react";
import { useClient } from "urql";
import { ChevronRight } from "@/components/app/icons";
import { Link } from "@/components/app/Link";
import { ResponsiveDialog } from "@/components/app/ResponsiveDialog";
import { TypeGlyph } from "@/components/app/TypeChip";
import { finishedHref } from "@/components/common/OnboardingWizard/adapter";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { BatchEntriesQuery } from "@/lib/api/batch";
import type { ResultOf } from "@/lib/api/graphql";
import { unwrapResult } from "@/lib/api/result";
import { DraftThumb } from "./DraftThumb";
import { StayedDraftQuery } from "./queries";

const PAGE = 25;

type Stayed = Extract<
  NonNullable<ResultOf<typeof StayedDraftQuery>["itemOnboarding"]>,
  { readonly __typename: "ItemOnboarding" }
>;

/**
 * "See them" (`undone`): the drinks an Undo left in, because somebody poured
 * or moved a bottle since. Each opens its drink.
 */
export function StayedDialog({
  batchId,
  onClose,
}: {
  /** Null while it is closed. */
  batchId: string | null;
  onClose: () => void;
}) {
  const client = useClient();
  const [list, setList] = useState<readonly Stayed[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "failed" | "ready">("loading");

  /** Only the last read asked for is drawn. */
  const asked = useRef(0);
  const load = async (id: string, after: string | null) => {
    asked.current += 1;
    const mine = asked.current;
    setState("loading");
    const fresh = { requestPolicy: "network-only" } as const;
    const { data } = await client
      .query(
        BatchEntriesQuery,
        { id, status: ["STAYED"], first: PAGE, after },
        fresh,
      )
      .toPromise();
    if (asked.current !== mine) return;
    const entries = data?.bottleBatch?.entries;
    if (entries == null) {
      setState("failed");
      return;
    }
    const ids = [
      ...new Set(
        entries.edges
          .map(({ node }) => node.draftId)
          .filter((draftId) => draftId !== null),
      ),
    ];
    const read = await Promise.all(
      ids.map(async (onboardingId) => {
        const answer = await client
          .query(StayedDraftQuery, { onboardingId }, fresh)
          .toPromise();
        const draft = unwrapResult(
          answer.data?.itemOnboarding,
          "ItemOnboarding",
        );
        return draft.ok ? draft.data : null;
      }),
    );
    if (asked.current !== mine) return;
    const found = read.filter((draft) => draft !== null);
    if (ids.length > 0 && found.length === 0) {
      setState("failed");
      return;
    }
    setList((now) => {
      const had = after === null ? [] : now;
      const seen = new Set(had.map((draft) => draft.id));
      return [...had, ...found.filter((draft) => !seen.has(draft.id))];
    });
    setNext(
      entries.pageInfo.hasNextPage
        ? (entries.pageInfo.endCursor ?? null)
        : null,
    );
    setState("ready");
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: opening it reads it once.
  useEffect(() => {
    if (batchId === null) {
      asked.current += 1;
      return;
    }
    setList([]);
    setNext(null);
    void load(batchId, null);
  }, [batchId]);

  return (
    <ResponsiveDialog
      open={batchId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Not taken out"
      description="A bottle was poured or moved since."
    >
      <div className="flex flex-col gap-3 pb-4">
        {list.length > 0 && (
          <ul
            // biome-ignore lint/a11y/noRedundantRoles: `list-none` drops the role in WebKit
            role="list"
            className="m-0 list-none divide-y divide-hair p-0"
          >
            {list.map((draft) => {
              const row = (
                <>
                  <DraftThumb
                    imageUrl={draft.imageUrl}
                    glyph={
                      <TypeGlyph
                        type={draft.itemType}
                        className="size-5 text-glyph"
                      />
                    }
                    className="size-11 rounded-sm"
                    sizes="44px"
                  />
                  <span className="t-body min-w-0 flex-1 wrap-break-word text-ink">
                    {draft.displayName ?? "No name"}
                  </span>
                </>
              );
              const look = "flex min-h-14 items-center gap-3 py-1.5";
              return (
                <li key={draft.id}>
                  {draft.itemId === null ? (
                    <span className={look}>{row}</span>
                  ) : (
                    <Link
                      href={finishedHref({
                        type: draft.itemType,
                        itemId: draft.itemId,
                      })}
                      underline="none"
                      className={look}
                    >
                      {row}
                      <ChevronRight
                        aria-hidden
                        className="size-4 shrink-0 text-ink-3"
                      />
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div role="status" className="empty:hidden">
          {state === "loading" ? (
            <span className="t-body flex items-center gap-2 text-ink-2">
              <Spinner aria-hidden />
              Loading
            </span>
          ) : state === "failed" ? (
            <span className="t-body text-ink">Couldn’t load these.</span>
          ) : null}
        </div>
        {batchId !== null &&
          (state === "failed" || (state === "ready" && next !== null)) && (
            <Button
              variant="outline"
              className="self-start"
              onClick={() => void load(batchId, next)}
            >
              {state === "failed" ? "Try again" : "Show more"}
            </Button>
          )}
      </div>
    </ResponsiveDialog>
  );
}

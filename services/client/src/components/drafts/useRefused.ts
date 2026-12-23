"use client";

import { useEffect, useRef, useState } from "react";
import { type Client, useClient } from "urql";
import { batchState } from "@/components/batch/batch-words";
import { BatchEntriesQuery, type BottleBatch } from "@/lib/api/batch";
import { unwrapResult } from "@/lib/api/result";
import type { FinishManyLoad, LoadedDraft } from "./load";
import { draftOf } from "./needs";
import { NeedsDetailsDraftQuery } from "./queries";

const FRESH = { requestPolicy: "network-only" } as const;
/** As many as are read by name; past them only the counts speak. */
const NAMED = 25;

export type Refused = {
  /** The drafts it couldn't add that are still To finish's. */
  readonly drafts: readonly LoadedDraft[];
  /** How many more there are than are named. */
  readonly more: number;
  /** Those it couldn't add that were finished or deleted since. */
  readonly gone: { readonly drinks: number; readonly bottles: number };
};

/** Null when it couldn't be read. */
const read = async (client: Client, id: string): Promise<Refused | null> => {
  const { data } = await client
    .query(BatchEntriesQuery, { id, status: ["FAILED"], first: NAMED }, FRESH)
    .toPromise();
  const entries = data?.bottleBatch?.entries;
  if (entries == null) return null;
  const drafts: LoadedDraft[] = [];
  const gone = { drinks: 0, bottles: 0 };
  let lost = false;
  await Promise.all(
    entries.edges.map(async ({ node: { draftId, bottles } }) => {
      if (draftId === null) return;
      const { data } = await client
        .query(NeedsDetailsDraftQuery, { onboardingId: draftId }, FRESH)
        .toPromise();
      const found = unwrapResult(data?.itemOnboarding, "ItemOnboarding");
      if (found.ok && !CLOSED.has(found.data.status)) {
        drafts.push(draftOf(found.data));
      } else if (found.ok || found.error.code === "NOT_FOUND") {
        gone.drinks += 1;
        gone.bottles += bottles;
      } else lost = true;
    }),
  );
  if (lost) return null;
  const place = new Map(entries.edges.map(({ node }, n) => [node.draftId, n]));
  return {
    drafts: drafts.sort(
      (a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0),
    ),
    more: Math.max(0, (entries.totalCount ?? 0) - entries.edges.length),
    gone,
  };
};

const CLOSED: ReadonlySet<string> = new Set([
  "CONFIRMED",
  "MATCHED",
  "DISCARDED",
]);

/**
 * R-404: the drafts a batch of them could not add, by name, as they are now:
 * read again with the page (`many`), so one put right since says so. Null
 * while there are none, or none are known.
 */
export function useRefused(
  batch: BottleBatch | null,
  many: FinishManyLoad | null,
): Refused | null {
  const client = useClient();
  const [held, setHeld] = useState<{ of: string; refused: Refused } | null>(
    null,
  );
  const state = batch === null ? null : batchState(batch);
  const of =
    batch !== null &&
    batch.action === "CONFIRM_DRAFTS" &&
    (state === "failed" || state === "done" || state === "stopped") &&
    batch.drinksDone < batch.drinksTotal
      ? `${batch.id} ${batch.status} ${batch.finishedAt ?? ""}`
      : null;
  const id = batch?.id ?? null;
  const asked = useRef(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: again with each read of the page.
  useEffect(() => {
    asked.current += 1;
    if (of === null || id === null) return;
    const mine = asked.current;
    void read(client, id).then((refused) => {
      if (asked.current === mine && refused !== null) {
        setHeld({ of, refused });
      }
    });
  }, [client, id, of, many]);
  return held !== null && held.of === of ? held.refused : null;
}

/**
 * The batch as its panel says it: what was finished or deleted since is no
 * failure of its, and nothing is "no longer there" that is named under it.
 */
export const asItStands = (
  batch: BottleBatch,
  refused: Refused | null,
): BottleBatch => {
  if (refused === null) return batch;
  const { drinks, bottles } = refused.gone;
  const { stuck, ...rest } = batch as BottleBatch & { stuck?: boolean };
  const bottlesFailed = Math.max(0, batch.bottlesFailed - bottles);
  const none = refused.drafts.length === 0 && refused.more === 0;
  return {
    ...rest,
    ...(stuck === true && none ? { stuck } : {}),
    status:
      batch.status === "FAILED" && none && drinks > 0
        ? "COMPLETED"
        : batch.status,
    bottlesTotal: batch.bottlesTotal - (batch.bottlesFailed - bottlesFailed),
    bottlesFailed,
    drinksTotal: Math.max(batch.drinksDone, batch.drinksTotal - drinks),
  };
};

/** Stopped, and what it had left went in some other way: it is over. */
export const nothingLeft = (batch: BottleBatch): BottleBatch => ({
  ...batch,
  status: "COMPLETED",
  bottlesTotal: batch.bottlesDone + batch.bottlesSkipped,
  bottlesFailed: 0,
  drinksTotal: batch.drinksDone,
});

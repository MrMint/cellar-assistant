/**
 * R-621: a run's photo can be finished away from the run: on its draft's own
 * page (None of these, More fields), on To finish, in another tab. The run
 * asks the server how each stands, so its row says so, with the Undo.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { type Client, useClient } from "urql";
import { closeSettled } from "@/components/common/OnboardingWizard/actors/closeOnboarding";
import {
  closedDraft,
  drinkOfBottle,
  readDraftNow,
  within,
} from "@/components/common/OnboardingWizard/draft-bottles";
import {
  readFinishedDraft,
  stillFiling,
} from "@/components/common/OnboardingWizard/finished-draft";
import { chunk } from "@/components/capture/import/plan";
import { type CaptureQueue, type CaptureRow, isToFinish } from "./captures";

/** Drafts read together. */
const AT_ONCE = 6;
/** A new finish's bottles are filed just after it: asked for again. */
const ASK_MS = 1_000;
const ASKS = 5;
/** How long Done waits for an answer. */
const DONE_WAITS_MS = 4_000;

/** Its draft can have ended, or come back, without the run being told. */
const canHaveMoved = (row: CaptureRow): boolean =>
  row.onboardingId !== undefined &&
  row.busy !== true &&
  (isToFinish(row) ||
    row.status === "over" ||
    (row.status === "undone" && row.draftDone === true) ||
    (row.status === "added" &&
      (row.reopens !== undefined ||
        (row.cellarItemId === undefined && row.batchId === undefined))));

type Patch = Partial<Omit<CaptureRow, "id">>;

/** What its draft says of `row`; null when that is what it says already. */
const standsAs = async (
  client: Client,
  row: CaptureRow,
  onboardingId: string,
): Promise<{ patch: Patch | null; isFiling: boolean }> => {
  const same = { patch: null, isFiling: false };
  // A finish here closes its draft just after it answers.
  await closeSettled(onboardingId);
  const now = await readDraftNow(client, onboardingId);
  if (now === null) return same;
  const closed = closedDraft(onboardingId, now);
  if (closed === undefined) {
    const isBack =
      row.status === "over" ||
      (row.status === "added" && now.reopenCount > (row.reopens ?? Infinity));
    return isBack ? { patch: { status: "what" }, isFiling: false } : same;
  }
  if (closed.how === "deleted") {
    return { patch: { status: "over", reason: "Deleted" }, isFiling: false };
  }
  if (row.status === "added" && row.reopens === now.reopenCount) return same;
  const draft = await readFinishedDraft(client, onboardingId);
  const { placed, bottleIds, batchId } = draft;
  if (placed === undefined) {
    return {
      patch: { status: "over", reason: row.reason ?? "Finished" },
      isFiling: stillFiling(draft, Date.now()),
    };
  }
  const { id, type } = placed.item;
  const name =
    (await drinkOfBottle(client, placed.cellarItemId))?.name ??
    draft.displayName ??
    row.name ??
    row.fileName;
  return {
    patch: {
      status: "added",
      reason: undefined,
      itemId: id,
      itemType: type,
      name,
      cellarId: placed.cellarId,
      cellarItemId: placed.cellarItemId,
      cellarItemIds: bottleIds.length > 1 ? bottleIds : undefined,
      batchId,
      draftDone: true,
      reopens: draft.reopenCount,
      match: draft.status === "MATCHED" ? { type, id, name } : undefined,
    },
    isFiling: false,
  };
};

/** Asks after every row that can have moved. True: some are still filing. */
export const lookAtRows = async (
  client: Client,
  queue: CaptureQueue,
): Promise<boolean> => {
  let isFiling = false;
  for (const some of chunk(queue.snapshot().rows.filter(canHaveMoved), AT_ONCE))
    await Promise.all(
      some.map(async (row) => {
        const stands = await standsAs(
          client,
          row,
          row.onboardingId ?? "",
        ).catch(() => null);
        if (stands === null) return;
        // Something was done with it here meanwhile: that is newer.
        if (!queue.snapshot().rows.includes(row)) return;
        if (stands.patch !== null) queue.settle(row.id, stands.patch);
        isFiling ||= stands.isFiling;
      }),
    );
  return isFiling;
};

/**
 * {@link lookAtRows} each time the run is shown: opened, or its tab come back
 * to. `look` asks again; `settled` is for Done, which says how many are left.
 */
export function useFinishedRows(queue: CaptureQueue): {
  look: () => void;
  settled: () => Promise<void>;
  /** The first answer is in. */
  isLooked: boolean;
} {
  const client = useClient();
  const [isLooked, setLooked] = useState(false);
  const looking = useRef<Promise<void>>(Promise.resolve());
  const again = useRef<ReturnType<typeof setTimeout>>(undefined);
  const look = useCallback(
    (asksLeft = ASKS) => {
      clearTimeout(again.current);
      looking.current = looking.current.then(async () => {
        const isFiling = await lookAtRows(client, queue);
        setLooked(true);
        if (!isFiling || asksLeft <= 1) return;
        again.current = setTimeout(() => look(asksLeft - 1), ASK_MS);
      });
    },
    [client, queue],
  );
  useEffect(() => {
    const onShown = () => {
      if (document.visibilityState === "visible") look();
    };
    onShown();
    document.addEventListener("visibilitychange", onShown);
    window.addEventListener("focus", onShown);
    return () => {
      document.removeEventListener("visibilitychange", onShown);
      window.removeEventListener("focus", onShown);
      clearTimeout(again.current);
    };
  }, [look]);
  return {
    look: useCallback(() => look(), [look]),
    settled: useCallback(async () => {
      await within(looking.current, DONE_WAITS_MS);
    }, []),
    isLooked,
  };
}

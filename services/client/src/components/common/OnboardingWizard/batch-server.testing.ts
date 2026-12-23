/**
 * For tests: the API's side of an ADD batch, as `BottleBatchJobActor` keeps
 * it. The same id again answers with the batch as it stands and writes
 * nothing; a refused cellar keeps no batch; an undone one is over.
 *
 * The test holds the cellars: `put` files a bottle, `take` takes some out and
 * answers which came (the rest stay). With `drafts` it finishes one draft too,
 * as CONFIRM_DRAFTS does.
 */
type Item = { id: string; type: string };
type Entry = { id: string; status: "DONE" | "FAILED" | "UNDONE" | "STAYED" };
type Batch = {
  id: string;
  status: "COMPLETED" | "UNDONE";
  cellarId: string;
  item: Item;
  entries: Entry[];
  /** CONFIRM_DRAFTS: the draft it finished. */
  draftId?: string;
};
/** The test's drafts, as a batch finishes them. */
type Drafts = {
  /** Closes it: what goes in, and where. Null: it isn't ready. */
  claim: (
    draftId: string,
  ) => { cellarId: string; item: Item; bottleIds: readonly string[] } | null;
  reopen: (draftId: string) => void;
};
type Variables = Record<string, unknown>;

const refusal = (code: string, reason: string | null = null) => ({
  __typename: code === "CONFLICT" ? "ConflictError" : "NotFoundError",
  code,
  reason,
  retryAt: null,
  message: "batch 7f2 of cellar_items refused",
});

/** `DraftBottles`: which of the ids asked for are in a cellar. */
export const bottlesIn = (
  shelf: ReadonlyMap<string, { cellarId: string; item: Item }>,
  asked: Variables,
) => ({
  myCellars: {
    __typename: "CellarConnection",
    edges: [
      ...new Set([...shelf.values()].map(({ cellarId }) => cellarId)),
    ].map((cellarId) => ({
      node: {
        __typename: "Cellar",
        id: cellarId,
        ...Object.fromEntries(
          [0, 1, 2, 3, 4, 5].map((n) => {
            const id = String(asked[`id${n}`]);
            const bottle = shelf.get(id);
            return [
              `bottle${n}`,
              bottle?.cellarId === cellarId
                ? {
                    __typename: "CellarItem",
                    id,
                    createdAt: "2030-01-01T00:00:00Z",
                    item: { __typename: "Wine", name: "", ...bottle.item },
                  }
                : null,
            ];
          }),
        ),
      },
    })),
  },
});

export const batchServer = ({
  put,
  take,
  refuses = () => false,
  nameOf = (cellarId) => cellarId,
  drafts,
}: {
  put: (bottleId: string, item: Item, cellarId: string) => void;
  take: (bottleIds: readonly string[], cellarId: string) => readonly string[];
  refuses?: (cellarId: string) => boolean;
  nameOf?: (cellarId: string) => string;
  drafts?: Drafts;
}) => {
  const batches = new Map<string, Batch>();
  /** So many of an add's bottles fail, and again on each resume. */
  let failing = 0;
  const idsOf = ({ entries }: Batch, ...of: Entry["status"][]) =>
    entries.filter(({ status }) => of.includes(status)).map(({ id }) => id);
  const dto = (batch: Batch) => {
    const sum = (status: Entry["status"]) => idsOf(batch, status).length;
    const went = batch.entries.length - sum("FAILED");
    return {
      __typename: "BottleBatch",
      id: batch.id,
      action: batch.draftId === undefined ? "ADD" : "CONFIRM_DRAFTS",
      status: batch.status,
      createdAt: "2030-01-01T00:00:00Z",
      finishedAt: "2030-01-01T00:00:00Z",
      undoableUntil: "2030-01-02T00:00:00Z",
      bottlesTotal: batch.entries.length,
      bottlesDone: sum("DONE"),
      bottlesFailed: sum("FAILED"),
      bottlesSkipped: 0,
      bottlesUndone: sum("UNDONE"),
      bottlesStayed: sum("STAYED"),
      drinksTotal: 0,
      drinksDone: 0,
      draftsMade: 0,
      draftsStayed: 0,
      draftsToFinish: 0,
      stayedDraftCellars: { __typename: "BatchCellarConnection", edges: [] },
      locationsCleared: 0,
      checkInId: null,
      bottleIds: idsOf(batch, "DONE", "STAYED"),
      cellars: {
        __typename: "BatchCellarConnection",
        edges:
          went === 0
            ? []
            : [
                {
                  node: {
                    bottles: went,
                    cellar: {
                      __typename: "Cellar",
                      id: batch.cellarId,
                      name: nameOf(batch.cellarId),
                    },
                  },
                },
              ],
      },
    };
  };
  const file = (
    batch: Batch,
    open = batch.entries.filter(({ status }) => status === "FAILED"),
  ) => {
    open.forEach((entry, n) => {
      if (n >= open.length - failing) return;
      entry.status = "DONE";
      put(entry.id, batch.item, batch.cellarId);
    });
  };
  const entry = (): Entry => ({ id: crypto.randomUUID(), status: "FAILED" });
  const held = (id: unknown, act: (batch: Batch) => unknown) => {
    const batch = batches.get(String(id));
    return batch === undefined ? refusal("NOT_FOUND") : act(batch);
  };
  const read = (v: Variables) => {
    const batch = batches.get(String(v.id));
    return { bottleBatch: batch === undefined ? null : dto(batch) };
  };

  return {
    batches,
    fail: (bottles: number) => {
      failing = bottles;
    },
    reset: () => {
      batches.clear();
      failing = 0;
    },
    answers: {
      AddBottles: (v: Variables) => {
        const { batchId, cellarId, item, quantity } = v.input as {
          batchId: string;
          cellarId: string;
          item: Item;
          quantity: number;
        };
        const there = batches.get(batchId);
        if (there !== undefined) return { answer: dto(there) };
        if (refuses(cellarId)) return { answer: refusal("NOT_FOUND") };
        const batch: Batch = {
          id: batchId,
          status: "COMPLETED",
          cellarId,
          item,
          entries: Array.from({ length: quantity }, entry),
        };
        batches.set(batchId, batch);
        file(batch);
        return { answer: dto(batch) };
      },
      ConfirmDrafts: (v: Variables) => {
        const { batchId, only, expectedBottles } = v.input as {
          batchId: string;
          only: [string];
          expectedBottles: number;
        };
        const there = batches.get(batchId);
        if (there !== undefined) return { answer: dto(there) };
        const [draftId] = only;
        const claimed = drafts?.claim(draftId) ?? null;
        if (claimed?.bottleIds.length !== expectedBottles) {
          return { answer: refusal("CONFLICT", "READY_CHANGED") };
        }
        const { cellarId, item, bottleIds } = claimed;
        const batch: Batch = {
          id: batchId,
          status: "COMPLETED",
          cellarId,
          item,
          draftId,
          entries: bottleIds.map((id) => ({ id, status: "FAILED" })),
        };
        batches.set(batchId, batch);
        file(batch);
        return { answer: dto(batch) };
      },
      ResumeBatch: (v: Variables) => ({
        answer: held(v.id, (batch) => {
          file(batch);
          return dto(batch);
        }),
      }),
      SetBatchBottleCount: (v: Variables) => ({
        answer: held(v.batchId, (batch) => {
          if (batch.status !== "COMPLETED") return refusal("CONFLICT");
          const more = Number(v.quantity) - idsOf(batch, "DONE").length;
          if (more > 0) {
            const added = Array.from({ length: more }, entry);
            batch.entries.push(...added);
            file(batch, added);
          } else if (more < 0) {
            const out = idsOf(batch, "DONE").slice(more);
            if (take(out, batch.cellarId).length < out.length) {
              return refusal("CONFLICT", "BATCH_TOUCHED");
            }
            batch.entries = batch.entries.filter(({ id }) => !out.includes(id));
          }
          return dto(batch);
        }),
      }),
      UndoBatch: (v: Variables) => ({
        answer: held(v.id, (batch) => {
          const gone = take(idsOf(batch, "DONE"), batch.cellarId);
          for (const one of batch.entries) {
            if (one.status === "DONE") {
              one.status = gone.includes(one.id) ? "UNDONE" : "STAYED";
            }
          }
          batch.status = "UNDONE";
          if (batch.draftId !== undefined) drafts?.reopen(batch.draftId);
          return dto(batch);
        }),
      }),
      BottleBatch: read,
      DraftBatch: read,
    } satisfies Record<string, (v: Variables) => unknown>,
  };
};

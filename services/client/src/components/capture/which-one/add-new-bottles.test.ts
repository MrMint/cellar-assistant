/** R-343, R-344: "Add new" into a cellar, over the API's side of its batch. */
import { beforeEach, describe, expect, test } from "bun:test";
import { draftBottleId } from "@cellar-assistant/contracts/onboarding";
import { type DocumentNode, getOperationAST } from "graphql";
import type { Client } from "urql";
import { emptyDefaults } from "@/components/common/OnboardingWizard/adapter";
import {
  batchServer,
  bottlesIn,
} from "@/components/common/OnboardingWizard/batch-server.testing";
import {
  AddConflict,
  finishBatchId,
} from "@/components/common/OnboardingWizard/draft-bottles";
import { SaveDraftMutation } from "@/components/common/OnboardingWizard/queries";
import { addNewBottles, finishDraft } from "./add-new";

const DRAFT = "6f1c4a52-3b0e-4b83-8a57-3f8d0f6c2d01";
type Row = Record<string, unknown>;

const shelf = new Map<
  string,
  { cellarId: string; item: { id: string; type: string } }
>();
let draft: Row = {};
/** The next answer to this name never arrives, though it was carried out. */
let lost: string | null = null;
/** The app is closed once this has been answered: nothing more is sent. */
let closesAfter: string | null = null;
let closed = false;
let sent: { name: string; variables: Row }[] = [];
/** Turns another batch of theirs is still going for. */
let running = 0;
/** The first page broke off: the server owes the bottles. */
let owed = false;

const batches = batchServer({
  put: (id, item, cellarId) => shelf.set(id, { cellarId, item }),
  take: (ids) => ids.filter((id) => shelf.delete(id)),
  drafts: {
    claim: () => {
      const { status, confirmedFields, vintageAnswer, itemType } = draft;
      const ready =
        status === "NEEDS_DETAILS" &&
        (confirmedFields as string[]).includes("name") &&
        (itemType !== "WINE" || vintageAnswer !== "UNANSWERED");
      if (!ready) return null;
      draft = { ...draft, status: "CONFIRMED" };
      return {
        cellarId: String(draft.cellarId),
        item: { id: "made-1", type: String(itemType) },
        bottleIds: Array.from({ length: Number(draft.quantity) }, (_, n) =>
          draftBottleId(DRAFT, Number(draft.reopenCount), n),
        ),
      };
    },
    reopen: () => {
      draft = {
        ...draft,
        status: "NEEDS_DETAILS",
        reopenCount: Number(draft.reopenCount) + 1,
      };
    },
  },
});
const conflict = (reason: string | null) => ({
  __typename: "ConflictError",
  code: "CONFLICT",
  reason,
  retryAt: null,
  message: "draft 7 is closed",
});

const carriedOut = (name: string, variables: Row): unknown => {
  if (name === "SaveOnboardingDraft") {
    if (draft.status !== "NEEDS_DETAILS") return { saveDraft: conflict(null) };
    draft = { ...draft, ...(variables.input as Row) };
    return { saveDraft: draft };
  }
  if (name === "ConfirmDrafts" && running > 0) {
    running -= 1;
    return { answer: conflict("BATCH_RUNNING") };
  }
  if (name === "ConfirmDrafts" && owed) {
    const { answer } = batches.answers.ConfirmDrafts(variables);
    shelf.clear();
    return { answer: { ...answer, status: "RUNNING", bottlesDone: 0 } };
  }
  if (name === "MovedBottle") {
    const id = String(variables.bottleId);
    const held = shelf.get(id);
    const item =
      held === undefined
        ? null
        : { __typename: "CellarItem", id, item: { ...held.item, name: "" } };
    return {
      myCellars: {
        __typename: "CellarConnection",
        edges: [{ node: { __typename: "Cellar", id: "home", item } }],
      },
    };
  }
  if (name === "DraftNow") return { itemOnboarding: draft };
  return name in batches.answers
    ? batches.answers[name as keyof typeof batches.answers](variables)
    : bottlesIn(shelf, variables);
};
const ask = (document: unknown, variables: Row) => {
  const name = getOperationAST(document as DocumentNode)?.name?.value ?? "";
  if (closed) {
    const never = new Promise<never>(() => {});
    return Object.assign(never, { toPromise: () => never });
  }
  sent.push({ name, variables });
  const data = carriedOut(name, variables);
  if (closesAfter === name) closed = true;
  const gone = lost === name;
  if (gone) lost = null;
  const result = Promise.resolve(
    gone ? { error: { message: "gone", graphQLErrors: [] } } : { data },
  );
  return Object.assign(result, { toPromise: () => result });
};
const client = {
  query: ask,
  mutation: ask,
  executeQuery: (request: { query: unknown; variables: Row }) => ({
    subscribe: (heard: (result: unknown) => void) => {
      void ask(request.query, request.variables).then(heard);
      return { unsubscribe: () => {} };
    },
  }),
} as unknown as Client;

let confirms = 0;
const add = (quantity = 1, itemType: "BEER" | "WINE" = "BEER") => {
  const defaults = emptyDefaults();
  defaults.values.name = "Geuze";
  if (itemType === "WINE") defaults.values.attributes.style = "RED";
  defaults.brandName = "Boon";
  return addNewBottles({
    client,
    save: (variables) =>
      client.mutation(SaveDraftMutation, variables).toPromise(),
    confirm: async () => {
      confirms += 1;
      return {
        data: {
          confirmItemOnboarding: {
            __typename: "ConfirmedItemOnboarding",
            itemId: "made-1",
            itemType,
            cellarItemId: "b-0",
            cellarItemIds: Array.from({ length: quantity }, (_, n) => `b-${n}`),
          },
        },
      };
    },
    onboardingId: DRAFT,
    itemType,
    defaults,
    cellarId: "home",
    quantity,
  });
};
const names = () => sent.map(({ name }) => name);

beforeEach(() => {
  shelf.clear();
  batches.reset();
  lost = null;
  closesAfter = null;
  closed = false;
  running = 0;
  owed = false;
  confirms = 0;
  sent = [];
  draft = {
    __typename: "ItemOnboarding",
    id: DRAFT,
    status: "NEEDS_DETAILS",
    itemType: "BEER",
    displayName: "Geuze",
    cellarId: "home",
    confirmedFields: [],
    vintageAnswer: "UNANSWERED",
    quantity: 1,
    reopenCount: 0,
  };
});

describe("Add new into a cellar", () => {
  test("R-343: closed right after the tap closed the draft, all six are in", async () => {
    closesAfter = "ConfirmDrafts";
    void add(6);
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(closed).toBe(true);
    expect(draft.status).toBe("CONFIRMED");
    expect(shelf.size).toBe(6);
  });

  test("R-343: closed before that, the draft is still open, with its number", async () => {
    closesAfter = "SaveOnboardingDraft";
    void add(6);
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(closed).toBe(true);
    expect(draft).toMatchObject({ status: "NEEDS_DETAILS", quantity: 6 });
  });

  test("R-344: one request adds it, the name confirmed by the tap, and nothing waits", async () => {
    const added = await add();
    expect(names()).toEqual([
      "SaveOnboardingDraft",
      "ConfirmDrafts",
      "MovedBottle",
    ]);
    expect(sent[0]?.variables.input).toMatchObject({
      cellarId: "home",
      quantity: 1,
      confirmedFields: ["name"],
      fields: { name: "Geuze", brandName: "Boon" },
    });
    expect(added).toMatchObject({
      batchId: finishBatchId(DRAFT, 0),
      count: 1,
      itemId: "made-1",
      cellarItemIds: [draftBottleId(DRAFT, 0)],
    });
    expect(added.chosen).toBeUndefined();
  });

  test("WM-1: its answer lost, the tap again adds no more and says what is in", async () => {
    lost = "ConfirmDrafts";
    await expect(add(3)).rejects.toThrow(/Couldn’t reach the server/);
    expect(shelf.size).toBe(3);
    const again = await add(5);
    expect(again).toMatchObject({ count: 3, itemId: "made-1" });
    expect(again.batchId).toBe(finishBatchId(DRAFT, 0));
    expect(shelf.size).toBe(3);
  });

  test("two devices at once: the bottles go in once", async () => {
    const both = await Promise.all([add(2), add(2)]);
    expect(shelf.size).toBe(2);
    expect(both.map(({ batchId }) => batchId)).toEqual([
      finishBatchId(DRAFT, 0),
      finishBatchId(DRAFT, 0),
    ]);
  });

  test("undone, it goes in again as the next batch", async () => {
    const first = await add(2);
    batches.answers.UndoBatch({ id: first.batchId });
    expect(shelf.size).toBe(0);
    const second = await add(2);
    expect(second.batchId).toBe(finishBatchId(DRAFT, 1));
    expect(shelf.size).toBe(2);
  });

  test("finished some other way: refused, and nothing goes in", async () => {
    draft.status = "MATCHED";
    await expect(add()).rejects.toBeInstanceOf(AddConflict);
    expect(shelf.size).toBe(0);
  });

  test("owed but not in yet: it is added, only its page isn't known", async () => {
    owed = true;
    const added = await add(4);
    expect(added.count).toBe(4);
    expect(added.itemId).toBeUndefined();
    expect(added.batchId).toBe(finishBatchId(DRAFT, 0));
  });

  test("another batch of theirs is going: it waits its turn", async () => {
    running = 1;
    expect((await add()).batchId).toBe(finishBatchId(DRAFT, 0));
    expect(shelf.size).toBe(1);
    expect(confirms).toBe(0);
  });

  test("a long one is going: the confirm owes them, in the same cellar", async () => {
    running = 99;
    const added = await add(2);
    expect(confirms).toBe(1);
    expect(added.batchId).toBeUndefined();
    expect(added).toMatchObject({ count: 2, cellarItemIds: ["b-0", "b-1"] });
  });

  test("a wine with no year goes in with none, and Undo asks for it again", async () => {
    draft.itemType = "WINE";
    const added = await add(1, "WINE");
    expect(shelf.size).toBe(1);
    expect(draft.vintageAnswer).toBe("NON_VINTAGE");
    expect(added.chosen?.input.vintageAnswer).toBe("UNANSWERED");
  });

  const typed = (
    declined: "ItemOnboardingCandidateResolution" | "NotFoundError",
  ) =>
    finishDraft({
      client,
      save: (variables) => {
        said.push("save");
        return client.mutation(SaveDraftMutation, variables).toPromise();
      },
      confirm: async () => {
        confirms += 1;
        return {
          data: {
            confirmItemOnboarding: {
              __typename: "ConfirmedItemOnboarding",
              itemId: "made-2",
              itemType: "BEER",
              cellarItemId: "b-0",
              cellarItemIds: ["b-0", "b-1"],
            },
          },
        };
      },
      decline: async (variables) => {
        said.push(`not ${variables.itemId ?? "any"}`);
        return {
          data: { resolveItemOnboardingCandidate: { __typename: declined } },
        };
      },
      draft: {
        type: "BEER",
        onboardingId: DRAFT,
        cellarId: "home",
        values: { ...emptyDefaults().values, name: "Geuze" },
        brandName: "Boon",
        guessed: [],
        touched: new Set(),
        quantity: 2,
      },
    });
  const said: string[] = [];

  test("R-397: no to every look-alike is said before the batch looks at names", async () => {
    said.length = 0;
    const added = await typed("ItemOnboardingCandidateResolution");
    expect(said).toEqual(["not any", "save"]);
    expect(added.batchId).toBe(finishBatchId(DRAFT, 0));
    expect(shelf.size).toBe(2);
    expect(confirms).toBe(0);
  });

  test("R-397: a no that can't be kept never files on the drink said no to", async () => {
    const added = await typed("NotFoundError");
    expect(names()).not.toContain("ConfirmDrafts");
    expect(confirms).toBe(1);
    expect(added).toMatchObject({ itemId: "made-2", count: 2 });
    expect(added.batchId).toBeUndefined();
  });
});

/** R-402: one draft of To finish goes in as a batch, with its photo. */
import {
  ConflictError,
  draftBottleId,
  draftFinishBatchId,
} from "@cellar-assistant/contracts";
import { execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import { stubSidecar, testContext } from "../testing.ts";
import { schema } from "./index.ts";

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};
const DRAFT = "55555555-5555-4555-8555-555555555555";
const CELLAR = "22222222-2222-4222-8222-222222222222";
const WINE = "33333333-3333-4333-8333-333333333333";
const BATCH = draftFinishBatchId(DRAFT, 2);

const draft = {
  id: DRAFT,
  status: "NEEDS_DETAILS",
  itemType: "WINE",
  reopenCount: 2,
  quantity: 3,
  cellarId: CELLAR,
  draftFields: JSON.stringify({ name: "Hillside" }),
  displayName: "Hillside",
  confirmedFields: ["style"],
  vintageAnswer: "UNANSWERED",
  barcode: null,
};
const batch = { id: BATCH, status: "COMPLETED", drinksDone: 1 };

const finish = async (
  handlers: Parameters<typeof stubSidecar>[0] = {},
  keepPhoto = true,
) => {
  const { invoke, calls } = stubSidecar({
    "ItemOnboardingActor.defaults": () => draft,
    "ItemOnboardingActor.saveDraft": () => draft,
    "ItemOnboardingActor.confirm": () => ({
      onboardingId: DRAFT,
      item: { type: "WINE", id: WINE },
      brandId: null,
      cellarItemId: null,
      cellarItemIds: [],
      barcode: null,
      alreadyFinished: true,
    }),
    "BottleBatchJobActor.start": () => batch,
    "BottleBatchJobActor.get": () => batch,
    "BottleBatchJobActor.drinkOf": () => ({ type: "WINE", id: WINE }),
    ...handlers,
  });
  const result = await execute({
    schema,
    document: parse(`mutation {
      confirmItemOnboarding(onboardingId: "${DRAFT}", input: {
        cellarId: "${CELLAR}", quantity: 3, attributes: { vintage: null }
        ${keepPhoto ? "keepPhoto: true" : ""}
      }) {
        __typename
        ... on ConfirmedItemOnboarding {
          itemId batchId alreadyFinished cellarItemIds
        }
        ... on ActorError { code }
      }
    }`),
    contextValue: testContext(invoke, viewer),
  });
  expect(result.errors).toBeUndefined();
  return {
    answer: result.data?.confirmItemOnboarding as Record<string, unknown>,
    methods: calls.map(({ method }) => method),
    sent: (method: string) =>
      calls.find((call) => call.method === method)?.args[1],
    actorOf: (method: string) =>
      calls.find((call) => call.method === method)?.actorId,
  };
};

describe("confirmItemOnboarding with keepPhoto", () => {
  it("saves the sheet's answers and starts the draft's own batch", async () => {
    const { answer, methods, sent, actorOf } = await finish();
    expect(methods).toEqual(["defaults", "saveDraft", "start", "drinkOf"]);
    expect(sent("saveDraft")).toMatchObject({
      cellarId: CELLAR,
      quantity: 3,
      fields: { name: "Hillside", attributes: {} },
      // LB10: the tap is somebody standing behind the name.
      confirmedFields: ["style", "name"],
      vintageAnswer: "NON_VINTAGE",
    });
    expect(actorOf("start")).toBe(BATCH);
    expect(sent("start")).toMatchObject({
      payload: {
        action: "CONFIRM_DRAFTS",
        only: [DRAFT],
        expectedDrinks: 1,
        expectedBottles: 3,
      },
    });
    expect(answer).toEqual({
      __typename: "ConfirmedItemOnboarding",
      itemId: WINE,
      batchId: BATCH,
      alreadyFinished: false,
      cellarItemIds: [0, 1, 2].map((n) => draftBottleId(DRAFT, 2, n)),
    });
  });

  it("answers a retry with what went in", async () => {
    const { answer, methods } = await finish({
      "ItemOnboardingActor.defaults": () => ({ ...draft, status: "CONFIRMED" }),
    });
    expect(methods).toEqual(["defaults", "get", "drinkOf"]);
    expect(answer).toMatchObject({ batchId: BATCH, alreadyFinished: true });
  });

  it("tries one refused before again, and says why it still is", async () => {
    const none = { ...batch, status: "COMPLETED", drinksDone: 0 };
    const { answer, methods } = await finish({
      "BottleBatchJobActor.start": () => none,
      "BottleBatchJobActor.resume": () => none,
      "BottleBatchJobActor.entries": () => ({
        entries: [
          { cursor: "0", node: { status: "FAILED", code: "NOT_READY" } },
        ],
        hasNextPage: false,
        hasPreviousPage: false,
        totalCount: 1,
      }),
    });
    expect(methods).toContain("resume");
    expect(answer).toMatchObject({ code: "VALIDATION" });
  });

  it("says a draft that isn't ready needs something", async () => {
    const { answer } = await finish({
      "BottleBatchJobActor.start": () => {
        throw new ConflictError("0 drink(s) are ready now", "READY_CHANGED");
      },
    });
    expect(answer).toMatchObject({ code: "VALIDATION" });
  });

  it("is left out by a caller that puts the photo on itself", async () => {
    const { answer, methods } = await finish({}, false);
    expect(methods).toEqual(["confirm"]);
    expect(answer).toMatchObject({ batchId: null });
  });
});

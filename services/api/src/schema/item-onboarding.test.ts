/**
 * SV-B · MC-drafts at the API: `saveDraft`, `needsDetails`,
 * `needsDetailsCount`, `Item.unconfirmedFields`, and the new
 * `ItemOnboarding` fields. The actors are stubbed; what is pinned here is
 * the wiring — which actor, which key, which arguments.
 */
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@cellar-assistant/contracts";
import { execute, parse } from "graphql";
import { describe, expect, it } from "vitest";
import { stubSidecar, testContext } from "../testing.ts";
import { schema } from "./index.ts";

const run = (document: string, context: ReturnType<typeof testContext>) =>
  execute({ schema, document: parse(document), contextValue: context });

const viewer = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "test@test.com",
  emailVerified: true,
  role: "user" as const,
};

const ONBOARDING_ID = "66666666-6666-4666-8666-666666666666";
const CELLAR_ID = "22222222-2222-4222-8222-222222222222";

const draft = {
  id: ONBOARDING_ID,
  userId: viewer.id,
  status: "NEEDS_DETAILS" as const,
  itemType: "WINE" as const,
  barcode: null,
  barcodeType: null,
  frontLabelImageId: null,
  backLabelImageId: null,
  defaults: null,
  rawDefaults: null,
  detectedItemType: null,
  aiModel: null,
  confidence: null,
  lastReprocessResult: null,
  createdAt: "2026-11-26T00:00:00.000Z",
  updatedAt: "2026-11-26T00:00:00.000Z",
  cellarId: CELLAR_ID,
  confirmedFields: ["name"],
  vintageAnswer: "NON_VINTAGE" as const,
  displayName: "Demo Rioja",
  displayMaker: "Demo Bodega",
  imageId: null,
  draftFields: JSON.stringify({ name: "Demo Rioja" }),
  reopenCount: 0,
};

const DRAFT_FIELDS = `
  id status cellarId confirmedFields vintageAnswer displayName displayMaker
  imageId draftFields
`;

describe("saveDraft (SV-B)", () => {
  it("VM-2: a count and a cellar alone reach the actor with no details", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.saveDraft": () => draft,
    });
    const result = await run(
      `mutation {
         saveDraft(input: { onboardingId: "${ONBOARDING_ID}", quantity: 3 }) {
           ... on ItemOnboarding { id }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]?.args[1]).toMatchObject({
      quantity: 3,
      itemType: null,
      confirmedFields: null,
      vintageAnswer: null,
    });
    expect(calls[0]?.args[1]).toHaveProperty("fields", undefined);
  });

  it("WM-5: a cellar left out stays left out; null is sent as none", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.saveDraft": () => draft,
    });
    const save = (cellar: string) =>
      run(
        `mutation {
           saveDraft(input: { onboardingId: "${ONBOARDING_ID}" ${cellar} }) {
             ... on ItemOnboarding { id }
           }
         }`,
        testContext(invoke, viewer),
      );
    await save("");
    await save("cellarId: null");
    expect(calls[0]?.args[1]).not.toHaveProperty("cellarId");
    expect(calls[1]?.args[1]).toHaveProperty("cellarId", null);
  });

  it("sends the draft to the onboarding's own actor and answers the row", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.saveDraft": () => draft,
    });
    const result = await run(
      `mutation {
         saveDraft(input: {
           onboardingId: "${ONBOARDING_ID}", cellarId: "${CELLAR_ID}",
           fields: { name: "Demo Rioja" }, confirmedFields: ["name"],
           vintageAnswer: NON_VINTAGE
         }) {
           __typename
           ... on ItemOnboarding { ${DRAFT_FIELDS} }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]).toMatchObject({
      actorType: "ItemOnboardingActor",
      actorId: ONBOARDING_ID,
      method: "saveDraft",
    });
    expect(calls[0]?.args[1]).toEqual({
      cellarId: CELLAR_ID,
      itemType: null,
      // R-605: said, or the actor drops the match and refuses nothing.
      fields: { name: "Demo Rioja", noneOfThese: true },
      confirmedFields: ["name"],
      vintageAnswer: "NON_VINTAGE",
      quantity: null,
      noCellar: null,
    });
    expect(result.data?.saveDraft).toEqual({
      __typename: "ItemOnboarding",
      id: ONBOARDING_ID,
      status: "NEEDS_DETAILS",
      cellarId: CELLAR_ID,
      confirmedFields: ["name"],
      vintageAnswer: "NON_VINTAGE",
      displayName: "Demo Rioja",
      displayMaker: "Demo Bodega",
      imageId: null,
      draftFields: { name: "Demo Rioja" },
    });
  });

  it("H5-4: passes the kind chosen in the draft sheet to the actor", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.saveDraft": () => draft,
    });
    const result = await run(
      `mutation {
         saveDraft(input: {
           onboardingId: "${ONBOARDING_ID}", itemType: BEER,
           fields: { name: "Demo Märzen" }, confirmedFields: ["name"],
           vintageAnswer: UNANSWERED
         }) { __typename }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]?.args[1]).toMatchObject({ itemType: "BEER" });
  });

  it("VH-11: passes Don't add to a cellar, and answers it", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.saveDraft": () => ({
        ...draft,
        cellarId: null,
        noCellar: true,
      }),
    });
    const result = await run(
      `mutation {
         saveDraft(input: {
           onboardingId: "${ONBOARDING_ID}", noCellar: true,
           fields: { name: "Demo Rioja" }, confirmedFields: [],
           vintageAnswer: UNANSWERED
         }) { ... on ItemOnboarding { cellarId noCellar } }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]?.args[1]).toMatchObject({ noCellar: true });
    expect(result.data?.saveDraft).toEqual({ cellarId: null, noCellar: true });
  });

  it("puts the actor's refusals on the result union", async () => {
    for (const [error, typename] of [
      [new NotFoundError("ItemOnboardingActor(x) has no row"), "NotFoundError"],
      [new ConflictError("closed"), "ConflictError"],
    ] as const) {
      const { invoke } = stubSidecar({
        "ItemOnboardingActor.saveDraft": () => {
          throw error;
        },
      });
      const result = await run(
        `mutation {
           saveDraft(input: {
             onboardingId: "${ONBOARDING_ID}", fields: {}, confirmedFields: [],
             vintageAnswer: UNANSWERED
           }) { __typename }
         }`,
        testContext(invoke, viewer),
      );
      expect(result.errors).toBeUndefined();
      expect(result.data?.saveDraft).toEqual({ __typename: typename });
    }
  });
});

const STRANGER_ID = "33333333-3333-4333-8333-333333333333";

describe("toFinish / toFinishCount (MC-tofinish)", () => {
  it("asks the viewer's own DraftsCollectionActor and carries each row's reason", async () => {
    const { invoke, calls } = stubSidecar({
      "DraftsCollectionActor.toFinish": () => [
        { ...draft, reason: "UNFINISHED" },
        {
          ...draft,
          id: STRANGER_ID,
          status: "FAILED",
          frontLabelImageId: CELLAR_ID,
          reason: "FAILED_PHOTO",
        },
      ],
      "DraftsCollectionActor.toFinishCount": () => 2,
    });
    const result = await run(
      `{
         one: toFinish(cellarId: "${CELLAR_ID}", first: 1) {
           ... on ToFinishConnection {
             totalCount
             edges { node { id status toFinishReason } }
             pageInfo { hasNextPage }
           }
         }
         all: toFinishCount
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      one: {
        totalCount: 2,
        edges: [
          {
            node: {
              id: ONBOARDING_ID,
              status: "NEEDS_DETAILS",
              toFinishReason: "UNFINISHED",
            },
          },
        ],
        pageInfo: { hasNextPage: true },
      },
      all: 2,
    });
    // Only ever the signed-in viewer's own actor, whatever the arguments.
    expect(calls.map((c) => [c.actorId, c.method, c.args[1]])).toEqual([
      [viewer.id, "toFinish", { cellarId: CELLAR_ID }],
      [viewer.id, "toFinishCount", {}],
    ]);
  });

  it("needsDetails / needsDetailsCount are aliases: the same rows and count (L27)", async () => {
    const { invoke, calls } = stubSidecar({
      "DraftsCollectionActor.toFinish": () => [
        { ...draft, reason: "UNFINISHED" },
      ],
      "DraftsCollectionActor.toFinishCount": () => 1,
    });
    const result = await run(
      `{
         one: needsDetails(cellarId: "${CELLAR_ID}", first: 1) {
           ... on ItemOnboardingConnection {
             totalCount
             edges { node { id displayName toFinishReason } }
             pageInfo { hasNextPage }
           }
         }
         all: needsDetailsCount
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      one: {
        totalCount: 1,
        edges: [
          {
            node: {
              id: ONBOARDING_ID,
              displayName: "Demo Rioja",
              toFinishReason: "UNFINISHED",
            },
          },
        ],
        pageInfo: { hasNextPage: false },
      },
      all: 1,
    });
    expect(calls.map((c) => [c.actorId, c.method, c.args[1]])).toEqual([
      [viewer.id, "toFinish", { cellarId: CELLAR_ID }],
      [viewer.id, "toFinishCount", {}],
    ]);
  });

  it("a malformed cellarId is the list's ValidationError, not a blank response (F-74)", async () => {
    const { invoke } = stubSidecar({
      "DraftsCollectionActor.toFinish": () => {
        throw new ValidationError('cellarId must be a UUID, got "x"');
      },
      "DraftsCollectionActor.toFinishCount": () => {
        throw new ValidationError('cellarId must be a UUID, got "x"');
      },
    });
    const result = await run(
      `{
         toFinish(cellarId: "x") { __typename }
         toFinishCount(cellarId: "x")
         needsDetails(cellarId: "x") { __typename }
         needsDetailsCount(cellarId: "x")
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      toFinish: { __typename: "ValidationError" },
      toFinishCount: 0,
      needsDetails: { __typename: "ValidationError" },
      needsDetailsCount: 0,
    });
  });

  it("is empty for an anonymous viewer, with no actor call", async () => {
    const { invoke, calls } = stubSidecar({});
    const result = await run(
      `{
         toFinish { ... on ToFinishConnection { totalCount edges { node { id } } } }
         toFinishCount
         needsDetails { ... on ItemOnboardingConnection { totalCount edges { node { id } } } }
         needsDetailsCount
       }`,
      testContext(invoke),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      toFinish: { totalCount: 0, edges: [] },
      toFinishCount: 0,
      needsDetails: { totalCount: 0, edges: [] },
      needsDetailsCount: 0,
    });
    expect(calls).toEqual([]);
  });
});

describe("ItemOnboarding.need (qa2 PR 2)", () => {
  const need = async (rows: readonly object[]) => {
    const { invoke } = stubSidecar({
      "DraftsCollectionActor.toFinish": () => rows,
    });
    const result = await run(
      `{ toFinish(first: 5) { ... on ToFinishConnection {
           edges { node { need } } } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    const list = result.data?.toFinish as
      { edges: { node: { need: string | null } }[] } | undefined;
    return list?.edges.map(({ node }) => node.need);
  };

  it("is the row's own answer where it carries one, else the draft's", async () => {
    const row = {
      ...draft,
      reason: "UNFINISHED",
      draftFields: JSON.stringify({}),
      displayName: null,
    };
    expect(
      await need([row, { ...row, need: "NO_CELLAR" }, { ...row, need: null }]),
    ).toEqual(["NO_NAME", "NO_CELLAR", null]);
  });
});

describe("ItemOnboarding.matchCount (YC-15)", () => {
  it("is how many it may be, and null when it asks neither", async () => {
    const candidate = (id: string) => ({ type: "WINE", id, confidence: 0.6 });
    const row = (ids: readonly string[]) => ({
      ...draft,
      source: "import",
      reason: "UNFINISHED",
      defaults: JSON.stringify({ catalogCandidates: ids.map(candidate) }),
    });
    const { invoke } = stubSidecar({
      "DraftsCollectionActor.toFinish": () => [
        row([CELLAR_ID]),
        row([CELLAR_ID, STRANGER_ID]),
        row([]),
      ],
    });
    const result = await run(
      `{ toFinish(first: 5) { ... on ToFinishConnection {
           edges { node { matchCount } } } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.toFinish).toEqual({
      edges: [1, 2, null].map((matchCount) => ({ node: { matchCount } })),
    });
  });
});

describe("toFinishMenuMatches (L73)", () => {
  it("asks the viewer's own DraftsCollectionActor and answers one row per scan", async () => {
    const { invoke, calls } = stubSidecar({
      "DraftsCollectionActor.toFinishMenuMatches": () => [
        {
          menuScanId: ONBOARDING_ID,
          placeId: CELLAR_ID,
          placeName: "Demo Bar",
          count: 2,
          latestAt: "2026-12-08T10:00:00.000Z",
        },
        {
          menuScanId: STRANGER_ID,
          placeId: null,
          placeName: null,
          count: 1,
          latestAt: "2026-12-07T10:00:00.000Z",
        },
      ],
    });
    const result = await run(
      `{
         toFinishMenuMatches(first: 5) {
           ... on ToFinishMenuMatchConnection {
             totalCount
             edges { node { menuScanId placeId placeName count latestAt } }
           }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      toFinishMenuMatches: {
        totalCount: 2,
        edges: [
          {
            node: {
              menuScanId: ONBOARDING_ID,
              placeId: CELLAR_ID,
              placeName: "Demo Bar",
              count: 2,
              latestAt: "2026-12-08T10:00:00.000Z",
            },
          },
          {
            node: {
              menuScanId: STRANGER_ID,
              placeId: null,
              placeName: null,
              count: 1,
              latestAt: "2026-12-07T10:00:00.000Z",
            },
          },
        ],
      },
    });
    expect(calls.map((c) => [c.actorId, c.method])).toEqual([
      [viewer.id, "toFinishMenuMatches"],
    ]);
  });

  it("is empty for an anonymous viewer, with no actor call", async () => {
    const { invoke, calls } = stubSidecar({});
    const result = await run(
      `{ toFinishMenuMatches {
           ... on ToFinishMenuMatchConnection { totalCount edges { node { menuScanId } } }
         } }`,
      testContext(invoke),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      toFinishMenuMatches: { totalCount: 0, edges: [] },
    });
    expect(calls).toEqual([]);
  });
});

describe("ItemOnboarding.toFinishReason (MC-tofinish)", () => {
  const read = JSON.stringify({ name: "Demo Rioja" });
  const reasonOf = async (
    row: Record<string, unknown>,
    listed: readonly Record<string, unknown>[] = [],
  ) => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.get": () => ({ ...draft, ...row }),
      "DraftsCollectionActor.toFinish": () => listed,
    });
    const result = await run(
      `{ itemOnboarding(id: "${ONBOARDING_ID}") {
           ... on ItemOnboarding { toFinishReason } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    return {
      reason: (
        result.data?.itemOnboarding as { toFinishReason: unknown } | undefined
      )?.toFinishReason,
      methods: calls.map((c) => c.method),
    };
  };

  it("reads a draft's reason from the row alone, and null off the list", async () => {
    expect(await reasonOf({})).toEqual({
      reason: "UNFINISHED",
      methods: ["get"],
    });
    expect(await reasonOf({ defaults: read })).toEqual({
      reason: "UNKNOWN_KIND",
      methods: ["get"],
    });
    expect(
      await reasonOf({ defaults: read, detectedItemType: "WINE" }),
    ).toEqual({ reason: "UNFINISHED", methods: ["get"] });
    for (const status of ["START", "CONFIRMED", "DISCARDED"]) {
      expect(await reasonOf({ status })).toEqual({
        reason: null,
        methods: ["get"],
      });
    }
    // An abandoned capture (no photo) never lists, with no list call.
    expect(await reasonOf({ status: "FAILED" })).toEqual({
      reason: null,
      methods: ["get"],
    });
  });

  it("asks the viewer's list for a failed photo (L26)", async () => {
    const failed = { status: "FAILED", frontLabelImageId: CELLAR_ID };
    expect(
      await reasonOf(failed, [{ ...draft, ...failed, reason: "FAILED_PHOTO" }]),
    ).toEqual({ reason: "FAILED_PHOTO", methods: ["get", "toFinish"] });
    // Retried since: not on the list, so not To finish.
    expect(await reasonOf(failed, [])).toEqual({
      reason: null,
      methods: ["get", "toFinish"],
    });
  });
});

describe("ItemOnboarding.readFailure (F-79)", () => {
  const failureOf = async (row: Record<string, unknown>) => {
    const { invoke } = stubSidecar({
      "ItemOnboardingActor.get": () => ({ ...draft, ...row }),
    });
    const result = await run(
      `{ itemOnboarding(id: "${ONBOARDING_ID}") {
           ... on ItemOnboarding { readFailure } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    return (result.data?.itemOnboarding as { readFailure: unknown } | undefined)
      ?.readFailure;
  };

  it("answers why a failed read failed, as the actor kept it", async () => {
    for (const failure of ["PHOTO", "READER"]) {
      expect(
        await failureOf({
          status: "FAILED",
          readFailure: failure,
        }),
      ).toBe(failure);
    }
  });

  it("is null on a failed read stored before it was kept, and off FAILED", async () => {
    expect(await failureOf({ status: "FAILED", readFailure: null })).toBeNull();
    expect(
      await failureOf({
        status: "FAILED",
        readFailure: "SOMETHING",
      }),
    ).toBeNull();
    expect(
      await failureOf({
        status: "NEEDS_DETAILS",
        readFailure: "READER",
      }),
    ).toBeNull();
  });
});

describe("Viewer.unconfirmedBottleCount (F-76)", () => {
  it("asks the viewer's DraftsCollectionActor", async () => {
    const { invoke, calls } = stubSidecar({
      "DraftsCollectionActor.unconfirmedBottleCount": () => 3,
    });
    const result = await run(
      "{ me { unconfirmedBottleCount } }",
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({ me: { unconfirmedBottleCount: 3 } });
    expect(calls.map((c) => [c.actorId, c.method])).toEqual([
      [viewer.id, "unconfirmedBottleCount"],
    ]);
  });
});

describe("confirmItemOnboarding: absent cellar vs null (SV-B)", () => {
  const confirmed = {
    onboardingId: ONBOARDING_ID,
    item: { type: "WINE" as const, id: "77777777-7777-4777-8777-777777777777" },
    brandId: null,
    cellarItemId: null,
    barcode: null,
  };

  it("leaves cellarId out when absent, so a draft's own cellar stands, and passes confirmedFields", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.confirm": () => confirmed,
    });
    const result = await run(
      `mutation {
         confirmItemOnboarding(onboardingId: "${ONBOARDING_ID}", input: {
           name: "Demo Rioja", confirmedFields: ["name", "style"]
         }) { __typename }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    const sent = calls[0]?.args[1] as Record<string, unknown>;
    expect("cellarId" in sent).toBe(false);
    expect(sent.confirmedFields).toEqual(["name", "style"]);
  });

  it("sends an explicit null cellar as null", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.confirm": () => confirmed,
    });
    await run(
      `mutation {
         confirmItemOnboarding(onboardingId: "${ONBOARDING_ID}", input: {
           name: "Demo Rioja", cellarId: null
         }) { __typename }
       }`,
      testContext(invoke, viewer),
    );
    expect(calls[0]?.args[1]).toMatchObject({ cellarId: null });
  });
});

describe("Item.unconfirmedFields (SV-B)", () => {
  const wine = {
    id: "w1",
    type: "WINE" as const,
    name: "Demo Wine",
    description: null,
    createdAt: "2026-09-09T00:00:00.000Z",
    updatedAt: "2026-09-09T00:00:00.000Z",
    createdById: viewer.id,
    barcodeCode: null,
    country: null,
    vintage: null,
    variety: null,
    region: null,
    style: "RED",
    alcoholContentPercentage: null,
  };

  it("is one batched DraftsCollectionActor call for the viewer", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemActor.get": () => wine,
      "DraftsCollectionActor.unconfirmedFields": () => [["vintage"]],
    });
    const result = await run(
      `{ item(type: WINE, id: "w1") {
           ... on QueryItemSuccess { data { unconfirmedFields } }
         } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.item).toEqual({
      data: { unconfirmedFields: ["vintage"] },
    });
    const call = calls.find((c) => c.method === "unconfirmedFields");
    expect(call?.actorId).toBe(viewer.id);
    expect(call?.args[1]).toEqual([{ type: "WINE", id: "w1" }]);
  });

  it("is empty for an anonymous viewer, with no collection call", async () => {
    const { invoke, calls } = stubSidecar({ "ItemActor.get": () => wine });
    const result = await run(
      `{ item(type: WINE, id: "w1") {
           ... on QueryItemSuccess { data { unconfirmedFields } }
         } }`,
      testContext(invoke),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.item).toEqual({ data: { unconfirmedFields: [] } });
    expect(calls.filter((c) => c.method === "unconfirmedFields")).toEqual([]);
  });
});

describe("ItemOnboarding.detectedItemType (F-77)", () => {
  it("answers the kind the label read found", async () => {
    const { invoke } = stubSidecar({
      "ItemOnboardingActor.saveDraft": () => ({
        ...draft,
        detectedItemType: "BEER",
      }),
    });
    const result = await run(
      `mutation { saveDraft(input: {
        onboardingId: "${ONBOARDING_ID}", cellarId: "${CELLAR_ID}",
        fields: { name: "x" }, confirmedFields: ["name"], vintageAnswer: NON_VINTAGE
      }) { __typename ... on ItemOnboarding { itemType detectedItemType } } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.saveDraft).toEqual({
      __typename: "ItemOnboarding",
      itemType: "WINE",
      detectedItemType: "BEER",
    });
  });
});

describe("reopenDraft (F-209)", () => {
  it("sends the reopen to the onboarding's own actor and answers the row", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.reopenDraft": () => ({
        ...draft,
        status: "NEEDS_DETAILS",
      }),
    });
    const result = await run(
      `mutation {
         reopenDraft(onboardingId: "${ONBOARDING_ID}") {
           __typename
           ... on ItemOnboarding { id status }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls.map((c) => [c.actorType, c.actorId, c.method])).toEqual([
      ["ItemOnboardingActor", ONBOARDING_ID, "reopenDraft"],
    ]);
    expect(result.data?.reopenDraft).toEqual({
      __typename: "ItemOnboarding",
      id: ONBOARDING_ID,
      status: "NEEDS_DETAILS",
    });
  });
});

describe("closeItemOnboarding (H5-202)", () => {
  it("forwards expectedReopenCount when given, and nothing when absent", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.closeAsMatched": () => ({
        ...draft,
        status: "NEEDS_DETAILS",
        reopenCount: 2,
      }),
    });
    const result = await run(
      `mutation {
         closeItemOnboarding(onboardingId: "${ONBOARDING_ID}", expectedReopenCount: 1) {
           __typename
           ... on ItemOnboarding { id status reopenCount }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls.map((c) => [c.actorId, c.method, c.args[1]])).toEqual([
      [ONBOARDING_ID, "closeAsMatched", { expectedReopenCount: 1 }],
    ]);
    // A late close: the actor left the reopened draft as it was.
    expect(result.data?.closeItemOnboarding).toEqual({
      __typename: "ItemOnboarding",
      id: ONBOARDING_ID,
      status: "NEEDS_DETAILS",
      reopenCount: 2,
    });

    await run(
      `mutation { closeItemOnboarding(onboardingId: "${ONBOARDING_ID}") { __typename } }`,
      testContext(invoke, viewer),
    );
    expect(calls[1]?.args[1]).toEqual({});
  });

  it("refuses a negative count before it reaches the actor", async () => {
    const { invoke, calls } = stubSidecar({});
    const result = await run(
      `mutation { closeItemOnboarding(onboardingId: "${ONBOARDING_ID}", expectedReopenCount: -1) { __typename } }`,
      testContext(invoke, viewer),
    );
    expect(result.data?.closeItemOnboarding).toEqual({
      __typename: "ValidationError",
    });
    expect(calls).toEqual([]);
  });
});

describe("discardDraft (H-133, F-65)", () => {
  it("sends the delete to the onboarding's own actor and answers the row", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.discardDraft": () => ({
        ...draft,
        status: "DISCARDED",
      }),
    });
    const result = await run(
      `mutation {
         discardDraft(onboardingId: "${ONBOARDING_ID}") {
           __typename
           ... on ItemOnboarding { id status }
         }
       }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls.map((c) => [c.actorType, c.actorId, c.method])).toEqual([
      ["ItemOnboardingActor", ONBOARDING_ID, "discardDraft"],
    ]);
    expect(result.data?.discardDraft).toEqual({
      __typename: "ItemOnboarding",
      id: ONBOARDING_ID,
      status: "DISCARDED",
    });
  });

  it("puts a stranger's NotFound and a filed session's Conflict on the result union", async () => {
    for (const [error, typename] of [
      [new NotFoundError("ItemOnboardingActor(x) has no row"), "NotFoundError"],
      [new ConflictError("closed"), "ConflictError"],
    ] as const) {
      const { invoke } = stubSidecar({
        "ItemOnboardingActor.discardDraft": () => {
          throw error;
        },
      });
      const result = await run(
        `mutation { discardDraft(onboardingId: "${ONBOARDING_ID}") { __typename } }`,
        testContext(invoke, viewer),
      );
      expect(result.errors).toBeUndefined();
      expect(result.data?.discardDraft).toEqual({ __typename: typename });
    }
  });
});

describe("ItemOnboarding.imageUrl (H-133, F-71)", () => {
  it("signs every draft picture on the page in one batch at the viewer's key", async () => {
    const withImage = (id: string, imageId: string | null) => ({
      ...draft,
      id,
      imageId,
    });
    const A = "66666666-6666-4666-8666-00000000000a";
    const B = "66666666-6666-4666-8666-00000000000b";
    const C = "66666666-6666-4666-8666-00000000000c";
    const { invoke, calls } = stubSidecar({
      "DraftsCollectionActor.toFinish": () => [
        withImage(A, "77777777-7777-4777-8777-00000000000a"),
        withImage(B, null),
        withImage(C, "77777777-7777-4777-8777-00000000000c"),
      ],
      "ItemOnboardingActor.draftImageUrls": (_actorId, _ctx, filter) =>
        (filter as { onboardingIds: string[] }).onboardingIds.map((id) =>
          id === A ? { url: "https://files.example/a", expiresAt: "x" } : null,
        ),
    });
    const result = await run(
      `{ needsDetails(first: 10) {
           ... on ItemOnboardingConnection { edges { node { id imageUrl } } }
         } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.needsDetails).toEqual({
      edges: [
        { node: { id: A, imageUrl: "https://files.example/a" } },
        { node: { id: B, imageUrl: null } },
        { node: { id: C, imageUrl: null } },
      ],
    });
    const batches = calls.filter((c) => c.method === "draftImageUrls");
    expect(batches.map((c) => [c.actorId, c.args[1]])).toEqual([
      [viewer.id, { onboardingIds: [A, C] }],
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* MC-whichone (H-44)                                                          */
/* -------------------------------------------------------------------------- */

describe("ItemOnboarding.candidates and resolveItemOnboardingCandidate (MC-whichone)", () => {
  const A = "a0000000-0000-4000-8000-00000000000a";
  const B = "b0000000-0000-4000-8000-00000000000b";
  const GONE = "c0000000-0000-4000-8000-00000000000c";
  const OTHER = "d0000000-0000-4000-8000-00000000000d";
  const read = {
    name: "Demo Rioja",
    vintage: "2019",
    catalogCandidates: [
      { type: "WINE", id: A, confidence: 0.92 },
      { type: "WINE", id: GONE, confidence: 0.9 },
      { type: "WINE", id: B, confidence: 0.81 },
    ],
  };
  const whichOne = {
    ...draft,
    status: "COMPLETED" as const,
    draftFields: null,
    defaults: JSON.stringify(read),
  };
  const card = (actorId: string) => {
    const id = actorId.slice("wine:".length);
    if (id === GONE)
      throw new NotFoundError(`ItemActor(${actorId}) has no row`);
    return {
      item: {
        id,
        type: "WINE",
        name: `Wine ${id.slice(0, 1)}`,
        description: null,
        createdAt: "2026-09-09T00:00:00.000Z",
        updatedAt: "2026-09-09T00:00:00.000Z",
        createdById: STRANGER_ID,
        barcodeCode: null,
        country: null,
        vintage: "2019-01-01",
        variety: null,
        region: null,
        style: null,
        alcoholContentPercentage: null,
      },
      score: { average: null, count: 0 },
      myReview: null,
      images: { nodes: [], totalCount: 0 },
      brands: { nodes: [], totalCount: 0 },
    };
  };

  const resolve = (itemId: string | null) => `mutation {
    resolveItemOnboardingCandidate(onboardingId: "${ONBOARDING_ID}"${
      itemId === null ? "" : `, itemId: "${itemId}"`
    }) {
      __typename
      ... on ItemOnboardingCandidateResolution {
        onboarding { id status toFinishReason candidates(first: 4) { totalCount edges { node { item { id } } } } }
        item { id name }
      }
    }
  }`;

  it("says which drinks were turned down, beside the read and not in it (R-566)", async () => {
    const { invoke } = stubSidecar({
      "ItemOnboardingActor.get": () => ({
        ...whichOne,
        defaults: JSON.stringify({
          name: "Demo Rioja",
          catalogCandidates: [],
          refusedItemIds: [A],
        }),
      }),
    });
    const result = await run(
      `{ itemOnboarding(id: "${ONBOARDING_ID}") {
           ... on ItemOnboarding { defaults refusedItemIds }
         } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.itemOnboarding).toEqual({
      defaults: { name: "Demo Rioja" },
      refusedItemIds: [A],
    });
  });

  it("R-570: says whether the kind only fills the column", async () => {
    const kindUnknown = async (over: object) => {
      const { invoke } = stubSidecar({
        "ItemOnboardingActor.get": () => ({
          ...whichOne,
          status: "NEEDS_DETAILS",
          detectedItemType: null,
          defaults: null,
          ...over,
        }),
      });
      const result = await run(
        `{ itemOnboarding(id: "${ONBOARDING_ID}") {
             ... on ItemOnboarding { kindUnknown }
           } }`,
        testContext(invoke, viewer),
      );
      expect(result.errors).toBeUndefined();
      return result.data?.itemOnboarding;
    };
    expect(await kindUnknown({})).toEqual({ kindUnknown: false });
    expect(
      await kindUnknown({ defaults: JSON.stringify({ unknownKind: true }) }),
    ).toEqual({ kindUnknown: true });
    expect(
      await kindUnknown({ defaults: JSON.stringify({ name: "Alpha" }) }),
    ).toEqual({ kindUnknown: true });
    expect(
      await kindUnknown({
        defaults: JSON.stringify({ name: "Alpha" }),
        detectedItemType: "WINE",
      }),
    ).toEqual({ kindUnknown: false });
  });

  it("lists the candidates the viewer can load, best first, and strips them from defaults", async () => {
    const { invoke } = stubSidecar({
      "ItemOnboardingActor.get": () => whichOne,
      "ItemActor.card": (actorId) => card(actorId),
    });
    const result = await run(
      `{ itemOnboarding(id: "${ONBOARDING_ID}") {
           ... on ItemOnboarding {
             defaults toFinishReason
             candidates(first: 4) { edges { node { confidence item { id name } } } }
           }
         } }`,
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    const data = result.data?.itemOnboarding as {
      defaults: unknown;
      toFinishReason: string;
      candidates: {
        edges: { node: { confidence: number; item: { id: string } } }[];
      };
    };
    expect(data.defaults).toEqual({ name: "Demo Rioja", vintage: "2019" });
    expect(data.toFinishReason).toBe("WHICH_ONE");
    expect(data.candidates.edges.map((edge) => edge.node)).toEqual([
      { confidence: 0.92, item: { id: A, name: "Wine a" } },
      { confidence: 0.81, item: { id: B, name: "Wine b" } },
    ]);
  });

  it("picking a candidate closes the session as MATCHED through its own actor", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.get": () => whichOne,
      "ItemOnboardingActor.closeAsMatched": () => ({
        ...whichOne,
        status: "MATCHED",
      }),
      "ItemActor.card": (actorId) => card(actorId),
    });
    const result = await run(
      resolve(B.toUpperCase()),
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data?.resolveItemOnboardingCandidate).toMatchObject({
      __typename: "ItemOnboardingCandidateResolution",
      onboarding: {
        id: ONBOARDING_ID,
        status: "MATCHED",
        toFinishReason: null,
      },
      item: { id: B },
    });
    const writes = calls.filter((c) => c.actorType === "ItemOnboardingActor");
    expect(writes.map((c) => [c.actorId, c.method])).toEqual([
      [ONBOARDING_ID, "get"],
      [ONBOARDING_ID, "closeAsMatched"],
    ]);
  });

  it("refuses an item that is not among the candidates, and writes nothing", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.get": () => whichOne,
    });
    const result = await run(resolve(OTHER), testContext(invoke, viewer));
    expect(result.errors).toBeUndefined();
    expect(result.data?.resolveItemOnboardingCandidate).toEqual({
      __typename: "ValidationError",
    });
    expect(calls.map((c) => c.method)).toEqual(["get"]);
  });

  it("None of these saves the draft with the read's name, which clears the question", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.get": () => whichOne,
      "ItemOnboardingActor.saveDraft": () => ({
        ...whichOne,
        status: "NEEDS_DETAILS",
        defaults: JSON.stringify({ ...read, catalogCandidates: [] }),
      }),
    });
    const result = await run(resolve(null), testContext(invoke, viewer));
    expect(result.errors).toBeUndefined();
    expect(result.data?.resolveItemOnboardingCandidate).toMatchObject({
      onboarding: {
        status: "NEEDS_DETAILS",
        // This read named no kind: the draft goes on as UNKNOWN_KIND's.
        toFinishReason: "UNKNOWN_KIND",
        candidates: { totalCount: 0, edges: [] },
      },
      item: null,
    });
    const save = calls.find((c) => c.method === "saveDraft");
    expect(save?.actorId).toBe(ONBOARDING_ID);
    expect(save?.args[1]).toEqual({
      cellarId: CELLAR_ID,
      fields: { name: "Demo Rioja" },
      confirmedFields: ["name"],
      vintageAnswer: "NON_VINTAGE",
    });
  });

  it("None of these keeps all the label read gave, and still as guesses (VH-10)", async () => {
    const saved = async (row: Record<string, unknown>) => {
      const { invoke, calls } = stubSidecar({
        "ItemOnboardingActor.get": () => ({
          ...whichOne,
          confirmedFields: [],
          vintageAnswer: "UNANSWERED",
          ...row,
        }),
        "ItemOnboardingActor.saveDraft": () => draft,
      });
      const result = await run(resolve(null), testContext(invoke, viewer));
      expect(result.errors).toBeUndefined();
      return calls.find((c) => c.method === "saveDraft")?.args[1];
    };
    const label = {
      name: "Demo Rioja",
      brandName: "Demo Bodega",
      country: "SPAIN",
      description: "Dry red.",
      fieldConfidence: { name: "check" },
      catalogCandidates: read.catalogCandidates,
    };
    expect(
      await saved({
        defaults: JSON.stringify({
          ...label,
          wine: { vintage: "2019", style: "RED", region: null },
        }),
      }),
    ).toEqual({
      cellarId: CELLAR_ID,
      fields: {
        name: "Demo Rioja",
        brandName: "Demo Bodega",
        country: "SPAIN",
        description: "Dry red.",
        attributes: { vintage: "2019-01-01", style: "RED" },
        noneOfThese: true,
      },
      confirmedFields: [],
      vintageAnswer: "VINTAGE",
    });
    expect(
      await saved({
        defaults: JSON.stringify({ ...label, wine: { vintage: "NV" } }),
      }),
    ).toMatchObject({
      fields: expect.not.objectContaining({ attributes: expect.anything() }),
      vintageAnswer: "NON_VINTAGE",
    });
    // R-192: a label in capitals is kept in the form's casing.
    expect(
      await saved({
        defaults: JSON.stringify({
          ...label,
          name: "PINK MOON",
          brandName: "CHATEAU MARGAUX",
        }),
      }),
    ).toMatchObject({
      fields: {
        name: "Pink Moon",
        brandName: "Chateau Margaux",
        country: "SPAIN",
      },
      confirmedFields: [],
    });
    // The draft's own fields stand over the read's.
    expect(
      await saved({
        defaults: JSON.stringify({ ...label, wine: { style: "RED" } }),
        draftFields: JSON.stringify({ name: "TYPED" }),
      }),
    ).toMatchObject({
      fields: { name: "TYPED" },
      vintageAnswer: "UNANSWERED",
    });
  });

  it("is the owner's alone: a stranger's session is NotFound, and nothing is written", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.get": () => {
        throw new NotFoundError("ItemOnboardingActor(x) has no row");
      },
    });
    for (const itemId of [A, null]) {
      const result = await run(resolve(itemId), testContext(invoke, viewer));
      expect(result.data?.resolveItemOnboardingCandidate).toEqual({
        __typename: "NotFoundError",
      });
    }
    expect(calls.every((c) => c.method === "get")).toBe(true);
  });

  it("a session with no lookup, or a deleted draft, is a Conflict", async () => {
    for (const session of [
      { ...whichOne, defaults: JSON.stringify({ name: "x" }) },
      { ...whichOne, status: "DISCARDED" },
    ]) {
      const { invoke, calls } = stubSidecar({
        "ItemOnboardingActor.get": () => session,
      });
      const result = await run(resolve(A), testContext(invoke, viewer));
      expect(result.data?.resolveItemOnboardingCandidate).toEqual({
        __typename: "ConflictError",
      });
      expect(calls.map((c) => c.method)).toEqual(["get"]);
    }
  });
});

describe("startItemOnboarding: the router's answer (F-6, FR-3)", () => {
  const FILE_ID = "77777777-7777-4777-8777-777777777777";
  const start = (routed: string) =>
    `mutation {
       startItemOnboarding(onboardingId: "${ONBOARDING_ID}", input: {
         itemType: WINE, frontLabelImageId: "${FILE_ID}"${routed}
       }) { __typename }
     }`;

  it("forwards routedItemType to the actor's start", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.start": () => draft,
    });
    const result = await run(
      start(", routedItemType: BEER"),
      testContext(invoke, viewer),
    );
    expect(result.errors).toBeUndefined();
    expect(calls[0]).toMatchObject({
      actorType: "ItemOnboardingActor",
      actorId: ONBOARDING_ID,
      method: "start",
    });
    expect(calls[0]?.args[1]).toMatchObject({
      itemType: "WINE",
      frontLabelImageId: FILE_ID,
      routedItemType: "BEER",
    });
  });

  it("H-43: forwards the cellar, and only when there is one", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.start": () => draft,
    });
    const sent = await run(
      start(`, cellarId: "${FILE_ID}"`),
      testContext(invoke, viewer),
    );
    await run(start(""), testContext(invoke, viewer));
    expect(sent.errors).toBeUndefined();
    expect(calls[0]?.args[1]).toMatchObject({ cellarId: FILE_ID });
    expect(calls[1]?.args[1]).not.toHaveProperty("cellarId");
  });

  it("VN-4: forwards Don't add to a cellar, and only when it was picked", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.start": () => draft,
    });
    const sent = await run(
      start(", noCellar: true"),
      testContext(invoke, viewer),
    );
    await run(start(""), testContext(invoke, viewer));
    expect(sent.errors).toBeUndefined();
    expect(calls[0]?.args[1]).toMatchObject({ noCellar: true });
    expect(calls[1]?.args[1]).not.toHaveProperty("noCellar");
  });

  it("an explicit null says the router asked and was unsure; absent says no router ran", async () => {
    const { invoke, calls } = stubSidecar({
      "ItemOnboardingActor.start": () => draft,
    });
    const unsure = await run(
      start(", routedItemType: null"),
      testContext(invoke, viewer),
    );
    const unrouted = await run(start(""), testContext(invoke, viewer));
    expect(unsure.errors).toBeUndefined();
    expect(unrouted.errors).toBeUndefined();
    expect(calls[0]?.args[1]).toMatchObject({ routedItemType: null });
    expect(calls[1]?.args[1]).not.toHaveProperty("routedItemType");
  });
});
